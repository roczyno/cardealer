import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { toSaleSnapshot } from "../sales/sale-view.ts";
import { conversationService } from "./conversations.ts";

/** Queue names of the Conversation jobs (ADR-0005). */
export const ConversationJob = {
  /**
   * At startup and every 5 minutes: posts the Sale summary to the Winner's Conversation for every Sale
   * that has none (the in-process SALE_CREATED event is lost if the process dies right after the commit).
   */
  sweep: "conversations-sweep",
} as const;

const SWEEP_BATCH = 100;

/** The safety net for lost SALE_CREATED events. `openForSale` is idempotent. */
export function conversationsSweep(deps: Dependencies) {
  const { db, logger } = deps;
  const conversations = conversationService(deps);

  return async function sweep(): Promise<void> {
    let posted = 0;
    let after: string | undefined;
    for (;;) {
      const missing = await db.sale.findMany({
        where: { systemMessages: { none: {} }, ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: "asc" },
        take: SWEEP_BATCH,
      });
      for (const sale of missing) if (await conversations.openForSale(toSaleSnapshot(sale))) posted += 1;
      after = missing.at(-1)?.id;
      if (missing.length < SWEEP_BATCH) break;
    }
    if (posted > 0) logger.warn({ posted }, "Conversations sweep posted missing Sale summaries");
  };
}

/** The Conversation jobs, for `src/jobs.ts`. */
export function conversationJobs(deps: Dependencies): JobDefinition[] {
  return [{ name: ConversationJob.sweep, handler: conversationsSweep(deps), cron: "*/5 * * * *", runAtStartup: true }];
}
