// Fills the database in DATABASE_URL with sample users and the demo marketplace. Safe to re-run.
//
//   pnpm db:seed [--force]
//
// Refuses to run when NODE_ENV=production unless given --force: the sample and demo users share a published
// password, and re-running rebuilds the demo users' Auctions (deleting other people's Bids on them).
import { CommandError, parseOptions, runCommand } from "./command.ts";
import { seedDemoMarketplace } from "./demo-marketplace.ts";
import { seedSampleUsers } from "./sample-users.ts";

const USAGE = `Usage: pnpm db:seed [--force]

Creates (or restores) the sample users and the demo marketplace: demo accounts, Vehicles with photos,
Active, Featured, Scheduled and Closed Auctions, Sales and Ratings. Re-running rebuilds the demo users'
Auctions around the current time. --force allows running with NODE_ENV=production.`;

await runCommand(async (context) => {
  const { force } = parseOptions({ force: { type: "boolean", default: false } }, USAGE);
  if (context.config.NODE_ENV === "production" && !force) {
    throw new CommandError(
      "Refusing to seed: NODE_ENV is production. Sample users share a published password, including an Admin.\n" +
        "If you really mean to seed this database, run again with --force.",
    );
  }
  await seedSampleUsers(context);
  await seedDemoMarketplace(context);
});
