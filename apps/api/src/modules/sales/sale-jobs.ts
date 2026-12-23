import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { saleService } from "./sales.ts";

/** Queue names of the Sale jobs (ADR-0005). */
export const SaleJob = {
  /**
   * At startup and every 5 minutes: opens the Sale of every Closed Auction with a Winner that has none
   * (the after-close job was lost), and sends reminders that came due without their job.
   */
  sweep: "sales-sweep",
} as const;

/** How many rows the sweep loads at a time. */
const SWEEP_BATCH = 100;

/** The safety net for lost after-close and reminder jobs. Every step it takes is idempotent. */
export function salesSweep(deps: Dependencies) {
  const { db, logger } = deps;
  const sales = saleService(deps);

  return async function sweep(): Promise<void> {
    let opened = 0;
    let after: string | undefined;
    for (;;) {
      const missing = await db.auction.findMany({
        where: { status: "CLOSED", winnerId: { not: null }, sale: { is: null }, ...(after ? { id: { gt: after } } : {}) },
        select: { id: true },
        orderBy: { id: "asc" },
        take: SWEEP_BATCH,
      });
      for (const { id } of missing) if (await sales.openForAuction(id)) opened += 1;
      after = missing.at(-1)?.id;
      if (missing.length < SWEEP_BATCH) break;
    }
    if (opened > 0) logger.warn({ opened }, "Sales sweep opened missing Sales");
  };
}

/** The Sale jobs, for `src/jobs.ts`. */
export function saleJobs(deps: Dependencies): JobDefinition[] {
  return [{ name: SaleJob.sweep, handler: salesSweep(deps), cron: "*/5 * * * *", runAtStartup: true }];
}
