import type { Dependencies } from "../../container.ts";
import type { EventSubscriber } from "../../events/event-bus.ts";
import { notificationRatingSubscriber } from "../notifications/notification-subscribers.ts";
import type { RatingEvent } from "./rating-events.ts";

/**
 * Everything that reacts to Rating events, subscribed to `deps.ratingEvents` by the composition root.
 * Add one line per module:
 *
 * - Notifications: on RATING_GIVEN, "A Rating was received" for `rating.rateeId`.
 */
export function ratingEventSubscribers(deps: Dependencies): EventSubscriber<RatingEvent>[] {
  return [notificationRatingSubscriber(deps)];
}
