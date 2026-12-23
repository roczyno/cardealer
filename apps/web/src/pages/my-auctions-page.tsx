import type { MyAuction } from "@cardealer/contracts";
import { Plus } from "lucide-react";
import { Link } from "react-router";
import { useMyAuctions } from "@/api/auctions";
import { MY_LIST_PAGE_SIZE, MyList, MyListRow, usePageParam } from "@/components/auctions/my-list";
import { Button } from "@/components/ui/button";
import { formatPesewas } from "@/lib/format";

function Figures({ auction }: { auction: MyAuction }) {
  const bids = auction.bidCount === 1 ? "1 Bid" : `${auction.bidCount} Bids`;
  if (auction.status === "REMOVED") return <p className="font-medium text-destructive">Removed by CarDealer</p>;
  if (auction.status === "CLOSED") {
    if (auction.outcome === "UNSOLD" || (auction.outcome === null && auction.currentBid === null)) {
      return <p className="font-medium text-muted-foreground">{auction.closeReason === "SELLER_CLOSED" ? "Closed early, unsold" : "Unsold"}</p>;
    }
    return (
      <>
        <p className="text-xs text-muted-foreground">{auction.closeReason === "BUY_NOW" ? "Sold with Buy Now" : "Sold for"}</p>
        <p className="text-lg font-bold">{formatPesewas(auction.currentBid ?? 0)}</p>
      </>
    );
  }
  return (
    <>
      <p className="text-xs text-muted-foreground">{auction.currentBid === null ? "Starting Bid" : `Current Bid · ${bids}`}</p>
      <p className="text-lg font-bold">{formatPesewas(auction.currentBid ?? auction.startingBid)}</p>
      <p className="text-xs text-muted-foreground">{auction.watcherCount === 1 ? "1 watching" : `${auction.watcherCount} watching`}</p>
    </>
  );
}

/** `/my-auctions`: the Auctions the signed-in user is selling or has sold. */
export function MyAuctionsPage() {
  const page = usePageParam();
  const query = useMyAuctions({ page, pageSize: MY_LIST_PAGE_SIZE });
  return (
    <MyList<MyAuction>
      title="My Auctions"
      description="Cars you're selling, scheduled, or sold."
      query={query}
      itemKey={(auction) => auction.id}
      renderItem={(auction) => (
        <MyListRow auction={auction} clockOffset={query.data?.clockOffset ?? 0} figures={<Figures auction={auction} />} />
      )}
      empty={
        <>
          <p className="font-medium">You haven't listed a car yet.</p>
          <Button asChild variant="accent">
            <Link to="/sell">
              <Plus aria-hidden /> Sell your car
            </Link>
          </Button>
        </>
      }
    />
  );
}
