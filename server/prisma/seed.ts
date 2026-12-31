import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  FEATURED_ADMIN_EMAIL,
  FEATURED_ADMIN_NAME,
  FEATURED_ADMIN_PASSWORD,
  FEATURED_DREAMS,
} from "@/modules/dream/featuredDreams";

async function main() {
  const passwordHash = await bcrypt.hash(FEATURED_ADMIN_PASSWORD, 10);
  const admin = await prisma.user.upsert({
    where: { email: FEATURED_ADMIN_EMAIL },
    update: { name: FEATURED_ADMIN_NAME },
    create: { email: FEATURED_ADMIN_EMAIL, name: FEATURED_ADMIN_NAME, password: passwordHash },
  });

  for (const dream of FEATURED_DREAMS) {
    const existing = await prisma.dream.findFirst({
      where: { authorId: admin.id, title: dream.title },
      include: {
        userChat: { include: { userChatHistories: { orderBy: { createdAt: "asc" }, take: 1 } } },
      },
    });

    const response = { message: dream.message, world: dream.world };

    // Re-seeding rewrites the world (e.g. environment tweaks) while leaving
    // accrued likes untouched.
    if (existing) {
      const firstHistory = existing.userChat.userChatHistories[0];
      if (firstHistory) {
        await prisma.userChatHistory.update({
          where: { id: firstHistory.id },
          data: { message: dream.prompt, response },
        });
      }

      await prisma.dream.update({
        where: { id: existing.id },
        data: { prompt: dream.prompt },
      });

      await prisma.dreamTags.deleteMany({ where: { dreamId: existing.id } });
      for (const name of dream.tags) {
        const tag = await prisma.tags.upsert({ where: { name }, update: {}, create: { name } });
        await prisma.dreamTags.create({ data: { dreamId: existing.id, tagId: tag.id } });
      }

      console.log(`updated: ${dream.title}`);
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const chat = await tx.userChat.create({
        data: {
          title: dream.title,
          userId: admin.id,
          userChatHistories: {
            create: [{ message: dream.prompt, response: { message: dream.message, world: dream.world } }],
          },
        },
      });

      const created = await tx.dream.create({
        data: {
          userChatId: chat.id,
          title: dream.title,
          prompt: dream.prompt,
          authorId: admin.id,
          likes: dream.likes,
        },
      });

      for (const name of dream.tags) {
        const tag = await tx.tags.upsert({ where: { name }, update: {}, create: { name } });
        await tx.dreamTags.create({ data: { dreamId: created.id, tagId: tag.id } });
      }
    },
    {
      timeout: 10000, // 5 seconds
    }
  );

    console.log(`seeded: ${dream.title} (${dream.likes} likes)`);
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
