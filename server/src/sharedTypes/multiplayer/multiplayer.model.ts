import z from "zod";

/** Hard cap on players in one room. The next player gets a fresh room. */
export const MAX_PLAYERS_PER_ROOM = 20;
/** Every room spawns exactly this many rifles for the whole match. */
export const GUNS_PER_ROOM = 20;

export const PLAYER_MAX_HP = 100;
export const BULLET_DAMAGE = 25;
export const RESPAWN_DELAY_MS = 3000;
export const SCORE_PER_KILL = 1;

/** Client-side trigger cadence and the server-side minimum gap between shots. */
export const FIRE_INTERVAL_MS = 100;
export const SHOT_RANGE = 100;
/** Horizontal pickup distance, matching the single-player pickup radius. */
export const GUN_PICKUP_RADIUS = 2.5;

/** Offset from the capsule centre (player position) to the camera / muzzle. */
export const PLAYER_EYE_HEIGHT_ABOVE_CENTER = 0.62;
/** Network simulation tick rate for movement snapshots and respawn checks. */
export const SNAPSHOT_INTERVAL_MS = 50;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerRosterEntry {
  id: string;
  name: string;
  score: number;
  hp: number;
  alive: boolean;
  armed: boolean;
}

export interface GunNetworkState {
  id: number;
  position: Vec3;
  /** Socket id of the carrier, or null when the gun is lying on the ground. */
  holderId: string | null;
}

export interface PlayerTransform {
  id: string;
  position: Vec3;
  yaw: number;
  alive: boolean;
  armed: boolean;
}

export interface JoinRoomPayload {
  dreamId: string;
}

export interface PlayerStatePayload {
  position: Vec3;
  yaw: number;
}

export interface ShootPayload {
  shotId: number;
  origin: Vec3;
  direction: Vec3;
}

export interface GunPickupPayload {
  gunId: number;
}

export interface RoomJoinedPayload {
  roomId: string;
  selfId: string;
  name: string;
  spawn: Vec3;
  players: PlayerRosterEntry[];
  guns: GunNetworkState[];
  maxPlayers: number;
  respawnDelayMs: number;
}

export interface RoomRosterPayload {
  players: PlayerRosterEntry[];
}

export interface RoomSnapshotPayload {
  serverTime: number;
  players: PlayerTransform[];
}

export interface RoomGunsPayload {
  guns: GunNetworkState[];
}

export interface RoomErrorPayload {
  message: string;
}

export interface PlayerDiedPayload {
  victimId: string;
  victimName: string;
  killerId: string | null;
  killerName: string | null;
  pointsAwarded: number;
  respawnDelayMs: number;
}

export interface PlayerRespawnedPayload {
  playerId: string;
  position: Vec3;
}

export interface CombatShotPayload {
  shotId: number;
  shooterId: string;
  origin: Vec3;
  end: Vec3;
  hitPlayerId: string | null;
}

export interface ClientToServerEvents {
  "room:join": (payload: JoinRoomPayload) => void;
  "player:state": (payload: PlayerStatePayload) => void;
  "player:shoot": (payload: ShootPayload) => void;
  "gun:pickup": (payload: GunPickupPayload) => void;
}

export interface ServerToClientEvents {
  "room:joined": (payload: RoomJoinedPayload) => void;
  "room:roster": (payload: RoomRosterPayload) => void;
  "room:snapshot": (payload: RoomSnapshotPayload) => void;
  "room:guns": (payload: RoomGunsPayload) => void;
  "room:error": (payload: RoomErrorPayload) => void;
  "player:died": (payload: PlayerDiedPayload) => void;
  "player:respawned": (payload: PlayerRespawnedPayload) => void;
  "combat:shot": (payload: CombatShotPayload) => void;
}

const finiteNumber = z.number().refine(Number.isFinite, "Must be a finite number");

export const vec3Schema = z.object({
  x: finiteNumber,
  y: finiteNumber,
  z: finiteNumber,
});

export const joinRoomPayloadSchema = z.object({
  dreamId: z.string().trim().min(1, "Dream id is required").max(128),
});

export const playerStatePayloadSchema = z.object({
  position: vec3Schema,
  yaw: finiteNumber,
});

export const shootPayloadSchema = z.object({
  shotId: z.number().int().nonnegative(),
  origin: vec3Schema,
  direction: vec3Schema,
});

export const gunPickupPayloadSchema = z.object({
  gunId: z.number().int().min(0).max(GUNS_PER_ROOM - 1),
});
