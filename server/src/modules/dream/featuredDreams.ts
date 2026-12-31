import dummyWorld from "@/modules/chat/dummyWorld";
import { worldSchema, type worldConfig } from "@/sharedTypes/world/world.model";

export const FEATURED_ADMIN_EMAIL = "admin@dreamworld.app";
export const FEATURED_ADMIN_PASSWORD = "dreamworld-admin";
export const FEATURED_ADMIN_NAME = "Dreamworld";

export interface FeaturedDreamSeed {
  title: string;
  prompt: string;
  message: string;
  likes: number;
  tags: string[];
  world: worldConfig;
}

/**
 * The three built-in maps that always occupy the Featured row on Explore.
 * Their order here is also their display order and their curated image order.
 */
export const FEATURED_DREAMS: readonly FeaturedDreamSeed[] = [
  {
    title: "Skybound Fortress",
    prompt: "a floating fortress in the sky with a mobile home bridging its mechanical walkways",
    message: "Welcome to the Skybound Fortress — mind the moving walkways up here.",
    likes: 30,
    tags: ["preset", "sky", "fortress", "adventure"],
    world: { mode: "preset", map: "mobileHome", objects: [], environment: { weather: "snow", time: "day" } },
  },
  {
    title: "The Last Stronghold",
    prompt: "a floating shrine in the sky with bridges wobbling in the wind to cross",
    message: "You've reached the Last Stronghold. Cross the wobbling bridges if you dare.",
    likes: 25,
    tags: ["preset", "shrine", "sky", "challenge"],
    world: { mode: "preset", map: "strongHold", objects: [], environment: { weather: "desert", time: "day" } },
  },
  {
    title: "Dragon's Meadow",
    prompt: "an enchanted meadow with a slumbering skeleton dragon and a glowing mushroom forest",
    message: "The Dragon's Meadow awaits — find the dragon and the magic mushroom forest.",
    likes: 20,
    tags: ["open-world", "forest", "dragon", "fantasy"],
    world: worldSchema.parse(dummyWorld),
  },
];

/**
 * Position of a dream in the built-in Featured row, or -1 for a community
 * dream. Both the author and title must match so a community post reusing a
 * featured title cannot hijack the featured slot.
 */
export function getFeaturedDreamIndex(
  authorEmail: string | null | undefined,
  title: string,
): number {
  if (authorEmail !== FEATURED_ADMIN_EMAIL) return -1;
  return FEATURED_DREAMS.findIndex((dream) => dream.title === title);
}
