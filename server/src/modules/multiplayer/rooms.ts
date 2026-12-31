import { ApiError } from "@/lib/errors";
import { getDreamOpenWorld } from "@/modules/dream/dream.service";
import type {
  GunNetworkState,
  GunPickupPayload,
  PlayerDiedPayload,
  PlayerRosterEntry,
  PlayerStatePayload,
  PlayerTransform,
  RoomSnapshotPayload,
  ShootPayload,
  Vec3,
} from "@/sharedTypes/multiplayer/multiplayer.model";
import {
  BULLET_DAMAGE,
  FIRE_INTERVAL_MS,
  GUN_PICKUP_RADIUS,
  MAX_PLAYERS_PER_ROOM,
  PLAYER_EYE_HEIGHT_ABOVE_CENTER,
  PLAYER_MAX_HP,
  RESPAWN_DELAY_MS,
  SCORE_PER_KILL,
  SHOT_RANGE,
  SNAPSHOT_INTERVAL_MS,
} from "@/sharedTypes/multiplayer/multiplayer.model";
import type { openWorldConfig } from "@/sharedTypes/world/world.model";
import { distanceBetween, normalizeDirection, raycastPlayers } from "./combat";
import { createUniqueRandomName } from "./names";
import { chooseSpawnPosition, generateGunSpawns, getGroundHalf } from "./spawns";
import type { MultiplayerIo, MultiplayerSocket } from "./types";

const MOVEMENT_LOCK_MS = 500;
const MAX_HORIZONTAL_SPEED = 12;
const SPEED_SLACK_METERS = 1.5;
const MAX_SHOT_ORIGIN_OFFSET = 3;
// Network jitter can squeeze two client sends (100ms apart) closer together in
// arrival time; a small grace keeps legitimate fire from being rejected.
const FIRE_COOLDOWN_TOLERANCE_MS = 35;
const GUN_PICKUP_TOLERANCE = 1;
// OpenPlains' physics floor sits above its visual ground, so players settle
// with their capsule centre a couple of metres above the gun's y=0 beacon.
const MAX_PICKUP_HEIGHT_DIFFERENCE = 4;
const MAX_PLAYER_Y = 250;
const MIN_PLAYER_Y = -10;

export interface RoomPlayer {
  id: string;
  name: string;
  score: number;
  hp: number;
  alive: boolean;
  armed: boolean;
  gunId: number | null;
  position: Vec3;
  yaw: number;
  respawnAt: number | null;
  movementLockedUntil: number;
  lastStateAt: number;
  lastShotAt: number;
}

export type RoomGun = GunNetworkState;

export interface Room {
  id: string;
  dreamId: string;
  world: openWorldConfig;
  groundHalf: number;
  guns: RoomGun[];
  players: Map<string, RoomPlayer>;
  tick: ReturnType<typeof setInterval> | null;
}

export interface RoomManagerOptions {
  loadWorld?: (dreamId: string) => Promise<openWorldConfig>;
  now?: () => number;
  tickIntervalMs?: number;
}

export class RoomManager {
  private readonly io: MultiplayerIo;
  private readonly loadWorld: (dreamId: string) => Promise<openWorldConfig>;
  private readonly now: () => number;
  private readonly tickIntervalMs: number;
  private readonly roomsByDream = new Map<string, Room[]>();
  private readonly playerRooms = new Map<string, Room>();
  private readonly dreamQueues = new Map<string, Promise<void>>();
  private roomSequence = 0;

  constructor(io: MultiplayerIo, options: RoomManagerOptions = {}) {
    this.io = io;
    this.loadWorld = options.loadWorld ?? getDreamOpenWorld;
    this.now = options.now ?? Date.now;
    this.tickIntervalMs = options.tickIntervalMs ?? SNAPSHOT_INTERVAL_MS;
  }

