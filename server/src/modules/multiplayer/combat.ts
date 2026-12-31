import type { Vec3 } from "@/sharedTypes/multiplayer/multiplayer.model";
import { SHOT_RANGE } from "@/sharedTypes/multiplayer/multiplayer.model";

/** Player capsules are approximated as an upright box for server hit tests. */
const PLAYER_HALF_WIDTH = 0.55;
const PLAYER_HALF_HEIGHT = 1;
const RAY_EPSILON = 1e-8;

export interface HitCandidate {
  id: string;
  position: Vec3;
  alive: boolean;
}

export interface PlayerHit {
  playerId: string;
  distance: number;
}

function intersectAxis(
  origin: number,
  direction: number,
  min: number,
  max: number,
  tMin: number,
  tMax: number,
): [number, number] | null {
  if (Math.abs(direction) < RAY_EPSILON) {
    return origin >= min && origin <= max ? [tMin, tMax] : null;
  }

  const inverse = 1 / direction;
  let near = (min - origin) * inverse;
  let far = (max - origin) * inverse;
  if (near > far) {
    const swap = near;
    near = far;
    far = swap;
  }

  const nextMin = Math.max(tMin, near);
  const nextMax = Math.min(tMax, far);
  return nextMin <= nextMax ? [nextMin, nextMax] : null;
}

/** Nearest positive intersection distance with an axis-aligned box, or null. */
export function intersectRayBox(
  origin: Vec3,
  direction: Vec3,
  min: Vec3,
  max: Vec3,
  maxDistance: number = Number.POSITIVE_INFINITY,
): number | null {
  let tMin = 0;
  let tMax = maxDistance;

  const x = intersectAxis(origin.x, direction.x, min.x, max.x, tMin, tMax);
  if (!x) return null;
  [tMin, tMax] = x;

  const y = intersectAxis(origin.y, direction.y, min.y, max.y, tMin, tMax);
  if (!y) return null;
  [tMin, tMax] = y;

  const z = intersectAxis(origin.z, direction.z, min.z, max.z, tMin, tMax);
  if (!z) return null;
  [tMin, tMax] = z;

  if (tMax < 0) return null;
  return Math.max(0, tMin);
}

export function normalizeDirection(direction: Vec3): Vec3 | null {
  const length = Math.hypot(direction.x, direction.y, direction.z);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  return {
    x: direction.x / length,
    y: direction.y / length,
    z: direction.z / length,
  };
}

export function distanceBetween(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Nearest living player hit by a ray, ignoring the shooter. */
export function raycastPlayers(
  origin: Vec3,
  direction: Vec3,
  candidates: Iterable<HitCandidate>,
  shooterId: string,
  maxDistance: number = SHOT_RANGE,
): PlayerHit | null {
  let closest: PlayerHit | null = null;

  for (const candidate of candidates) {
    if (!candidate.alive || candidate.id === shooterId) continue;

    const { position } = candidate;
    const min: Vec3 = {
      x: position.x - PLAYER_HALF_WIDTH,
      y: position.y - PLAYER_HALF_HEIGHT,
      z: position.z - PLAYER_HALF_WIDTH,
    };
    const max: Vec3 = {
      x: position.x + PLAYER_HALF_WIDTH,
      y: position.y + PLAYER_HALF_HEIGHT,
      z: position.z + PLAYER_HALF_WIDTH,
    };
    const distance = intersectRayBox(origin, direction, min, max, maxDistance);
    if (distance === null) continue;
    if (!closest || distance < closest.distance) {
      closest = { playerId: candidate.id, distance };
    }
  }

  return closest;
}
