import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as createClient, type Socket } from "socket.io-client";
import { ApiError } from "@/lib/errors";
import { signAuthToken } from "@/lib/auth/jwt";
import type {
  ClientToServerEvents,
  CombatShotPayload,
  PlayerDiedPayload,
  PlayerRespawnedPayload,
  PlayerRosterEntry,
  RoomErrorPayload,
  RoomGunsPayload,
  RoomJoinedPayload,
  RoomRosterPayload,
  RoomSnapshotPayload,
  ServerToClientEvents,
} from "@/sharedTypes/multiplayer/multiplayer.model";
import { attachMultiplayerServer } from "./gateway";
import { getGroundHalf, OPEN_MAP_SPAWN_Y } from "./spawns";
import { TEST_WORLD_TIME, testWorld, wait } from "./testHelpers";

type TestClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface RecordedEvent {
  event: string;
  payload: unknown;
}

class TestClient {
  readonly socket: TestClientSocket;
  private readonly events: RecordedEvent[] = [];
  private readonly consumed = new Set<number>();

  constructor(url: string, token: string) {
    this.socket = createClient(url, {
      auth: { token },
      reconnection: false,
      transports: ["websocket"],
    }) as unknown as TestClientSocket;
    this.socket.onAny((event, ...args) => {
      this.events.push({ event, payload: args[0] });
    });
  }

  async waitFor<T>(
    event: keyof ServerToClientEvents,
    predicate: (payload: T) => boolean = () => true,
    timeoutMs = 3000,
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      for (let index = 0; index < this.events.length; index++) {
        if (this.consumed.has(index)) continue;
        const entry = this.events[index]!;
        if (entry.event === event && predicate(entry.payload as T)) {
          this.consumed.add(index);
          return entry.payload as T;
        }
      }
      if (Date.now() > deadline) {
        const pending = this.events
          .filter((_, index) => !this.consumed.has(index))
          .slice(-20)
          .map((entry) => entry.event)
          .join(", ");
        throw new Error(`Timed out waiting for "${String(event)}". Unconsumed events: ${pending}`);
      }
      await wait(5);
    }
  }

  close(): void {
    this.socket.disconnect();
  }
}

const JWT_SECRET = "multiplayer-gateway-test-secret";
const DREAM_ID = "open-test-dream";

