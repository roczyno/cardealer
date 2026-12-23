import type { Dependencies } from "./container.ts";
import { auctionJobs } from "./modules/auctions/auction-jobs.ts";
import type { JobDefinition } from "./ports/job-queue.ts";

/**
 * Every background job of the app (ADR-0005). Add each module's job definitions here; the
 * composition root defines them on `deps.jobs`, and `main.ts` starts the queue. See notes/jobs.md.
 */
export function jobDefinitions(deps: Dependencies): JobDefinition[] {
  return [...auctionJobs(deps)];
}
