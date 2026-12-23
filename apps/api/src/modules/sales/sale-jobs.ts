import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { createdByForReminder, SALE_REMINDER_DAYS, SALE_REMINDER_JOB, saleService } from "./sales.ts";

/** Queue names of the Sale jobs (ADR-0005). */
export const SaleJob = {
  /** `{ saleId }` 7 and 14 days after the Sale was created: remind both parties while it is unresolved. */
  reminder: SALE_REMINDER_JOB,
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
  const { db, clock, logger } = deps;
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

    // Unresolved Sales with a reminder due that has not gone out (its job was lost or failed).
    const now = clock.now();
    const overdueReminder = SALE_REMINDER_DAYS.map((_, index) => ({
      remindersSent: { lt: index + 1 },
      createdAt: { lte: createdByForReminder(index + 1, now) },
    }));
    let reminded = 0;
    after = undefined;
    for (;;) {
      const due: Array<{ id: string }> = await db.sale.findMany({
        where: { status: "PENDING", OR: overdueReminder, ...(after ? { id: { gt: after } } : {}) },
        select: { id: true },
        orderBy: { id: "asc" },
        take: SWEEP_BATCH,
      });
      for (const { id } of due) if (await sales.remind(id)) reminded += 1;
      after = due.at(-1)?.id;
      if (due.length < SWEEP_BATCH) break;
    }
    if (reminded > 0) logger.info({ reminded }, "Sales sweep sent Sale reminders");
  };
}

/** The Sale jobs, for `src/jobs.ts`. */
export function saleJobs(deps: Dependencies): JobDefinition[] {
  const sales = saleService(deps);
  return [
    {
      name: SaleJob.reminder,
      handler: async (data) => {
        await sales.remind(String(data.saleId));
      },
    },
    { name: SaleJob.sweep, handler: salesSweep(deps), cron: "*/5 * * * *", runAtStartup: true },
  ];
}
