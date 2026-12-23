import { GHANA_REGIONS, type Auction, type Bid } from "@cardealer/contracts";
import { CircleCheck, LoaderCircle, MapPin, TriangleAlert, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { AskSellerButton } from "@/components/conversations/ask-seller-button";
import { Reputation } from "@/components/ratings/reputation";
import { formatMileage, formatPesewas } from "@/lib/format";
import { bodyTypeLabel, CONDITION_ISSUE_LABELS, formatEngineSize, fuelTypeLabel, transmissionLabel } from "@/lib/vehicle-labels";

function Card({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="grid gap-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** The Vehicle's structured fields. */
export function Specifications({ auction }: { auction: Auction }) {
  const { vehicle } = auction;
  const rows: Array<[string, string]> = [
    ["Make", vehicle.make],
    ["Model", vehicle.model],
    ["Year", String(vehicle.year)],
    ["Mileage", formatMileage(vehicle.mileageKm)],
    ["Engine", formatEngineSize(vehicle.engineSizeCc)],
    ["Transmission", transmissionLabel(vehicle.transmission)],
    ["Fuel", fuelTypeLabel(vehicle.fuelType)],
    ["Body type", bodyTypeLabel(vehicle.bodyType)],
    ["Colour", vehicle.colour],
    ...(vehicle.vin ? ([["VIN", vehicle.vin]] as Array<[string, string]>) : []),
  ];
  return (
    <Card title="Specifications">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function Description({ auction }: { auction: Auction }) {
  return (
    <Card title="Description">
      <p className="text-sm leading-relaxed whitespace-pre-line">{auction.vehicle.description}</p>
    </Card>
  );
}

/** Known issues from the checklist, plus the Seller's notes. */
export function Condition({ auction }: { auction: Auction }) {
  const { conditionIssues, conditionNotes } = auction.vehicle;
  return (
    <Card title="Condition">
      {conditionIssues.length === 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck className="size-4 text-brand-ink" aria-hidden />
          The Seller reports no known issues.
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label="Known issues">
          {conditionIssues.map((issue) => (
            <li key={issue} className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-50 px-3 py-1 text-sm text-amber-900">
              <TriangleAlert className="size-3.5" aria-hidden />
              {CONDITION_ISSUE_LABELS[issue]}
            </li>
          ))}
        </ul>
      )}
      {conditionNotes && <p className="text-sm whitespace-pre-line text-muted-foreground">{conditionNotes}</p>}
    </Card>
  );
}

/** Who is selling (linked to their profile) and their Reputation, where the car can be inspected, and "Ask the Seller" (hidden for the Seller). */
export function SellerCard({ auction }: { auction: Auction }) {
  const { seller, location } = auction;
  const initials = seller.displayName
    .split(" ")
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 2);
  return (
    <section aria-label="Seller" className="grid gap-4 rounded-xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-secondary font-semibold text-brand-ink" aria-hidden>
          {initials || <UserRound className="size-5" />}
        </span>
        <div>
          <p className="text-xs text-muted-foreground">Seller</p>
          <p className="font-semibold">
            <Link to={`/users/${seller.id}`} className="underline-offset-4 hover:underline">
              {seller.displayName}
            </Link>
          </p>
        </div>
      </div>
      <Reputation reputation={seller.reputation} />
      <div className="flex items-start gap-2 text-sm">
        <MapPin className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
        <p>
          <span className="block text-xs text-muted-foreground">Location</span>
          <span className="font-medium">
            {location.city}, {GHANA_REGIONS[location.region].name}
          </span>
          <span className="block text-muted-foreground">Where you can inspect the car before the Sale.</span>
        </p>
      </div>
      <AskSellerButton auctionId={auction.id} sellerId={seller.id} className="w-full" />
    </section>
  );
}

const placedAt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" });

/** Every accepted Bid, newest first, kept live by the page. */
export function BidHistory({ bids }: { bids: Bid[] | undefined }) {
  return (
    <section aria-labelledby="bid-history-heading" className="grid gap-3">
      <h2 id="bid-history-heading" className="text-lg font-semibold">
        Bid history
      </h2>
      {!bids ? (
        <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-label="Loading Bids" />
      ) : bids.length === 0 ? (
        <p className="text-sm text-muted-foreground">No Bids yet.</p>
      ) : (
        <ol aria-label="Bid history" className="divide-y rounded-xl border bg-card">
          {bids.map((bid, index) => (
            <li key={bid.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="font-semibold">
                {formatPesewas(bid.amount)}
                {index === 0 && <span className="ml-2 text-xs font-medium text-brand-ink">Highest</span>}
              </span>
              <span className="flex min-w-0 flex-col items-end text-right text-muted-foreground">
                <span className="truncate">
                  {bid.bidder.displayName}
                  {bid.buyNow && " (Buy Now)"}
                </span>
                <time dateTime={bid.placedAt} className="text-xs">
                  {placedAt.format(new Date(bid.placedAt))}
                </time>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
