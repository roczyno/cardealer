import type { Dependencies } from "../../container.ts";
import type { AuctionScheduler } from "../../ports/auction-scheduler.ts";
import type { JobDefinition, JobQueue } from "../../ports/job-queue.ts";
import { saleService } from "../sales/sales.ts";
import { afterCommit } from "./after-commit.ts";
import { OPEN_STATUSES } from "./auction-status.ts";

/** Queue names of the Auction lifecycle jobs (ADR-0005). */
export const AuctionJob = {
  /** `{ auctionId }` at `startsAt`: Scheduled -> Active. */
  start: "auction-start",
  /** `{ auctionId }` at `endsAt` (re-sent on each Extension): finalise as Closed with Winner or Unsold. */
  close: "auction-close",
  /** At startup and every minute: start and close every Auction whose job is overdue or was lost. */
  sweep: "auction-sweep",
  /** `{ auctionId }` right after any close commits (end time, Buy Now, Seller): the after-close work. */
  closed: "auction-closed",
} as const;

/** How many overdue Auctions the sweep loads at a time. */
const SWEEP_BATCH = 100;

interface AuctionIdData {
  [key: string]: unknown;
  auctionId: string;
}

/** The `AuctionScheduler` port, implemented with background jobs. */
export function auctionJobScheduler(jobs: JobQueue): AuctionScheduler {
  return {
    async auctionCreated({ id, status, startsAt, endsAt }) {
      if (status === "SCHEDULED") await jobs.send(AuctionJob.start, { auctionId: id }, { runAt: startsAt });
      await jobs.send(AuctionJob.close, { auctionId: id }, { runAt: endsAt });
    },
    async endTimeChanged(auctionId, endsAt) {
      // The job queued for the old end time still runs, finds the Auction not yet due, and does nothing.
      await jobs.send(AuctionJob.close, { auctionId }, { runAt: endsAt });
    },
    async auctionClosed(auctionId) {
      await jobs.send(AuctionJob.closed, { auctionId });
    },
  };
}

/**
 * Moves Auctions through their lifecycle on the server's clock. Each step is one conditional update
 * that only matches when the step is due and not yet done, so a late, early, retried or duplicate
 * run changes nothing. Bids never depend on these steps having run: placement checks the end time
 * itself (ADR-0004/0005), so a late close job can't let a late Bid in.
 */
export function auctionLifecycle(deps: Dependencies) {
  const { db, clock, logger } = deps;
  const sales = saleService(deps);

  /** Scheduled -> Active once its start time has come (and before its end time). */
  async function start(auctionId: string): Promise<void> {
    const now = clock.now();
    const [started] = await db.auction.updateManyAndReturn({
      where: { id: auctionId, status: "SCHEDULED", startsAt: { lte: now }, endsAt: { gt: now } },
      data: { status: "ACTIVE", updatedAt: now },
      select: { startsAt: true, endsAt: true },
    });
    if (!started) return;
    await afterCommit(deps, { events: [{ type: "AUCTION_STARTED", auctionId, ...started }] });
  }

  /**
   * Finalises an Auction whose end time has passed: Closed (reason END_TIME_PASSED) at its end time, with the
   * holder of the Current Bid as Winner, or Unsold when there were no Bids. Waits for Bids in flight:
   * the update takes the row lock a Bid holds, and an Extension committed meanwhile makes it match nothing.
   */
  async function close(auctionId: string): Promise<void> {
    const now = clock.now();
    const [closed] = await db.$queryRaw<Array<{ winnerId: string | null; currentBid: number | null; closedAt: Date }>>`
      UPDATE auctions
      SET status = 'CLOSED', closed_at = ends_at, close_reason = 'END_TIME_PASSED', winner_id = high_bidder_id, updated_at = ${now}
      WHERE id = ${auctionId}::uuid AND status IN ('SCHEDULED', 'ACTIVE') AND ends_at <= ${now}
      RETURNING winner_id AS "winnerId", current_bid AS "currentBid", closed_at AS "closedAt"`;
    if (!closed) return;
    await afterCommit(deps, { events: [{ type: "AUCTION_CLOSED", auctionId, closeReason: "END_TIME_PASSED", ...closed }] });
  }

  /** The safety net for lost, failed or skipped jobs: starts and closes everything overdue. */
  async function sweep(): Promise<void> {
    const now = clock.now();
    const starting = await db.auction.findMany({
      where: { status: "SCHEDULED", startsAt: { lte: now }, endsAt: { gt: now } },
      select: { id: true },
      orderBy: { startsAt: "asc" },
    });
    for (const { id } of starting) await start(id);

    let closed = 0;
    for (;;) {
      // Each close removes its Auction from this query (and Bids can't move a past end time), so this ends.
      const overdue = await db.auction.findMany({
        where: { status: { in: [...OPEN_STATUSES] }, endsAt: { lte: now } },
        select: { id: true },
        orderBy: { endsAt: "asc" },
        take: SWEEP_BATCH,
      });
      for (const { id } of overdue) await close(id);
      closed += overdue.length;
      if (overdue.length < SWEEP_BATCH) break;
    }
    if (starting.length > 0 || closed > 0) {
      logger.warn({ started: starting.length, closed }, "Recovery sweep finalised overdue Auctions");
    }
  }

  /**
   * Work that follows every close, whatever closed it. Runs as its own job so it is retried until it
   * succeeds: opens the Sale when there is a Winner (#26; the Sales sweep covers a lost job), and is
   * the place for Notifications (You won, Your Auction sold / went Unsold). Every step must be
   * idempotent: the job may run more than once.
   */
  async function afterClose(auctionId: string): Promise<void> {
    const auction = await db.auction.findUnique({
      where: { id: auctionId },
      select: { status: true, closeReason: true, winnerId: true, currentBid: true },
    });
    if (auction?.status !== "CLOSED") return;
    logger.info(
      { auctionId, closeReason: auction.closeReason, outcome: auction.winnerId ? "WINNER" : "UNSOLD" },
      "Auction closed",
    );
    await sales.openForAuction(auctionId);
  }

  return { start, close, sweep, afterClose };
}

/** The Auction lifecycle jobs, for `src/jobs.ts`. */
export function auctionJobs(deps: Dependencies): JobDefinition[] {
  const lifecycle = auctionLifecycle(deps);
  const forAuction = (name: string, run: (auctionId: string) => Promise<void>): JobDefinition<AuctionIdData> => ({
    name,
    handler: ({ auctionId }) => run(auctionId),
  });
  return [
    forAuction(AuctionJob.start, lifecycle.start),
    forAuction(AuctionJob.close, lifecycle.close),
    forAuction(AuctionJob.closed, lifecycle.afterClose),
    { name: AuctionJob.sweep, handler: lifecycle.sweep, cron: "* * * * *", runAtStartup: true },
  ] as JobDefinition[];
}
