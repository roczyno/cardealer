import type { BidStanding, MyBid } from "@cardealer/contracts";
import { Link } from "react-router";
import { useMyBids } from "@/api/auctions";
import { MY_LIST_PAGE_SIZE, MyList, MyListRow, usePageParam } from "@/components/auctions/my-list";
import { Button } from "@/components/ui/button";
import { formatPesewas } from "@/lib/format";
import { cn } from "@/lib/utils";

const STANDING: Record<BidStanding, { label: string; className: string }> = {
  WINNING: { label: "Winning", className: "bg-primary/15 text-brand-ink" },
  OUTBID: { label: "Outbid", className: "bg-amber-100 text-amber-900" },
  WON: { label: "Won", className: "bg-accent text-accent-foreground" },
  LOST: { label: "Not won", className: "bg-muted text-muted-foreground" },
  REMOVED: { label: "Removed", className: "bg-destructive/10 text-destructive" },
};

function StandingBadge({ standing }: { standing: BidStanding }) {
  const { label, className } = STANDING[standing];
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}>{label}</span>;
}

/** `/my-bids`: the Auctions the signed-in user bid on, and whether they are winning or outbid. */
export function MyBidsPage() {
  const page = usePageParam();
  const query = useMyBids({ page, pageSize: MY_LIST_PAGE_SIZE });
  return (
    <MyList<MyBid>
      title="My Bids"
      description="Every Auction you've bid on, and where you stand."
      query={query}
      itemKey={(item) => item.auction.id}
      renderItem={(item) => (
        <MyListRow
          auction={item.auction}
          clockOffset={query.data?.clockOffset ?? 0}
          badge={<StandingBadge standing={item.standing} />}
          figures={
            <dl className="grid grid-cols-[auto_auto] gap-x-3 sm:justify-end">
              <dt className="text-muted-foreground">Your highest Bid</dt>
              <dd className="font-semibold">{formatPesewas(item.myHighestBid)}</dd>
              <dt className="text-muted-foreground">{item.standing === "WON" || item.standing === "LOST" || item.standing === "REMOVED" ? "Final Bid" : "Current Bid"}</dt>
              <dd className="font-semibold">{formatPesewas(item.auction.currentBid ?? item.myHighestBid)}</dd>
            </dl>
          }
        />
      )}
      empty={
        <>
          <p className="font-medium">You haven't placed any Bids yet.</p>
          <Button asChild>
            <Link to="/auctions">Browse Auctions</Link>
          </Button>
        </>
      }
    />
  );
}
