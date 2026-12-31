const ADJECTIVES = [
  "Swift",
  "Silent",
  "Crimson",
  "Lunar",
  "Iron",
  "Wild",
  "Frost",
  "Ember",
  "Shadow",
  "Golden",
  "Storm",
  "Misty",
  "Rapid",
  "Fierce",
  "Lucky",
  "Noble",
  "Dark",
  "Bright",
  "Howling",
  "Blazing",
  "Frozen",
  "Hidden",
  "Restless",
  "Savage",
  "Cosmic",
  "Dusty",
  "Electric",
  "Feral",
  "Grim",
  "Hollow",
  "Jade",
  "Keen",
  "Midnight",
  "Neon",
  "Quiet",
  "Rogue",
  "Scarlet",
  "Silver",
  "Thunder",
  "Velvet",
  "Wandering",
  "Wicked",
  "Amber",
  "Brave",
  "Clever",
  "Daring",
  "Gale",
  "Solar",
] as const;

const NOUNS = [
  "Falcon",
  "Wolf",
  "Panther",
  "Dragon",
  "Viper",
  "Ghost",
  "Reaper",
  "Raven",
  "Tiger",
  "Fox",
  "Hunter",
  "Nomad",
  "Ranger",
  "Rogue",
  "Comet",
  "Drifter",
  "Echo",
  "Fang",
  "Griffin",
  "Hawk",
  "Jackal",
  "Knight",
  "Lynx",
  "Mirage",
  "Orca",
  "Phantom",
  "Pioneer",
  "Puma",
  "Saber",
  "Sentinel",
  "Shade",
  "Sparrow",
  "Specter",
  "Stalker",
  "Tempest",
  "Vagabond",
  "Warden",
  "Wraith",
  "Cyclone",
  "Outlaw",
  "Pilgrim",
  "Ronin",
  "Scout",
  "Seeker",
  "Cougar",
  "Coyote",
  "Badger",
  "Osprey",
] as const;

function pick<T>(items: readonly T[], random: () => number): T {
  const index = Math.min(items.length - 1, Math.floor(random() * items.length));
  return items[index]!;
}

/**
 * A fresh display name for one room visit. Names are not tied to the account:
 * they exist only so strangers can tell each other apart on the scoreboard and
 * above their heads. Collisions inside a room are resolved with a numeric suffix.
 */
export function createUniqueRandomName(usedNames: ReadonlySet<string>, random: () => number = Math.random): string {
  for (let attempt = 0; attempt < 60; attempt++) {
    const base = `${pick(ADJECTIVES, random)}${pick(NOUNS, random)}`;
    if (!usedNames.has(base)) return base;

    const numbered = `${base}${10 + Math.floor(random() * 90)}`;
    if (!usedNames.has(numbered)) return numbered;
  }

  let suffix = usedNames.size + 1;
  let fallback = `${pick(ADJECTIVES, random)}${pick(NOUNS, random)}${suffix}`;
  while (usedNames.has(fallback)) {
    suffix += 1;
    fallback = `${fallback}${suffix}`;
  }
  return fallback;
}
