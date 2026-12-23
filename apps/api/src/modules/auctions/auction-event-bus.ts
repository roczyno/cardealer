import type { Dependencies } from "../../container.ts";
import type { Logger } from "../../logger.ts";
import type { AuctionEvent, AuctionEvents } from "../../ports/auction-events.ts";
import { notificationAuctionSubscriber } from "../notifications/notification-subscribers.ts";
import { watchlistAuctionSubscriber } from "../watchlist/watchlist-subscriber.ts";

/** Reacts to an Auction event, after the change has committed. */
export type AuctionEventSubscriber = (event: AuctionEvent) => void | Promise<void>;

/**
 * The post-commit Auction hook: `afterCommit` publishes every Bid, start and close here. The first
 * subscriber is the AuctionEvents adapter (Socket.IO rooms, or the recording one in tests); the rest are
 * listed in `auctionEventSubscribers` below. Subscribers run in order; one failing is logged and does
 * not stop the others or undo the change, which has already committed.
 */
export class AuctionEventBus implements AuctionEvents {
  readonly #subscribers: AuctionEventSubscriber[] = [];
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  subscribe(subscriber: AuctionEventSubscriber): void {
    this.#subscribers.push(subscriber);
  }

  /** Call only after the change has committed. Never throws. */
  async publish(event: AuctionEvent): Promise<void> {
    for (const subscriber of this.#subscribers) {
      try {
        await subscriber(event);
      } catch (error) {
        this.#logger.error({ err: error, auctionId: event.auctionId, event: event.type }, "Could not publish an Auction event");
      }
    }
  }
}

/**
 * Everything that reacts to Auction events besides the AuctionEvents adapter. Add one line per module:
 *
 * - #28 Notifications: "You were outbid" on BID_PLACED; "Your Auction went Unsold" on AUCTION_CLOSED.
 * - #29 Watchlist: Bidding adds the Auction to the Bidder's Watchlist; a close notifies the watchers.
 */
export function auctionEventSubscribers(deps: Dependencies): AuctionEventSubscriber[] {
  return [notificationAuctionSubscriber(deps), watchlistAuctionSubscriber(deps)];
}
