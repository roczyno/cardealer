import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { notificationService } from "../notifications/notifications.ts";

/** Queue names of the Watchlist jobs (ADR-0005). */
export const WatchlistJob = {
  /** Every minute (and at startup): "ends in 1 hour" to everyone watching an Auction that reached the mark. */
  endingSoon: "watchlist-ending-soon",
  /** `{ auctionId }`, queued by the Auction hook when an Auction closes: "closed" to its watchers. */
  closed: "watchlist-auction-closed",
} as const;

/** How long before the end time watchers are told the Auction ends soon. */
const ENDING_SOON_MS = 60 * 60 * 1000;
/** How many watchers the ending-soon sweep loads at a time. */
const BATCH = 500;

/**
 * The Watchlist notifications. Both are idempotent: the notifications have dedupe keys, so a duplicate,
 * late or retried run notifies nobody twice.
 */
export function watchlistNotifier(deps: Dependencies) {
  const { db, clock, logger } = deps;
  const notifications = notificationService(deps);

  /**
   * "Ends in 1 hour" to each user who was watching when the Auction reached 1 hour before its end time,
   * while it is still open. Reads the current end time, so it follows Extensions (which only happen in the
   * final minutes, long after the mark). Each watcher is marked once told, so later sweeps skip them.
   */
  async function notifyEndingSoon(): Promise<void> {
    for (;;) {
      const now = clock.now();
      const due = await db.$queryRaw<Array<{ userId: string; auctionId: string; title: string }>>`
        SELECT w.user_id AS "userId", w.auction_id AS "auctionId", a.title
        FROM watchlist_entries w JOIN auctions a ON a.id = w.auction_id
        WHERE w.ending_notified_at IS NULL
          AND a.status IN ('SCHEDULED', 'ACTIVE') AND a.ends_at > ${now}
          AND a.ends_at <= ${new Date(now.getTime() + ENDING_SOON_MS)}
          AND w.created_at <= a.ends_at - ${`${ENDING_SOON_MS} milliseconds`}::interval
        ORDER BY a.ends_at, w.auction_id, w.user_id
        LIMIT ${BATCH}`;
      let failed = false;
      for (const { userId, auctionId, title } of due) {
        try {
          await notifications.notify({ type: "WATCHED_AUCTION_ENDING", userId, auction: { id: auctionId, title } });
          await db.watchlistEntry.updateMany({ where: { userId, auctionId }, data: { endingNotifiedAt: now } });
        } catch (error) {
          // Left unmarked: the next sweep tries again.
          failed = true;
          logger.error({ err: error, auctionId, userId }, "Could not notify a watcher that the Auction ends soon");
        }
      }
      if (due.length < BATCH || failed) return;
    }
  }

  /**
   * "Closed" to everyone watching a Closed Auction, with how it ended. Not the Winner: they are told they
   * won (the Seller can't watch their own Auction, and is told how it ended).
   */
  async function notifyClosed(auctionId: string): Promise<void> {
    const auction = await db.auction.findUnique({
      where: { id: auctionId },
      select: { id: true, title: true, status: true, sellerId: true, winnerId: true, currentBid: true },
    });
    if (auction?.status !== "CLOSED") return;
    const watchers = await db.watchlistEntry.findMany({
      where: { auctionId, userId: { notIn: [auction.sellerId, ...(auction.winnerId ? [auction.winnerId] : [])] } },
      select: { userId: true },
      orderBy: { createdAt: "asc" },
    });
    for (const { userId } of watchers) {
      await notifications.notify({
        type: "WATCHED_AUCTION_CLOSED",
        userId,
        auction: { id: auction.id, title: auction.title },
        outcome: auction.winnerId ? "WINNER" : "UNSOLD",
        currentBid: auction.winnerId ? auction.currentBid : null,
      });
    }
  }

  return { notifyEndingSoon, notifyClosed };
}

/** The Watchlist jobs, for `src/jobs.ts`. */
export function watchlistJobs(deps: Dependencies): JobDefinition[] {
  const notifier = watchlistNotifier(deps);
  return [
    { name: WatchlistJob.endingSoon, handler: notifier.notifyEndingSoon, cron: "* * * * *", runAtStartup: true },
    { name: WatchlistJob.closed, handler: (data) => notifier.notifyClosed(String(data.auctionId)) },
  ];
}
