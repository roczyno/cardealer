import { EventBus } from "../../events/event-bus.ts";
import type { Logger } from "../../logger.ts";

/** What every Rating event carries: the Rating as it is after the change. */
export interface RatingSnapshot {
  id: string;
  saleId: string;
  auctionId: string;
  /** Who gave it. */
  raterId: string;
  raterRole: "SELLER" | "WINNER";
  /** Who received it: the other party of the Sale. */
  rateeId: string;
  score: number;
  comment: string;
}

/** A party of a Completed Sale rated the other. Published once per Rating. For Notifications: "A Rating was received". */
export interface RatingGivenEvent {
  type: "RATING_GIVEN";
  rating: RatingSnapshot;
}

/** The rater changed their Rating within its 24-hour edit window. */
export interface RatingEditedEvent {
  type: "RATING_EDITED";
  rating: RatingSnapshot;
}

export type RatingEvent = RatingGivenEvent | RatingEditedEvent;

/** The post-commit Rating hook. Its subscribers are listed in `ratingEventSubscribers` (`rating-subscribers.ts`). */
export type RatingEvents = EventBus<RatingEvent>;

export const createRatingEvents = (logger: Logger): RatingEvents =>
  new EventBus<RatingEvent>(logger, {
    failureMessage: "A Rating event subscriber failed",
    logContext: (event) => ({ ratingId: event.rating.id }),
  });
