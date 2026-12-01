import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const count = Number(process.env.SEAT_COUNT ?? 6);
  for (let i = 1; i <= count; i++) {
    await prisma.seat.upsert({
      where: { label: `Seat ${i}` },
      create: { label: `Seat ${i}` },
      update: {},
    });
  }
  console.log(`Ensured ${count} seats. Assign holders from /admin after people sign in.`);
}

main().finally(() => prisma.$disconnect());
