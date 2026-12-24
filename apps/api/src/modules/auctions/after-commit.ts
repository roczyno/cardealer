import type { Dependencies } from "../../container.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";

export interface AfterCommit {
  /** A new Auction: schedule its start (when Scheduled) and close jobs. */
  created?: { id: string; status: "SCHEDULED" | "ACTIVE"; startsAt: Date; endsAt: Date };
  /** The Auction's end time moved (an Extension): its close job must follow. */
  endTimeChanged?: { auctionId: string; endsAt: Date };
  /**
   * Announcements for Socket.IO and others (ADR-0003), in order. An `AUCTION_CLOSED` event also
   * queues the after-close job (`AuctionJob.closed`), so every close goes through here.
   */
  events?: AuctionEvent[];
}

/**
 * Side effects of an Auction change that has already committed: scheduling its lifecycle jobs, then
 * announcing it. Call only after the transaction commits. Failures are logged, never thrown, because
 * the change itself has happened (the recovery sweep covers a missed start or close job).
 */
export async function afterCommit(
  { logger, auctionEvents, auctionScheduler }: Pick<Dependencies, "logger" | "auctionEvents" | "auctionScheduler">,
  { created, endTimeChanged, events = [] }: AfterCommit,
): Promise<void> {
  const attempt = async (failure: string, context: Record<string, unknown>, step: () => void | Promise<void>) => {
    try {
      await step();
    } catch (error) {
      logger.error({ err: error, ...context }, failure);
    }
  };

  if (created) {
    await attempt("Could not schedule the Auction's lifecycle jobs", { auctionId: created.id }, () =>
      auctionScheduler.auctionCreated(created),
    );
  }
  if (endTimeChanged) {
    await attempt("Could not reschedule the Auction's close job", { auctionId: endTimeChanged.auctionId }, () =>
      auctionScheduler.endTimeChanged(endTimeChanged.auctionId, endTimeChanged.endsAt),
    );
  }
  for (const event of events) {
    if (event.type === "AUCTION_CLOSED") {
      await attempt("Could not queue the Auction's after-close job", { auctionId: event.auctionId }, () =>
        auctionScheduler.auctionClosed(event.auctionId),
      );
    }
    await attempt("Could not publish an Auction event", { auctionId: event.auctionId, event: event.type }, () =>
      auctionEvents.publish(event),
    );
  }
}
