import { createHmac, randomBytes } from "node:crypto";
import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";

/** Who opened an Auction page: a signed-in user, or a visitor known only by IP address and browser. */
export type Viewer = { userId: string } | { ip: string; userAgent: string };

type Db = Dependencies["db"];

const forgetSaltsBefore = (db: Db, day: Date) => db.auctionViewSalt.deleteMany({ where: { day: { lt: day } } });

/** Shortly after midnight UTC (and at startup): deletes every salt older than today. Idempotent. */
export function auctionViewJobs(deps: Pick<Dependencies, "db" | "clock">): JobDefinition[] {
  return [
    {
      name: "auction-view-salts.forget",
      cron: "1 0 * * *",
      runAtStartup: true,
      handler: async () => {
        await forgetSaltsBefore(deps.db, new Date(utcDay(deps.clock.now())));
      },
    },
  ];
}

/** The UTC calendar day of an instant, as `YYYY-MM-DD`. */
export const utcDay = (instant: Date) => instant.toISOString().slice(0, 10);

/**
 * Auction views for the Seller dashboard (spec 6.2), counted once per viewer per UTC day.
 *
 * Privacy: a view row holds only the Auction, the day and `HMAC-SHA256(daySalt, identity)`, where the
 * identity is the user id or, for a visitor, IP address + User-Agent (as Plausible does: no cookie, no
 * consent banner). Each day gets a fresh random salt in `auction_view_salts`; older salts are deleted on
 * the first view of a new day and by the daily `auction-view-salts.forget` job, after which nobody (us
 * included) can recompute or link those keys. The
 * same person is therefore a different viewer on different days, which is all "per viewer per day" needs.
 * A visitor who later signs in the same day counts once more; that over-count is accepted.
 *
 * Not counted: the Seller's own views and Removed Auctions.
 */
export function auctionViews(deps: Pick<Dependencies, "db" | "clock">) {
  const { db, clock } = deps;
  let current: { day: string; salt: Uint8Array } | undefined;

  async function saltOf(day: string): Promise<Uint8Array> {
    if (current?.day === day) return current.salt;
    const date = new Date(day);
    // Another server may have made today's salt already: the first one stored wins.
    await db.auctionViewSalt.createMany({ data: [{ day: date, salt: randomBytes(32) }], skipDuplicates: true });
    await forgetSaltsBefore(db, date);
    const stored = await db.auctionViewSalt.findUniqueOrThrow({ where: { day: date } });
    current = { day, salt: stored.salt };
    return stored.salt;
  }

  return {
    /** Counts the view if it is the viewer's first today; false when not counted (or no such Auction). */
    async record(auctionId: string, viewer: Viewer): Promise<boolean> {
      const day = utcDay(clock.now());
      const identity = "userId" in viewer ? `user:${viewer.userId}` : `visitor:${viewer.ip}\n${viewer.userAgent}`;
      const viewerKey = createHmac("sha256", await saltOf(day)).update(identity).digest("hex");
      const userId = "userId" in viewer ? viewer.userId : null;
      // status::text so the guard holds before and after REMOVED joins the enum (#40).
      const inserted = await db.$executeRaw`
        INSERT INTO "auction_views" ("auction_id", "day", "viewer_key")
        SELECT "id", ${day}::date, ${viewerKey} FROM "auctions"
        WHERE "id" = ${auctionId}::uuid AND "seller_id" IS DISTINCT FROM ${userId}::uuid
          AND "status"::text <> 'REMOVED'
        ON CONFLICT DO NOTHING`;
      return inserted > 0;
    },
  };
}
