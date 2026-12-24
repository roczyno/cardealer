import type { WatchlistItem } from "@cardealer/contracts";
import { Link } from "react-router";
import { useSetWatching, useWatchlist } from "@/api/watchlist";
import { MY_LIST_PAGE_SIZE, MyList, MyListRow, usePageParam } from "@/components/auctions/my-list";
import { Button } from "@/components/ui/button";
import { formatPesewas } from "@/lib/format";

function Figures({ item }: { item: WatchlistItem }) {
  const { auction } = item;
  const setWatching = useSetWatching(auction.id);
  const closed = auction.status === "CLOSED";
  return (
    <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1">
      <div>
        <p className="text-xs text-muted-foreground">
          {auction.currentBid === null ? (closed ? "No Bids" : "Starting Bid") : closed ? "Final Bid" : "Current Bid"}
        </p>
        <p className="text-lg font-bold">{formatPesewas(auction.currentBid ?? auction.startingBid)}</p>
      </div>
      {/* Above the row's full-size link, so it stays clickable. */}
      <Button
        variant="ghost"
        size="sm"
        className="relative z-10"
        disabled={setWatching.isPending}
        onClick={() => setWatching.mutate(false)}
        aria-label={`Remove ${auction.title} from your Watchlist`}
      >
        Remove
      </Button>
    </div>
  );
}

/** `/watchlist`: the Auctions the signed-in user follows (added by hand, or by bidding). */
export function WatchlistPage() {
  const page = usePageParam();
  const query = useWatchlist({ page, pageSize: MY_LIST_PAGE_SIZE });
  return (
    <MyList<WatchlistItem>
      title="Watchlist"
      description="Auctions you follow. We'll tell you when each ends in 1 hour and when it closes."
      query={query}
      itemKey={(item) => item.auction.id}
      renderItem={(item) => (
        <MyListRow auction={item.auction} clockOffset={query.data?.clockOffset ?? 0} figures={<Figures item={item} />} />
      )}
      empty={
        <>
          <p className="font-medium">Your Watchlist is empty.</p>
          <p className="text-sm text-muted-foreground">Watch an Auction from its page, or place a Bid, to follow it here.</p>
          <Button asChild>
            <Link to="/auctions">Browse Auctions</Link>
          </Button>
        </>
      }
    />
  );
}
