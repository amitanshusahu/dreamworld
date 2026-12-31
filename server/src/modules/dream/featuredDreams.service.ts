import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  FEATURED_ADMIN_EMAIL,
  FEATURED_ADMIN_NAME,
  FEATURED_ADMIN_PASSWORD,
  FEATURED_DREAMS,
} from "./featuredDreams";

let ensurePromise: Promise<void> | null = null;

async function getOrCreateFeaturedAdmin(): Promise<string> {
  const existing = await prisma.user.findUnique({
    where: { email: FEATURED_ADMIN_EMAIL },
    select: { id: true },
  });
  if (existing) return existing.id;

  const passwordHash = await bcrypt.hash(FEATURED_ADMIN_PASSWORD, 10);
  try {
    const created = await prisma.user.create({
      data: {
        email: FEATURED_ADMIN_EMAIL,
        name: FEATURED_ADMIN_NAME,
        password: passwordHash,
      },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    // Another process may have created the seed author first.
    const raced = await prisma.user.findUnique({
      where: { email: FEATURED_ADMIN_EMAIL },
      select: { id: true },
    });
    if (raced) return raced.id;
    throw error;
  }
}

async function createFeaturedDream(adminId: string, index: number): Promise<void> {
  const dream = FEATURED_DREAMS[index]!;

  await prisma.$transaction(
    async (tx) => {
      const alreadyThere = await tx.dream.findFirst({
        where: { authorId: adminId, title: dream.title },
        select: { id: true },
      });
      if (alreadyThere) return;

      const chat = await tx.userChat.create({
        data: {
          title: dream.title,
          userId: adminId,
          userChatHistories: {
            create: [
              {
                message: dream.prompt,
                response: { message: dream.message, world: dream.world },
              },
            ],
          },
        },
      });

      const created = await tx.dream.create({
        data: {
          userChatId: chat.id,
          title: dream.title,
          prompt: dream.prompt,
          authorId: adminId,
          likes: dream.likes,
        },
      });

      for (const name of dream.tags) {
        const tag = await tx.tags.upsert({
          where: { name },
          update: {},
          create: { name },
        });
        await tx.dreamTags.create({
          data: { dreamId: created.id, tagId: tag.id },
        });
      }
    },
    { timeout: 10000 },
  );
}

async function runEnsureFeaturedDreams(): Promise<void> {
  const adminId = await getOrCreateFeaturedAdmin();
  const existing = await prisma.dream.findMany({
    where: {
      authorId: adminId,
      title: { in: FEATURED_DREAMS.map((dream) => dream.title) },
    },
    select: { title: true },
  });
  const existingTitles = new Set(existing.map((dream) => dream.title));

  for (let index = 0; index < FEATURED_DREAMS.length; index++) {
    if (existingTitles.has(FEATURED_DREAMS[index]!.title)) continue;
    await createFeaturedDream(adminId, index);
  }
}

/**
 * Makes sure the three built-in Featured maps exist in the database, creating
 * only the missing ones (existing rows keep their worlds and like counts).
 * Additive and safe to call on every Explore request; failures are retried on
 * the next call instead of being cached.
 */
export function ensureFeaturedDreams(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = runEnsureFeaturedDreams().catch((error) => {
      ensurePromise = null;
      throw error;
    });
  }
  return ensurePromise;
}
