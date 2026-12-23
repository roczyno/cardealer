import type { Dependencies } from "../../container.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { WatchlistJob } from "./watchlist-jobs.ts";
import { watchlistService } from "./watchlist.ts";

/**
 * The Watchlist's reaction to the Auction hook (listed in `auctionEventSubscribers`):
 * - BID_PLACED adds the Auction to the Bidder's Watchlist (not for Buy Now: that Bid closed it).
 * - AUCTION_CLOSED (every close: end time, Buy Now, Seller) queues the job that tells its watchers, so
 *   however many there are, it runs off the request and is retried.
 */
export function watchlistAuctionSubscriber(deps: Dependencies) {
  const watchlist = watchlistService(deps);

  return async (event: AuctionEvent): Promise<void> => {
    if (event.type === "BID_PLACED" && !event.bid.buyNow) {
      await watchlist.add(event.auctionId, event.bid.bidder.id);
    }
    if (event.type === "AUCTION_CLOSED") {
      await deps.jobs.send(WatchlistJob.closed, { auctionId: event.auctionId });
    }
  };
}
