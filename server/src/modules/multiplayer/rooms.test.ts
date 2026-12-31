import { afterEach, describe, expect, test } from "bun:test";
import {
  GUNS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  RESPAWN_DELAY_MS,
  SCORE_PER_KILL,
} from "@/sharedTypes/multiplayer/multiplayer.model";
import { RoomManager } from "./rooms";
import { OPEN_MAP_SPAWN_Y } from "./spawns";
import { FakeIo, TEST_WORLD_TIME, testWorld, wait, type FakeSocket } from "./testHelpers";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function createManager(io: FakeIo, now: () => number, tickIntervalMs = 1000): RoomManager {
  return new RoomManager(io.asMultiplayerIo(), {
    loadWorld: async () => testWorld,
    now,
    tickIntervalMs,
  });
}

function cleanupSockets(io: FakeIo, manager: RoomManager, sockets: FakeSocket[]): void {
  for (const socket of sockets) {
    socket.disconnect();
    manager.leave(socket.id);
  }
}

describe("room matchmaking", () => {
  test("fills the first room to 20 players, then opens a second room for the 21st", async () => {
    const io = new FakeIo();
    const manager = createManager(io, () => TEST_WORLD_TIME);
    const sockets = Array.from({ length: MAX_PLAYERS_PER_ROOM + 1 }, (_, index) => io.connect(`p${index}`));
    cleanups.push(() => cleanupSockets(io, manager, sockets));

    for (const socket of sockets) {
      await manager.join(socket.asSocket(), "dream-1");
    }

    const joined = sockets.map((socket) => socket.last("room:joined"));
    const firstRoomId = joined[0].roomId;
    const secondRoomId = joined[MAX_PLAYERS_PER_ROOM].roomId;

    expect(joined.slice(0, MAX_PLAYERS_PER_ROOM).every((payload) => payload.roomId === firstRoomId)).toBe(true);
    expect(secondRoomId).not.toBe(firstRoomId);
    expect(joined[MAX_PLAYERS_PER_ROOM].players).toHaveLength(1);
    expect(joined[0].maxPlayers).toBe(MAX_PLAYERS_PER_ROOM);

    const firstRoomNames = joined
      .slice(0, MAX_PLAYERS_PER_ROOM)
      .map((payload) => payload.name as string);
    expect(new Set(firstRoomNames).size).toBe(MAX_PLAYERS_PER_ROOM);

    for (const payload of [joined[0], joined[MAX_PLAYERS_PER_ROOM]]) {
      expect(payload.guns).toHaveLength(GUNS_PER_ROOM);
      expect(payload.guns.every((gun: { holderId: string | null }) => gun.holderId === null)).toBe(true);
    }
  });

  test("fills a free slot in an existing room after someone leaves", async () => {
    const io = new FakeIo();
    const manager = createManager(io, () => TEST_WORLD_TIME);
    const sockets = Array.from({ length: MAX_PLAYERS_PER_ROOM }, (_, index) => io.connect(`p${index}`));
    const extra = io.connect("extra");
    cleanups.push(() => cleanupSockets(io, manager, [...sockets, extra]));

    for (const socket of sockets) await manager.join(socket.asSocket(), "dream-1");
    const roomId = sockets[0]!.last("room:joined").roomId;

    const leaving = sockets[0]!;
    leaving.disconnect();
    manager.leave(leaving.id);

    await manager.join(extra.asSocket(), "dream-1");
    expect(extra.last("room:joined").roomId).toBe(roomId);
  });
});

