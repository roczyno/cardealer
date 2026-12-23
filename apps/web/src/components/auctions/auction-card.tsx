import { GHANA_REGIONS, type AuctionSummary } from "@cardealer/contracts";
import { CarFront, Clock, MapPin, Star } from "lucide-react";
import { Link } from "react-router";
import { formatMileage, formatPesewas, formatTimeLeft } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const label = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");

/** Time left for an open Auction, or when a Scheduled one starts, corrected by the server clock offset. */
function Countdown({ auction, clockOffset }: { auction: AuctionSummary; clockOffset: number }) {
  const now = useNow() + clockOffset;
  if (auction.status === "CLOSED") return <span>Closed</span>;
  if (auction.status === "REMOVED") return <span>Removed</span>;
  if (auction.status === "SCHEDULED") {
    return <span>Starts in {formatTimeLeft(Date.parse(auction.startsAt) - now)}</span>;
  }
  const left = Date.parse(auction.endsAt) - now;
  return <span className={cn(left > 0 && left < 60 * 60 * 1000 && "font-semibold text-destructive")}>{formatTimeLeft(left)} left</span>;
}

/** Marks a Featured Auction (Active, by a Premium Seller). */
export function FeaturedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground shadow-xs",
        className,
      )}
    >
      <Star className="size-3.5 fill-current" aria-hidden />
      Featured
    </span>
  );
}

/** An Auction as a result card: Vehicle, price, Location and time left. Links to the Auction page. */
export function AuctionCard({ auction, clockOffset }: { auction: AuctionSummary; clockOffset: number }) {
  const { vehicle } = auction;
  const hasBids = auction.currentBid !== null;
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
      <div className="relative">
        {auction.coverPhoto ? (
          <img
            src={auction.coverPhoto.url}
            alt=""
            loading="lazy"
            decoding="async"
            className="aspect-[4/3] w-full bg-secondary object-cover"
          />
        ) : (
          <div className="flex aspect-[4/3] items-center justify-center bg-secondary text-muted-foreground" aria-hidden>
            <CarFront className="size-12" />
          </div>
        )}
        {auction.featured && <FeaturedBadge className="absolute top-3 left-3" />}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {vehicle.year} · {vehicle.make} {vehicle.model}
          </p>
          <h3 className="mt-1 line-clamp-2 font-semibold">
            <Link to={`/auctions/${auction.id}`} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-ring">
              {auction.title}
            </Link>
          </h3>
        </div>
        <p className="text-sm text-muted-foreground">
          {formatMileage(vehicle.mileageKm)} · {label(vehicle.transmission)} · {label(vehicle.fuelType)}
        </p>
        <div className="mt-auto flex items-end justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground">
              {hasBids ? `Current Bid · ${auction.bidCount} ${auction.bidCount === 1 ? "Bid" : "Bids"}` : "Starting Bid"}
            </p>
            <p className="text-lg font-bold">{formatPesewas(auction.currentBid ?? auction.startingBid)}</p>
          </div>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <Clock className="size-4" aria-hidden />
            <Countdown auction={auction} clockOffset={clockOffset} />
          </p>
        </div>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3.5" aria-hidden />
          {auction.location.city}, {GHANA_REGIONS[auction.location.region].name}
        </p>
      </div>
    </article>
  );
}

export function AuctionCardSkeleton() {
  return (
    <div className="h-full animate-pulse overflow-hidden rounded-xl border bg-card" aria-hidden>
      <div className="aspect-[4/3] bg-secondary" />
      <div className="space-y-3 p-4">
        <div className="h-3 w-1/2 rounded bg-secondary" />
        <div className="h-4 w-3/4 rounded bg-secondary" />
        <div className="h-6 w-1/3 rounded bg-secondary" />
      </div>
    </div>
  );
}
