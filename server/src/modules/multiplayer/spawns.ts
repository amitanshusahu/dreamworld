import type { GunNetworkState, Vec3 } from "@/sharedTypes/multiplayer/multiplayer.model";
import { GUNS_PER_ROOM } from "@/sharedTypes/multiplayer/multiplayer.model";
import type { openWorldConfig } from "@/sharedTypes/world/world.model";

const DEFAULT_GROUND_SIZE = 2000;
const GROUND_EDGE_MARGIN = 2;
const MIN_PLAY_AREA_RADIUS = 35;
const MAX_PLAY_AREA_RADIUS = 180;
const GUN_SPACING = 5;
const GUN_OBSTACLE_CLEARANCE = 3.5;
const SPAWN_SEPARATION = 12;
const SPAWN_ATTEMPTS = 64;
const GUN_ATTEMPTS = 80;
const FALLBACK_SPAWN_RADIUS = 20;
/**
 * OpenPlains' physics floor surface is y=1 and the player capsule is 1m from
 * centre to feet, so a resting body centres at y=2. Spawning slightly above
 * that avoids starting embedded in the collider (which causes a hard upward
 * depenetration bounce, especially at low frame rates).
 */
export const OPEN_MAP_SPAWN_Y = 2.6;

export interface PlayArea {
  centerX: number;
  centerZ: number;
  radius: number;
  groundHalf: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function horizontalDistance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function hashSeed(seed: string): number {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function getGroundHalf(world: openWorldConfig): number {
  return Math.max(1, (world.ground?.size ?? DEFAULT_GROUND_SIZE) / 2);
}

/**
 * The playable disk used for gun placement. OpenPlains is a huge square, so
 * spreading guns across the whole ground would make them impossible to find.
 * Instead we center the arena on the dream's spawn/object area and clamp it to
 * a size that still fits comfortably inside the ground boundary.
 */
export function resolvePlayArea(world: openWorldConfig): PlayArea {
  const groundHalf = getGroundHalf(world);
  const maxRadius = Math.max(4, Math.min(MAX_PLAY_AREA_RADIUS, groundHalf - GROUND_EDGE_MARGIN));

  const playerSpawn = world.playerSpawn;
  const firstZone = world.spawnZones?.[0];
  const centerX = playerSpawn?.[0] ?? firstZone?.[0] ?? 0;
  const centerZ = playerSpawn?.[2] ?? firstZone?.[1] ?? 0;

  let rawRadius = MIN_PLAY_AREA_RADIUS;

  for (const zone of world.spawnZones ?? []) {
    rawRadius = Math.max(rawRadius, horizontalDistance(centerX, centerZ, zone[0], zone[1]) + Math.max(zone[2], 1));
  }

  for (const object of world.objects) {
    if (object.position) {
      rawRadius = Math.max(rawRadius, horizontalDistance(centerX, centerZ, object.position[0], object.position[2]) + 4);
    } else if (object.scatter) {
      const scatterX = object.scatter.center?.[0] ?? 0;
      const scatterZ = object.scatter.center?.[1] ?? 0;
      rawRadius = Math.max(
        rawRadius,
        horizontalDistance(centerX, centerZ, scatterX, scatterZ) + (object.scatter.radius ?? 50),
      );
    }
  }

  for (const mission of world.missions ?? []) {
    rawRadius = Math.max(
      rawRadius,
      horizontalDistance(centerX, centerZ, mission.zone.position[0], mission.zone.position[2]) + mission.zone.radius,
    );
  }

  const radius = clamp(rawRadius, Math.min(MIN_PLAY_AREA_RADIUS, maxRadius), maxRadius);
  const centerLimit = Math.max(0, groundHalf - GROUND_EDGE_MARGIN - radius);

  return {
    centerX: clamp(centerX, -centerLimit, centerLimit),
    centerZ: clamp(centerZ, -centerLimit, centerLimit),
    radius,
    groundHalf,
  };
}

interface Obstacle {
  x: number;
  z: number;
  clearance: number;
}

function collectObstacles(world: openWorldConfig): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const object of world.objects) {
    // Scattered copies default to decor; only explicit fixed props are avoided.
    const physics = object.physics ?? (object.scatter ? "decor" : "fixed");
    if (physics !== "fixed") continue;
    const x = object.position?.[0] ?? object.scatter?.center?.[0] ?? 0;
    const z = object.position?.[2] ?? object.scatter?.center?.[1] ?? 0;
    const footprintClearance = object.footprint
      ? Math.max(object.footprint[0], object.footprint[2]) + 1.5
      : 0;
    obstacles.push({ x, z, clearance: Math.max(GUN_OBSTACLE_CLEARANCE, footprintClearance) });
  }
  return obstacles;
}

/**
 * Places the room's fixed set of rifles. Pure and deterministic for a given
 * room seed, so every client receives the same 20 locations from the server.
 */
