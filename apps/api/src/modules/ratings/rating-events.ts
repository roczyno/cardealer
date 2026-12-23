import type { Dependencies } from "../../container.ts";
import type { Logger } from "../../logger.ts";
import { notificationRatingSubscriber } from "../notifications/notification-subscribers.ts";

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

/** A party of a Completed Sale rated the other. Published once per Rating. For #28: "A Rating was received". */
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

/** Reacts to a Rating event, after the change has committed. */
export type RatingEventSubscriber = (event: RatingEvent) => void | Promise<void>;

/**
 * The post-commit Rating hook (see notes/ratings.md). Subscribers are listed in `ratingEventSubscribers`
 * below and subscribed by the composition root. They run in order; one failing is logged and does not
 * stop the others, fail the request, or undo the Rating.
 */
export class RatingEventBus {
  readonly #subscribers: RatingEventSubscriber[] = [];
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  subscribe(subscriber: RatingEventSubscriber): void {
    this.#subscribers.push(subscriber);
  }

  /** Call only after the change has committed. Never throws. */
  async publish(event: RatingEvent): Promise<void> {
    for (const subscriber of this.#subscribers) {
      try {
        await subscriber(event);
      } catch (error) {
        this.#logger.error(
          { err: error, ratingId: event.rating.id, event: event.type },
          "A Rating event subscriber failed",
        );
      }
    }
  }
}

/**
 * Everything that reacts to Rating events. Add one line per module:
 *
 * - #28 Notifications: on RATING_GIVEN, "A Rating was received" for `rating.rateeId`.
 */
export function ratingEventSubscribers(deps: Dependencies): RatingEventSubscriber[] {
  return [notificationRatingSubscriber(deps)];
}
