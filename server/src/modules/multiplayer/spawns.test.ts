import { describe, expect, test } from "bun:test";
import { GUNS_PER_ROOM } from "@/sharedTypes/multiplayer/multiplayer.model";
import { chooseSpawnPosition, generateGunSpawns, OPEN_MAP_SPAWN_Y, resolvePlayArea } from "./spawns";
import { testWorld } from "./testHelpers";

describe("gun spawn placement", () => {
  test("creates exactly 20 deterministic, free guns inside the play area", () => {
    const first = generateGunSpawns(testWorld, "dream:room-1");
    const second = generateGunSpawns(testWorld, "dream:room-1");
    const area = resolvePlayArea(testWorld);

    expect(first).toEqual(second);
    expect(first).toHaveLength(GUNS_PER_ROOM);
    expect(new Set(first.map((gun) => gun.id)).size).toBe(GUNS_PER_ROOM);
    for (const gun of first) {
      expect(gun.holderId).toBeNull();
      expect(gun.position.y).toBe(0);
      expect(Math.abs(gun.position.x)).toBeLessThanOrEqual(area.groundHalf);
      expect(Math.abs(gun.position.z)).toBeLessThanOrEqual(area.groundHalf);
      expect(Math.hypot(gun.position.x - area.centerX, gun.position.z - area.centerZ)).toBeLessThanOrEqual(
        area.radius + 0.001,
      );
    }
  });

  test("spreads guns apart when the arena has room", () => {
    const guns = generateGunSpawns(testWorld, "spread-seed");
    for (let i = 0; i < guns.length; i++) {
      for (let j = i + 1; j < guns.length; j++) {
        const a = guns[i]!;
        const b = guns[j]!;
        expect(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)).toBeGreaterThanOrEqual(4.9);
      }
    }
  });
});

describe("chooseSpawnPosition", () => {
  test("stays in bounds and away from living players when space exists", () => {
    const avoid = [{ x: 0, y: 1, z: 0 }];
    const spawn = chooseSpawnPosition(testWorld, avoid, () => 0.25);

    expect(Math.abs(spawn.x)).toBeLessThanOrEqual(100);
    expect(Math.abs(spawn.z)).toBeLessThanOrEqual(100);
    expect(spawn.y).toBe(OPEN_MAP_SPAWN_Y);
    expect(Math.hypot(spawn.x, spawn.z)).toBeGreaterThanOrEqual(12);
  });
});