  /**
   * Joins the first room of the dream with a free slot, or creates a fresh one
   * when all existing rooms are full. Per-dream serialization closes the race
   * where two simultaneous joins both see the last free slot.
   */
  join(socket: MultiplayerSocket, dreamId: string): Promise<void> {
    return this.enqueueDream(dreamId, async () => {
      try {
        const world = await this.loadWorld(dreamId);
        if (!socket.connected) return;

        const previousRoomId = this.detachPlayer(socket.id);
        if (previousRoomId) await socket.leave(previousRoomId);
        if (!socket.connected) return;

        let dreamRooms = this.roomsByDream.get(dreamId);
        if (!dreamRooms) {
          dreamRooms = [];
          this.roomsByDream.set(dreamId, dreamRooms);
        }

        let room = dreamRooms.find((candidate) => candidate.players.size < MAX_PLAYERS_PER_ROOM);
        if (!room) {
          room = this.createRoom(dreamId, world);
          dreamRooms.push(room);
        }

        const player = this.createPlayer(socket.id, room);
        room.players.set(player.id, player);
        this.playerRooms.set(player.id, room);

        await socket.join(room.id);
        if (!socket.connected) {
          this.detachPlayer(socket.id);
          return;
        }

        socket.emit("room:joined", {
          roomId: room.id,
          selfId: player.id,
          name: player.name,
          spawn: { ...player.position },
          players: this.getRoster(room),
          guns: this.getGunState(room),
          maxPlayers: MAX_PLAYERS_PER_ROOM,
          respawnDelayMs: RESPAWN_DELAY_MS,
        });

        socket.to(room.id).emit("room:roster", { players: this.getRoster(room) });
      } catch (error) {
        if (error instanceof ApiError) {
          socket.emit("room:error", { message: error.message });
          return;
        }
        console.error("[multiplayer] failed to join dream room", error);
        socket.emit("room:error", { message: "Could not join this dream right now" });
      }
    });
  }

  leave(socketId: string): void {
    this.detachPlayer(socketId);
  }

  handleState(socketId: string, payload: PlayerStatePayload): void {
    const room = this.playerRooms.get(socketId);
    const player = room?.players.get(socketId);
    if (!room || !player || !player.alive) return;

    const now = this.now();
    if (now < player.movementLockedUntil) return;

    const { position, yaw } = payload;
    const edge = Math.max(0, room.groundHalf - 1);
    const outOfBounds =
      Math.abs(position.x) > edge ||
      Math.abs(position.z) > edge ||
      position.y < MIN_PLAYER_Y ||
      position.y > MAX_PLAYER_Y;
    if (outOfBounds) return;

    if (player.lastStateAt > 0) {
      const elapsedSeconds = Math.max(0.001, (now - player.lastStateAt) / 1000);
      const horizontalDistance = Math.hypot(
        position.x - player.position.x,
        position.z - player.position.z,
      );
      const maxDistance = MAX_HORIZONTAL_SPEED * elapsedSeconds + SPEED_SLACK_METERS;
      if (horizontalDistance > maxDistance) return;
    }

    player.position = { x: position.x, y: position.y, z: position.z };
    player.yaw = yaw;
    player.lastStateAt = now;
  }

  handleShoot(socketId: string, payload: ShootPayload): void {
    const room = this.playerRooms.get(socketId);
    const shooter = room?.players.get(socketId);
    if (!room || !shooter || !shooter.alive || !shooter.armed) return;

    const now = this.now();
    if (now - shooter.lastShotAt < FIRE_INTERVAL_MS - FIRE_COOLDOWN_TOLERANCE_MS) return;

    const direction = normalizeDirection(payload.direction);
    if (!direction) return;

    const eyePosition: Vec3 = {
      x: shooter.position.x,
      y: shooter.position.y + PLAYER_EYE_HEIGHT_ABOVE_CENTER,
      z: shooter.position.z,
    };
    if (distanceBetween(payload.origin, eyePosition) > MAX_SHOT_ORIGIN_OFFSET) return;

    shooter.lastShotAt = now;

    const origin: Vec3 = { ...payload.origin };
    const hit = raycastPlayers(origin, direction, room.players.values(), shooter.id, SHOT_RANGE);
    const end: Vec3 = hit
      ? {
          x: origin.x + direction.x * hit.distance,
          y: origin.y + direction.y * hit.distance,
          z: origin.z + direction.z * hit.distance,
        }
      : {
          x: origin.x + direction.x * SHOT_RANGE,
          y: origin.y + direction.y * SHOT_RANGE,
          z: origin.z + direction.z * SHOT_RANGE,
        };

    this.io.to(room.id).emit("combat:shot", {
      shotId: payload.shotId,
      shooterId: shooter.id,
      origin,
      end,
      hitPlayerId: hit?.playerId ?? null,
    });

    if (!hit) return;
    const victim = room.players.get(hit.playerId);
    if (!victim) return;
    this.applyDamage(room, shooter, victim, now);
  }

