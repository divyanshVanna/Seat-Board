/**
 * Local testing helper: issue a Seat Board hook key for a user, or print their presence.
 *   npx tsx --env-file=.env scripts/dev-key.ts issue meera@demo.local
 *   npx tsx --env-file=.env scripts/dev-key.ts show  meera@demo.local
 */
import { prisma } from "../src/lib/db";
import { newHookKey } from "../src/lib/hook-key";

async function main() {
  const [cmd, email] = process.argv.slice(2);
  if (cmd === "issue") {
    const { key, hash, hint } = newHookKey();
    await prisma.user.update({ where: { email }, data: { hookKeyHash: hash, hookKeyHint: hint } });
    console.log(key);
  } else {
    const u = await prisma.user.findUniqueOrThrow({ where: { email }, include: { events: true } });
    console.log(`${email}: lastPingKind=${u.lastPingKind} lastPingAt=${u.lastPingAt?.toISOString()} events=${u.events.length}`);
    console.log(
      `  usage: 5h used ${u.fiveHourUsedPct}% (resets ${u.fiveHourResetsAt?.toISOString()}), ` +
        `week used ${u.weekUsedPct}% (resets ${u.weekResetsAt?.toISOString()})`,
    );
  }
}

main().finally(() => prisma.$disconnect());
