import { describe, expect, test } from "bun:test";
import { createUniqueRandomName } from "./names";

describe("createUniqueRandomName", () => {
  test("is deterministic for an injected random source", () => {
    expect(createUniqueRandomName(new Set(), () => 0)).toBe("SwiftFalcon");
  });

  test("adds a numeric suffix when the base name is taken", () => {
    const used = new Set(["SwiftFalcon"]);
    expect(createUniqueRandomName(used, () => 0)).toBe("SwiftFalcon10");
  });

  test("always produces a name not already used in the room", () => {
    const used = new Set<string>();
    for (let index = 0; index < 500; index++) {
      const name = createUniqueRandomName(used);
      expect(used.has(name)).toBe(false);
      used.add(name);
    }
  });
});
