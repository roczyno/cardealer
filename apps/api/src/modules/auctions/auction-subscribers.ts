import type { Dependencies } from "../../container.ts";
import type { EventSubscriber } from "../../events/event-bus.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { notificationAuctionSubscriber } from "../notifications/notification-subscribers.ts";
import { watchlistAuctionSubscriber } from "../watchlist/watchlist-subscriber.ts";

/**
 * Everything that reacts to Auction events besides the AuctionEvents adapter (Socket.IO rooms), which the
 * composition root subscribes first. Add one line per module:
 *
 * - Notifications: "You were outbid" on BID_PLACED; "Your Auction went Unsold" on AUCTION_CLOSED.
 * - Watchlist: Bidding adds the Auction to the Bidder's Watchlist; a close notifies the watchers.
 */
export function auctionEventSubscribers(deps: Dependencies): EventSubscriber<AuctionEvent>[] {
  return [notificationAuctionSubscriber(deps), watchlistAuctionSubscriber(deps)];
}
