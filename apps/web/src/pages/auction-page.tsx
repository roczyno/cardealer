import type { Auction, Bid } from "@cardealer/contracts";
import { LoaderCircle, Radio } from "lucide-react";
import { Link, useParams } from "react-router";
import { ApiError } from "@/api/client";
import { useAuction, useBidHistory } from "@/api/auctions";
import { AskSellerButton } from "@/components/conversations/ask-seller-button";
import { Reputation } from "@/components/ratings/reputation";
import { Alert } from "@/components/ui/alert";
import { formatPesewas, formatTimeLeft } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useAuctionLive, type AuctionLiveStatus } from "@/realtime/use-auction-live";
import { NotFoundPage } from "./not-found-page";

// A minimal, live Auction page: the bid panel, countdown and Bid history, kept up to date over
// Socket.IO. The full detail page (gallery, specifications, Seller card, bidding) is #25.

function Countdown({ auction, clockOffset }: { auction: Auction; clockOffset: number }) {
  const now = useNow() + clockOffset;
  if (auction.status === "CLOSED") {
    return <span>{auction.outcome === "WINNER" ? "Sold" : auction.outcome === "UNSOLD" ? "Closed, unsold" : "Closed"}</span>;
  }
  if (auction.status === "SCHEDULED") return <span>Starts in {formatTimeLeft(Date.parse(auction.startsAt) - now)}</span>;
  const left = Date.parse(auction.endsAt) - now;
  return <span className={cn(left > 0 && left < 5 * 60 * 1000 && "text-destructive")}>{formatTimeLeft(left)} left</span>;
}

function LiveIndicator({ status }: { status: AuctionLiveStatus }) {
  if (status === "refused") return null;
  const live = status === "joined";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground" role="status">
      <Radio className={cn("size-3.5", live ? "text-brand-teal" : "animate-pulse")} aria-hidden />
      {live ? "Live" : "Reconnecting…"}
    </span>
  );
}

function BidPanel({ auction, clockOffset }: { auction: Auction; clockOffset: number }) {
  const hasBids = auction.currentBid !== null;
  return (
    <section aria-label="Bid panel" className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-3">
      <div>
        <p className="text-sm text-muted-foreground">{hasBids ? "Current Bid" : "Starting Bid"}</p>
        <p className="text-2xl font-bold" aria-label={hasBids ? "Current Bid" : "Starting Bid"}>
          {formatPesewas(auction.currentBid ?? auction.startingBid)}
        </p>
        <p className="text-sm text-muted-foreground">
          {auction.bidCount === 1 ? "1 Bid" : `${auction.bidCount} Bids`}
        </p>
      </div>
      <div>
        <p className="text-sm text-muted-foreground">Next Bid at least</p>
        <p className="text-lg font-semibold">{auction.status === "CLOSED" ? "—" : formatPesewas(auction.minimumBid)}</p>
      </div>
      <div>
        <p className="text-sm text-muted-foreground">Time left</p>
        <p className="text-lg font-semibold" aria-label="Time left">
          <Countdown auction={auction} clockOffset={clockOffset} />
        </p>
      </div>
    </section>
  );
}

function BidHistoryList({ bids }: { bids: Bid[] | undefined }) {
  if (!bids) return <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label="Loading Bids" />;
  if (bids.length === 0) return <p className="text-sm text-muted-foreground">No Bids yet.</p>;
  return (
    <ol aria-label="Bid history" className="divide-y rounded-xl border">
      {bids.map((bid) => (
        <li key={bid.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
          <span className="font-semibold">{formatPesewas(bid.amount)}</span>
          <span className="text-muted-foreground">
            {bid.bidder.displayName}
            {bid.buyNow && " (Buy Now)"}
          </span>
          <time dateTime={bid.placedAt} className="text-muted-foreground">
            {new Date(bid.placedAt).toLocaleString()}
          </time>
        </li>
      ))}
    </ol>
  );
}

export function AuctionPage() {
  const { id = "" } = useParams();
  const auction = useAuction(id);
  const bids = useBidHistory(id);
  const live = useAuctionLive(id);

  if (auction.error instanceof ApiError && auction.error.status === 404) return <NotFoundPage />;
  if (auction.error) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12">
        <Alert variant="destructive">{auction.error.message}</Alert>
      </section>
    );
  }
  if (!auction.data) {
    return (
      <section className="flex justify-center py-24">
        <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label="Loading Auction" />
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <LiveIndicator status={live} />
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{auction.data.title}</h1>
        {/* The Seller (#30); #25's Seller card takes this over. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" aria-label="Seller" role="group">
          <span className="text-muted-foreground">
            Sold by{" "}
            <Link to={`/users/${auction.data.seller.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
              {auction.data.seller.displayName}
            </Link>
          </span>
          <Reputation reputation={auction.data.seller.reputation} />
        </div>
        <AskSellerButton auctionId={auction.data.id} sellerId={auction.data.seller.id} className="self-start" />
      </header>
      <BidPanel auction={auction.data} clockOffset={auction.data.clockOffset} />
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Bid history</h2>
        <BidHistoryList bids={bids.data?.items} />
      </div>
    </section>
  );
}