  handlePickup(socketId: string, payload: GunPickupPayload): void {
    const room = this.playerRooms.get(socketId);
    const player = room?.players.get(socketId);
    if (!room || !player || !player.alive || player.armed) return;

    const gun = room.guns[payload.gunId];
    if (!gun || gun.holderId !== null) return;

    const horizontalDistance = Math.hypot(
      player.position.x - gun.position.x,
      player.position.z - gun.position.z,
    );
    const heightDifference = Math.abs(player.position.y - gun.position.y);
    if (
      horizontalDistance > GUN_PICKUP_RADIUS + GUN_PICKUP_TOLERANCE ||
      heightDifference > MAX_PICKUP_HEIGHT_DIFFERENCE
    ) {
      return;
    }

    gun.holderId = player.id;
    player.gunId = gun.id;
    player.armed = true;

    this.emitGuns(room);
    this.broadcastRoster(room);
  }

  private enqueueDream<T>(dreamId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.dreamQueues.get(dreamId) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(task);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.dreamQueues.set(dreamId, tail);
    void tail.finally(() => {
      if (this.dreamQueues.get(dreamId) === tail) {
        this.dreamQueues.delete(dreamId);
      }
    });
    return result;
  }

  private createRoom(dreamId: string, world: openWorldConfig): Room {
    this.roomSequence += 1;
    const roomId = `room-${this.roomSequence}`;
    const guns = generateGunSpawns(world, `${dreamId}:${roomId}`);
    const room: Room = {
      id: roomId,
      dreamId,
      world,
      groundHalf: getGroundHalf(world),
      guns,
      players: new Map(),
      tick: null,
    };

    room.tick = setInterval(() => this.tickRoom(room), this.tickIntervalMs);
    return room;
  }

  private createPlayer(socketId: string, room: Room): RoomPlayer {
    const usedNames = new Set(Array.from(room.players.values(), (player) => player.name));
    const name = createUniqueRandomName(usedNames);
    const spawn = chooseSpawnPosition(room.world, this.getLivingPositions(room));
    const now = this.now();

    return {
      id: socketId,
      name,
      score: 0,
      hp: PLAYER_MAX_HP,
      alive: true,
      armed: false,
      gunId: null,
      position: spawn,
      yaw: 0,
      respawnAt: null,
      movementLockedUntil: now + MOVEMENT_LOCK_MS,
      lastStateAt: 0,
      lastShotAt: 0,
    };
  }

  private tickRoom(room: Room): void {
    const now = this.now();
    let rosterChanged = false;

    for (const player of room.players.values()) {
      if (!player.alive && player.respawnAt !== null && now >= player.respawnAt) {
        this.respawnPlayer(room, player, now);
        rosterChanged = true;
      }
    }

    if (rosterChanged) {
      this.broadcastRoster(room);
    }

    const players: PlayerTransform[] = Array.from(room.players.values(), (player) => ({
      id: player.id,
      position: { ...player.position },
      yaw: player.yaw,
      alive: player.alive,
      armed: player.armed,
    }));
    const snapshot: RoomSnapshotPayload = { serverTime: now, players };
    this.io.to(room.id).emit("room:snapshot", snapshot);
  }