export function generateGunSpawns(world: openWorldConfig, seed: string): GunNetworkState[] {
  const random = createSeededRandom(seed);
  const area = resolvePlayArea(world);
  const obstacles = collectObstacles(world);
  const edge = area.groundHalf - GROUND_EDGE_MARGIN;
  const guns: GunNetworkState[] = [];

  const isClearOfObstacles = (x: number, z: number) =>
    obstacles.every((obstacle) => horizontalDistance(x, z, obstacle.x, obstacle.z) >= obstacle.clearance);

  for (let gunId = 0; gunId < GUNS_PER_ROOM; gunId++) {
    let chosen: { x: number; z: number } | null = null;
    let fallback: { x: number; z: number; spacing: number } | null = null;
    let lastClearCandidate: { x: number; z: number } | null = null;

    for (let attempt = 0; attempt < GUN_ATTEMPTS; attempt++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(random()) * area.radius;
      const x = clamp(area.centerX + Math.cos(angle) * distance, -edge, edge);
      const z = clamp(area.centerZ + Math.sin(angle) * distance, -edge, edge);

      if (!isClearOfObstacles(x, z)) continue;
      lastClearCandidate = { x, z };

      const spacing = guns.reduce(
        (closest, gun) => Math.min(closest, horizontalDistance(x, z, gun.position.x, gun.position.z)),
        Number.POSITIVE_INFINITY,
      );

      if (spacing >= GUN_SPACING) {
        chosen = { x, z };
        break;
      }
      if (!fallback || spacing > fallback.spacing) {
        fallback = { x, z, spacing };
      }
    }

    // A very cramped/crowded map still gets all 20 guns; prefer the clearest
    // valid spot over failing the room setup.
    const position = chosen ?? fallback ?? lastClearCandidate ?? { x: area.centerX, z: area.centerZ };
    guns.push({
      id: gunId,
      position: { x: position.x, y: 0, z: position.z },
      holderId: null,
    });
  }

  return guns;
}

interface SpawnZone {
  x: number;
  z: number;
  radius: number;
}

function collectSpawnZones(world: openWorldConfig): SpawnZone[] {
  const zones: SpawnZone[] = [];

  for (const zone of world.spawnZones ?? []) {
    zones.push({
      x: zone[0],
      z: zone[1],
      radius: Math.max(zone[2], 1),
    });
  }

  if (world.playerSpawn) {
    zones.push({
      x: world.playerSpawn[0],
      z: world.playerSpawn[2],
      // Dense maps often only define one playerSpawn and no zones. A modest
      // spread around it keeps a 20-player room from all spawning on one tile.
      radius: world.spawnZones?.length ? 8 : 16,
    });
  }

  if (zones.length === 0) {
    zones.push({ x: 0, z: 0, radius: FALLBACK_SPAWN_RADIUS });
  }

  return zones;
}

/**
 * Picks a spawn point from the dream's spawn zones, biased away from other
 * players so fresh joins and respawns do not land on top of an enemy.
 */
export function chooseSpawnPosition(
  world: openWorldConfig,
  avoidPositions: readonly Vec3[] = [],
  random: () => number = Math.random,
): Vec3 {
  const zones = collectSpawnZones(world);
  const obstacles = collectObstacles(world);
  const groundHalf = getGroundHalf(world);
  const edge = Math.max(0, groundHalf - GROUND_EDGE_MARGIN);
  let bestClear: { position: Vec3; separation: number } | null = null;

  for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
    const zone = zones[Math.min(zones.length - 1, Math.floor(random() * zones.length))]!;
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * zone.radius;
    const position: Vec3 = {
      x: clamp(zone.x + Math.cos(angle) * distance, -edge, edge),
      y: OPEN_MAP_SPAWN_Y,
      z: clamp(zone.z + Math.sin(angle) * distance, -edge, edge),
    };

    const blockedByProp = obstacles.some(
      (obstacle) =>
        horizontalDistance(position.x, position.z, obstacle.x, obstacle.z) < obstacle.clearance,
    );
    if (blockedByProp) continue;

    const separation = avoidPositions.reduce(
      (closest, other) => Math.min(closest, horizontalDistance(position.x, position.z, other.x, other.z)),
      Number.POSITIVE_INFINITY,
    );

    if (separation >= SPAWN_SEPARATION) {
      return position;
    }
    if (!bestClear || separation > bestClear.separation) {
      bestClear = { position, separation };
    }
  }

  // If every sampled spot is occupied/too close, use the clearest one found, or
  // the authored zone centre as a last resort (e.g. a tiny map packed with props).
  const fallbackZone = zones[0]!;
  return (
    bestClear?.position ?? {
      x: clamp(fallbackZone.x, -edge, edge),
      y: OPEN_MAP_SPAWN_Y,
      z: clamp(fallbackZone.z, -edge, edge),
    }
  );
}
