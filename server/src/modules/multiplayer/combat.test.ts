import { describe, expect, test } from "bun:test";
import { normalizeDirection, raycastPlayers } from "./combat";
import type { Vec3 } from "@/sharedTypes/multiplayer/multiplayer.model";

const origin: Vec3 = { x: 0, y: 1.62, z: 0 };
const downRange: Vec3 = { x: 0, y: 0, z: -1 };

describe("server hit detection", () => {
  test("normalizes directions and rejects zero vectors", () => {
    expect(normalizeDirection({ x: 0, y: 0, z: -5 })).toEqual({ x: 0, y: 0, z: -1 });
    expect(normalizeDirection({ x: 0, y: 0, z: 0 })).toBeNull();
  });

  test("hits the nearest living enemy and ignores the shooter", () => {
    const hit = raycastPlayers(
      origin,
      downRange,
      [
        { id: "shooter", alive: true, position: { x: 0, y: 1, z: -1 } },
        { id: "near", alive: true, position: { x: 0, y: 1, z: -8 } },
        { id: "far", alive: true, position: { x: 0, y: 1, z: -20 } },
      ],
      "shooter",
    );

    expect(hit?.playerId).toBe("near");
    expect(hit?.distance).toBeCloseTo(7.45, 2);
  });

  test("ignores dead players, misses, and players past the range limit", () => {
    expect(
      raycastPlayers(
        origin,
        downRange,
        [
          { id: "dead", alive: false, position: { x: 0, y: 1, z: -8 } },
          { id: "offAxis", alive: true, position: { x: 3, y: 1, z: -8 } },
        ],
        "shooter",
      ),
    ).toBeNull();

    expect(
      raycastPlayers(
        origin,
        downRange,
        [{ id: "tooFar", alive: true, position: { x: 0, y: 1, z: -150 } }],
        "shooter",
      ),
    ).toBeNull();
  });
});