  private respawnPlayer(room: Room, player: RoomPlayer, now: number): void {
    const spawn = chooseSpawnPosition(room.world, this.getLivingPositions(room));
    player.position = spawn;
    player.yaw = 0;
    player.hp = PLAYER_MAX_HP;
    player.alive = true;
    player.armed = false;
    player.gunId = null;
    player.respawnAt = null;
    player.movementLockedUntil = now + MOVEMENT_LOCK_MS;
    player.lastStateAt = 0;

    this.io.to(room.id).emit("player:respawned", {
      playerId: player.id,
      position: { ...spawn },
    });
  }

  private applyDamage(room: Room, attacker: RoomPlayer, victim: RoomPlayer, now: number): void {
    if (!victim.alive) return;

    victim.hp = Math.max(0, victim.hp - BULLET_DAMAGE);
    if (victim.hp > 0) {
      this.broadcastRoster(room);
      return;
    }

    victim.alive = false;
    victim.respawnAt = now + RESPAWN_DELAY_MS;
    let gunDropped = false;

    if (victim.gunId !== null) {
      const gun = room.guns[victim.gunId];
      if (gun && gun.holderId === victim.id) {
        gun.holderId = null;
        gun.position = { x: victim.position.x, y: 0, z: victim.position.z };
        gunDropped = true;
      }
      victim.gunId = null;
    }
    victim.armed = false;

    attacker.score += SCORE_PER_KILL;

    const death: PlayerDiedPayload = {
      victimId: victim.id,
      victimName: victim.name,
      killerId: attacker.id,
      killerName: attacker.name,
      pointsAwarded: SCORE_PER_KILL,
      respawnDelayMs: RESPAWN_DELAY_MS,
    };
    this.io.to(room.id).emit("player:died", death);
    if (gunDropped) this.emitGuns(room);
    this.broadcastRoster(room);
  }

  private detachPlayer(socketId: string): string | null {
    const room = this.playerRooms.get(socketId);
    if (!room) return null;

    this.playerRooms.delete(socketId);
    const player = room.players.get(socketId);
    if (!player) return null;

    let gunDropped = false;
    if (player.gunId !== null) {
      const gun = room.guns[player.gunId];
      if (gun && gun.holderId === player.id) {
        gun.holderId = null;
        gun.position = { x: player.position.x, y: 0, z: player.position.z };
        gunDropped = true;
      }
    }

    room.players.delete(socketId);

    if (room.players.size === 0) {
      this.destroyRoom(room);
      return room.id;
    }

    if (gunDropped) this.emitGuns(room);
    this.broadcastRoster(room);
    return room.id;
  }

  private destroyRoom(room: Room): void {
    if (room.tick) {
      clearInterval(room.tick);
      room.tick = null;
    }

    const dreamRooms = this.roomsByDream.get(room.dreamId);
    if (!dreamRooms) return;
    const index = dreamRooms.indexOf(room);
    if (index >= 0) dreamRooms.splice(index, 1);
    if (dreamRooms.length === 0) this.roomsByDream.delete(room.dreamId);
  }

  private getLivingPositions(room: Room): Vec3[] {
    return Array.from(room.players.values())
      .filter((player) => player.alive)
      .map((player) => player.position);
  }

  private getRoster(room: Room): PlayerRosterEntry[] {
    return Array.from(room.players.values())
      .map((player) => ({
        id: player.id,
        name: player.name,
        score: player.score,
        hp: player.hp,
        alive: player.alive,
        armed: player.armed,
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  private getGunState(room: Room): RoomGun[] {
    return room.guns.map((gun) => ({
      id: gun.id,
      position: { ...gun.position },
      holderId: gun.holderId,
    }));
  }

  private broadcastRoster(room: Room): void {
    this.io.to(room.id).emit("room:roster", { players: this.getRoster(room) });
  }

  private emitGuns(room: Room): void {
    this.io.to(room.id).emit("room:guns", { guns: this.getGunState(room) });
  }
}
