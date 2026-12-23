import type { Dependencies } from "../../container.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";

export interface AfterCommit {
  /** Announcements for Socket.IO and others (ADR-0003), in order. */
  events?: AuctionEvent[];
  /** The Auction's end time moved (an Extension): its close job must follow. */
  endTimeChanged?: { auctionId: string; endsAt: Date };
}

/**
 * Side effects of an Auction change that has already committed: rescheduling its lifecycle jobs, then
 * announcing it. Call only after the transaction commits. Failures are logged, never thrown, because
 * the change itself has happened (the close job's recovery sweep covers a missed reschedule).
 */
export async function afterCommit(
  { logger, auctionEvents, auctionScheduler }: Pick<Dependencies, "logger" | "auctionEvents" | "auctionScheduler">,
  { events = [], endTimeChanged }: AfterCommit,
): Promise<void> {
  if (endTimeChanged) {
    try {
      await auctionScheduler.endTimeChanged(endTimeChanged.auctionId, endTimeChanged.endsAt);
    } catch (error) {
      logger.error({ err: error, auctionId: endTimeChanged.auctionId }, "Could not reschedule the Auction's close job");
    }
  }
  for (const event of events) {
    try {
      await auctionEvents.publish(event);
    } catch (error) {
      logger.error({ err: error, auctionId: event.auctionId, event: event.type }, "Could not publish an Auction event");
    }
  }
}
