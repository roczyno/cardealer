import type { Dependencies } from "../../container.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { watchlistService } from "./watchlist.ts";

/**
 * The Watchlist's reaction to the Auction hook (listed in `auctionEventSubscribers`):
 * BID_PLACED adds the Auction to the Bidder's Watchlist (not for Buy Now: that Bid closed it).
 */
export function watchlistAuctionSubscriber(deps: Dependencies) {
  const watchlist = watchlistService(deps);

  return async (event: AuctionEvent): Promise<void> => {
    if (event.type === "BID_PLACED" && !event.bid.buyNow) {
      await watchlist.add(event.auctionId, event.bid.bidder.id);
    }
  };
}