describe("room combat, guns and respawn", () => {
  test("keeps guns conserved, awards kills, drops the victim's gun and respawns them unarmed", async () => {
    const io = new FakeIo();
    let now = TEST_WORLD_TIME;
    const manager = createManager(io, () => now, 5);
    const attacker = io.connect("attacker");
    const victim = io.connect("victim");
    cleanups.push(() => cleanupSockets(io, manager, [attacker, victim]));

    await manager.join(attacker.asSocket(), "dream-1");
    await manager.join(victim.asSocket(), "dream-1");

    const joined = attacker.last("room:joined");
    const guns = joined.guns as Array<{ id: number; position: { x: number; y: number; z: number }; holderId: string | null }>;
    expect(guns).toHaveLength(GUNS_PER_ROOM);
    const attackerGun = guns[0]!;
    const victimGun = guns[1]!;

    // Move past the spawn movement lock, stand on two guns, and pick them up.
    now += 600;
    manager.handleState("attacker", {
      position: { x: attackerGun.position.x, y: 1, z: attackerGun.position.z },
      yaw: 0,
    });
    manager.handleState("victim", {
      position: { x: victimGun.position.x, y: 1, z: victimGun.position.z },
      yaw: 0,
    });
    manager.handlePickup("attacker", { gunId: attackerGun.id });
    manager.handlePickup("victim", { gunId: victimGun.id });
    // A taken gun cannot be taken by anyone else.
    manager.handlePickup("victim", { gunId: attackerGun.id });

    const armedGuns = attacker.last("room:guns").guns as typeof guns;
    expect(armedGuns).toHaveLength(GUNS_PER_ROOM);
    expect(armedGuns.find((gun) => gun.id === attackerGun.id)?.holderId).toBe("attacker");
    expect(armedGuns.find((gun) => gun.id === victimGun.id)?.holderId).toBe("victim");
    expect(
      (attacker.last("room:roster").players as Array<{ id: string; armed: boolean }>).every(
        (player) => player.armed,
      ),
    ).toBe(true);

    // Move both to a clear firing line: attacker at z=0, victim 8m down -Z.
    now += 5000;
    manager.handleState("attacker", { position: { x: 0, y: 1, z: 0 }, yaw: 0 });
    manager.handleState("victim", { position: { x: 0, y: 1, z: -8 }, yaw: 0 });

    const eye = { x: 0, y: 1.62, z: 0 };
    const aimAtVictimBody = { x: 0, y: 1 - 1.62, z: -8 };
    for (let shotId = 0; shotId < 4; shotId++) {
      now += 100;
      manager.handleShoot("attacker", { shotId, origin: eye, direction: aimAtVictimBody });
    }

    const death = victim.last("player:died");
    expect(death.victimId).toBe("victim");
    expect(death.killerId).toBe("attacker");
    expect(death.pointsAwarded).toBe(SCORE_PER_KILL);

    const rosterAfterKill = attacker.last("room:roster").players as Array<{
      id: string;
      score: number;
      alive: boolean;
      hp: number;
      armed: boolean;
    }>;
    const attackerEntry = rosterAfterKill.find((player) => player.id === "attacker")!;
    const victimEntry = rosterAfterKill.find((player) => player.id === "victim")!;
    expect(attackerEntry.score).toBe(SCORE_PER_KILL);
    expect(victimEntry.alive).toBe(false);
    expect(victimEntry.hp).toBe(0);
    expect(victimEntry.armed).toBe(false);

    const gunsAfterKill = attacker.last("room:guns").guns as typeof guns;
    expect(gunsAfterKill).toHaveLength(GUNS_PER_ROOM);
    expect(gunsAfterKill.find((gun) => gun.id === attackerGun.id)?.holderId).toBe("attacker");
    const droppedGun = gunsAfterKill.find((gun) => gun.id === victimGun.id)!;
    expect(droppedGun.holderId).toBeNull();
    expect(droppedGun.position).toEqual({ x: 0, y: 0, z: -8 });

    // Shooting through the same target four times must have produced four hits.
    const hitShots = attacker
      .all("combat:shot")
      .filter((shot) => shot.hitPlayerId === "victim");
    expect(hitShots).toHaveLength(4);

    // No new guns may be created on respawn: the victim comes back unarmed.
    now += RESPAWN_DELAY_MS;
    await wait(30);

    const respawned = victim.last("player:respawned");
    expect(respawned.playerId).toBe("victim");
    expect(respawned.position.y).toBe(OPEN_MAP_SPAWN_Y);

    const rosterAfterRespawn = attacker.last("room:roster").players as typeof rosterAfterKill;
    const respawnedVictim = rosterAfterRespawn.find((player) => player.id === "victim")!;
    expect(respawnedVictim.alive).toBe(true);
    expect(respawnedVictim.hp).toBe(100);
    expect(respawnedVictim.armed).toBe(false);
    expect(respawnedVictim.score).toBe(0);
    expect(rosterAfterRespawn.find((player) => player.id === "attacker")?.score).toBe(SCORE_PER_KILL);
    expect(attacker.last("room:guns").guns).toHaveLength(GUNS_PER_ROOM);
    expect(
      (attacker.last("room:guns").guns as typeof guns).find((gun) => gun.id === victimGun.id)?.holderId,
    ).toBeNull();
  });

  test("drops a held gun when its carrier disconnects", async () => {
    const io = new FakeIo();
    let now = TEST_WORLD_TIME;
    const manager = createManager(io, () => now);
    const holder = io.connect("holder");
    const watcher = io.connect("watcher");
    cleanups.push(() => cleanupSockets(io, manager, [holder, watcher]));

    await manager.join(holder.asSocket(), "dream-1");
    await manager.join(watcher.asSocket(), "dream-1");
    const gun = holder.last("room:joined").guns[0] as { id: number; position: { x: number; y: number; z: number } };

    now += 600;
    manager.handleState("holder", { position: { x: gun.position.x, y: 1, z: gun.position.z }, yaw: 0 });
    manager.handlePickup("holder", { gunId: gun.id });
    expect((watcher.last("room:guns").guns as Array<{ id: number; holderId: string | null }>).find((entry) => entry.id === gun.id)?.holderId).toBe("holder");

    holder.disconnect();
    manager.leave("holder");

    const gunsAfterLeave = watcher.last("room:guns").guns as Array<{
      id: number;
      holderId: string | null;
      position: { x: number; y: number; z: number };
    }>;
    const dropped = gunsAfterLeave.find((entry) => entry.id === gun.id)!;
    expect(dropped.holderId).toBeNull();
    expect(dropped.position).toEqual({ x: gun.position.x, y: 0, z: gun.position.z });
    expect(gunsAfterLeave).toHaveLength(GUNS_PER_ROOM);
    expect(watcher.last("room:roster").players).toHaveLength(1);
  });
});