describe("multiplayer Socket.IO gateway", () => {
  let httpServer: HttpServer;
  let io: ReturnType<typeof attachMultiplayerServer>;
  let url: string;
  let now = TEST_WORLD_TIME;
  let attackerToken: string;
  let victimToken: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = JWT_SECRET;
    attackerToken = signAuthToken({ id: "user-attacker", email: "attacker@example.com" });
    victimToken = signAuthToken({ id: "user-victim", email: "victim@example.com" });

    httpServer = createServer();
    io = attachMultiplayerServer(httpServer, {
      loadWorld: async (dreamId) => {
        if (dreamId === DREAM_ID) return testWorld;
        throw new ApiError(404, "Dream not found");
      },
      now: () => now,
      tickIntervalMs: 5,
    });

    await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    const address = httpServer.address() as AddressInfo;
    url = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => io.close(() => resolve()));
  });

  test("rejects sockets without a valid JWT", async () => {
    const client = new TestClient(url, "not-a-valid-token");
    const message = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for connect_error")), 2000);
      client.socket.on("connect_error", (error) => {
        clearTimeout(timer);
        resolve(error.message);
      });
    });
    expect(message).toBe("Unauthorized");
    client.close();
  });

  test("reports a room error for an unavailable dream", async () => {
    const client = new TestClient(url, attackerToken);
    client.socket.emit("room:join", { dreamId: "missing-dream" });
    const error = await client.waitFor<RoomErrorPayload>("room:error");
    expect(error.message).toBe("Dream not found");
    client.close();
  });

  test("runs a full join, pickup, PvP kill, and respawn flow over the wire", async () => {
    now = TEST_WORLD_TIME;
    const attacker = new TestClient(url, attackerToken);
    const victim = new TestClient(url, victimToken);

    attacker.socket.emit("room:join", { dreamId: DREAM_ID });
    victim.socket.emit("room:join", { dreamId: DREAM_ID });

    const attackerJoined = await attacker.waitFor<RoomJoinedPayload>("room:joined");
    const victimJoined = await victim.waitFor<RoomJoinedPayload>("room:joined");
    expect(attackerJoined.roomId).toBe(victimJoined.roomId);
    expect(attackerJoined.name).not.toBe(victimJoined.name);
    expect(attackerJoined.guns).toHaveLength(20);

    const attackerId = attacker.socket.id!;
    const victimId = victim.socket.id!;
    const gunForAttacker = attackerJoined.guns[0]!;
    const gunForVictim = attackerJoined.guns[1]!;
    const groundHalf = getGroundHalf(testWorld);
    expect(groundHalf).toBe(100);

    // Move past the initial spawn lock and stand on one gun each.
    now += 600;
    attacker.socket.emit("player:state", {
      position: { x: gunForAttacker.position.x, y: 1, z: gunForAttacker.position.z },
      yaw: 0,
    });
    victim.socket.emit("player:state", {
      position: { x: gunForVictim.position.x, y: 1, z: gunForVictim.position.z },
      yaw: 0,
    });

    await attacker.waitFor<RoomSnapshotPayload>("room:snapshot", (snapshot) =>
      snapshot.players.some(
        (player) =>
          player.id === attackerId &&
          Math.abs(player.position.x - gunForAttacker.position.x) < 0.001 &&
          Math.abs(player.position.z - gunForAttacker.position.z) < 0.001,
      ),
    );
    await victim.waitFor<RoomSnapshotPayload>("room:snapshot", (snapshot) =>
      snapshot.players.some(
        (player) =>
          player.id === victimId &&
          Math.abs(player.position.x - gunForVictim.position.x) < 0.001 &&
          Math.abs(player.position.z - gunForVictim.position.z) < 0.001,
      ),
    );

    attacker.socket.emit("gun:pickup", { gunId: gunForAttacker.id });
    victim.socket.emit("gun:pickup", { gunId: gunForVictim.id });
    const armedGuns = await attacker.waitFor<RoomGunsPayload>(
      "room:guns",
      (payload) =>
        payload.guns.some((gun) => gun.id === gunForAttacker.id && gun.holderId === attackerId) &&
        payload.guns.some((gun) => gun.id === gunForVictim.id && gun.holderId === victimId),
    );
    expect(armedGuns.guns).toHaveLength(20);

    // Clear firing line: attacker at z=0, victim at z=-8.
    now += 5000;
    attacker.socket.emit("player:state", { position: { x: 0, y: 1, z: 0 }, yaw: 0 });
    victim.socket.emit("player:state", { position: { x: 0, y: 1, z: -8 }, yaw: 0 });
    await attacker.waitFor<RoomSnapshotPayload>("room:snapshot", (snapshot) => {
      const a = snapshot.players.find((player) => player.id === attackerId);
      const b = snapshot.players.find((player) => player.id === victimId);
      return a?.position.z === 0 && b?.position.z === -8;
    });

    const origin = { x: 0, y: 1.62, z: 0 };
    const direction = { x: 0, y: -0.62, z: -8 };
    for (let shotId = 0; shotId < 4; shotId++) {
      now += 100;
      attacker.socket.emit("player:shoot", { shotId, origin, direction });
      const shot = await victim.waitFor<CombatShotPayload>(
        "combat:shot",
        (payload) => payload.shotId === shotId && payload.shooterId === attackerId,
      );
      expect(shot.hitPlayerId).toBe(victimId);
    }

    const death = await victim.waitFor<PlayerDiedPayload>("player:died");
    expect(death.victimId).toBe(victimId);
    expect(death.killerId).toBe(attackerId);
    expect(death.pointsAwarded).toBe(1);

    const rosterAfterKill = await attacker.waitFor<RoomRosterPayload>("room:roster", (payload) => {
      const entries = payload.players as PlayerRosterEntry[];
      return entries.find((entry) => entry.id === attackerId)?.score === 1;
    });
    const victimEntry = rosterAfterKill.players.find((entry) => entry.id === victimId);
    expect(victimEntry?.alive).toBe(false);
    expect(victimEntry?.hp).toBe(0);

    const gunsAfterKill = await attacker.waitFor<RoomGunsPayload>("room:guns", (payload) => {
      const dropped = payload.guns.find((gun) => gun.id === gunForVictim.id);
      return dropped?.holderId === null && dropped.position.x === 0 && dropped.position.z === -8;
    });
    expect(gunsAfterKill.guns).toHaveLength(20);
    expect(gunsAfterKill.guns.find((gun) => gun.id === gunForVictim.id)?.position).toEqual({
      x: 0,
      y: 0,
      z: -8,
    });

    now += 3000;
    const respawned = await victim.waitFor<PlayerRespawnedPayload>(
      "player:respawned",
      (payload) => payload.playerId === victimId,
    );
    expect(respawned.position.y).toBe(OPEN_MAP_SPAWN_Y);
    const rosterAfterRespawn = await victim.waitFor<RoomRosterPayload>("room:roster", (payload) => {
      const victimEntryAfterRespawn = payload.players.find((candidate) => candidate.id === victimId);
      const attackerEntryAfterRespawn = payload.players.find((candidate) => candidate.id === attackerId);
      return (
        victimEntryAfterRespawn?.alive === true &&
        victimEntryAfterRespawn.hp === 100 &&
        attackerEntryAfterRespawn?.score === 1
      );
    });
    const respawnedEntry = rosterAfterRespawn.players.find((entry) => entry.id === victimId);
    expect(respawnedEntry?.armed).toBe(false);
    expect(rosterAfterRespawn.players.find((entry) => entry.id === attackerId)?.score).toBe(1);

    attacker.close();
    victim.close();
    await wait(30);
  });
});
