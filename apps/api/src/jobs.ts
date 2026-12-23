import type { Dependencies } from "./container.ts";
import { sessionJobs } from "./modules/auth/session-jobs.ts";
import { auctionJobs } from "./modules/auctions/auction-jobs.ts";
import { subscriptionJobs } from "./modules/billing/subscription-jobs.ts";
import { auctionViewJobs } from "./modules/dashboards/auction-views.ts";
import { conversationJobs } from "./modules/conversations/conversation-jobs.ts";
import { notificationJobs } from "./modules/notifications/notification-jobs.ts";
import { photoJobs } from "./modules/photos/orphaned-photos.ts";
import { saleJobs } from "./modules/sales/sale-jobs.ts";
import { watchlistJobs } from "./modules/watchlist/watchlist-jobs.ts";
import { rateLimitJobs } from "./http/rate-limit.ts";
import type { JobDefinition } from "./ports/job-queue.ts";

/**
 * Every background job of the app (ADR-0005). Add each module's job definitions here; the
 * composition root defines them on `deps.jobs`, and `main.ts` starts the queue. See README.md,
 * "Development > API conventions".
 */
export function jobDefinitions(deps: Dependencies): JobDefinition[] {
  return [
    ...auctionJobs(deps),
    ...saleJobs(deps),
    ...conversationJobs(deps),
    ...notificationJobs(deps),
    ...subscriptionJobs(deps),
    ...watchlistJobs(deps),
    ...auctionViewJobs(deps),
    ...photoJobs(deps),
    ...rateLimitJobs(deps),
    ...sessionJobs(deps),
  ];
}
