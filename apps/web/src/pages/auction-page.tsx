import { GHANA_REGIONS } from "@cardealer/contracts";
import { LoaderCircle, MapPin, Radio } from "lucide-react";
import { useLocation, useParams } from "react-router";
import { useAuction, useBidHistory, useSimilarAuctions } from "@/api/auctions";
import { ApiError } from "@/api/client";
import { useRecordAuctionView } from "@/api/dashboards";
import { BidHistory, Condition, Description, SellerCard, Specifications } from "@/components/auctions/auction-details";
import { FeaturedBadge, AuctionCard } from "@/components/auctions/auction-card";
import { AskAboutThisCar } from "@/components/auctions/ask-about-this-car";
import { AuctionStatusBadge } from "@/components/auctions/auction-status-badge";
import { BidPanel } from "@/components/auctions/bid-panel";
import { PhotoGallery } from "@/components/auctions/photo-gallery";
import { ReportAuction } from "@/components/moderation/report-auction";
import { WatchButton } from "@/components/auctions/watch-button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { useAuctionLive, type AuctionLiveStatus } from "@/realtime/use-auction-live";
import { NotFoundPage } from "./not-found-page";

function LiveIndicator({ status }: { status: AuctionLiveStatus }) {
  if (status === "refused") return null;
  const live = status === "joined";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground" role="status" aria-label="Live updates">
      <Radio className={cn("size-3.5", live ? "text-brand-teal" : "animate-pulse")} aria-hidden />
      {live ? "Live" : "Reconnecting…"}
    </span>
  );
}

/** Up to 6 open Auctions like this one; nothing when there are none. */
function SimilarAuctions({ id }: { id: string }) {
  const { data } = useSimilarAuctions(id);
  if (!data || data.items.length === 0) return null;
  return (
    <section aria-labelledby="similar-heading" className="grid gap-4">
      <h2 id="similar-heading" className="text-2xl font-bold tracking-tight">
        Similar Auctions
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.items.map((auction) => (
          <li key={auction.id}>
            <AuctionCard auction={auction} clockOffset={data.clockOffset} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** `/auctions/:id`: the Auction, live over Socket.IO, with bidding and Buy Now. */
export function AuctionPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const auction = useAuction(id);
  const bids = useBidHistory(id);
  const live = useAuctionLive(id);
  useRecordAuctionView(id);
  const justPublished = (location.state as { published?: boolean } | null)?.published === true;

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

  const data = auction.data;
  const { vehicle } = data;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8 sm:py-10">
      {justPublished && (
        <Alert className="border-primary/40 bg-primary/10 text-foreground">
          {data.status === "SCHEDULED" ? "Your Auction is scheduled. Bidding opens at its start time." : "Your Auction is live. Share it with buyers!"}
        </Alert>
      )}
      {data.removal && (
        <Alert variant="destructive">
          <p className="font-semibold">CarDealer removed this Auction.</p>
          <p>{data.removal.reason}</p>
        </Alert>
      )}
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AuctionStatusBadge status={data.status} />
          {data.featured && <FeaturedBadge />}
          <LiveIndicator status={live} />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">{data.title}</h1>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>
                {vehicle.year} {vehicle.make} {vehicle.model}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" aria-hidden />
                {data.location.city}, {GHANA_REGIONS[data.location.region].name}
              </span>
            </p>
          </div>
          <div className="shrink-0">
            <WatchButton auction={data} />
          </div>
        </div>
      </header>

      {/* One column on small screens (photos, bidding, the details, then Ask about this car and the Seller); two from lg, the bidding on the right. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
          <div className="order-1 min-w-0">
            <PhotoGallery photos={data.photos} title={data.title} />
          </div>
          <div className="order-3">
            <Description auction={data} />
          </div>
          <div className="order-4">
            <Specifications auction={data} />
          </div>
          <div className="order-5">
            <Condition auction={data} />
          </div>
          {/* Renders nothing for the Seller or while the AI feature is unavailable. */}
          <div className="order-6 empty:hidden">
            <AskAboutThisCar auctionId={data.id} />
          </div>
        </div>
        <aside className="contents lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-6 lg:self-start">
          <div className="order-2">
            <BidPanel auction={data} clockOffset={data.clockOffset} bids={bids.data?.items} />
          </div>
          <div className="order-7 grid gap-2">
            <SellerCard auction={data} />
            <ReportAuction auction={data} />
          </div>
          <div className="order-8">
            <BidHistory bids={bids.data?.items} />
          </div>
        </aside>
      </div>

      <SimilarAuctions id={id} />
    </div>
  );
}
