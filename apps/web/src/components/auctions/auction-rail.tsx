import type { BrowseAuctionsQuery } from "@cardealer/contracts";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { useBrowseAuctions } from "@/api/auctions";
import { Alert } from "@/components/ui/alert";
import { AuctionCard, AuctionCardSkeleton } from "./auction-card";

interface AuctionRailProps {
  id: string;
  title: string;
  description: string;
  /** The browse query this section shows the first page of. */
  query: BrowseAuctionsQuery;
  /** Where "See all" goes (the browse page with the same filters). */
  seeAllTo: string;
  empty: string;
}

/** A home-page section: the first few Auctions of a browse query, as cards. */
export function AuctionRail({ id, title, description, query, seeAllTo, empty }: AuctionRailProps) {
  const { data, isPending, isError } = useBrowseAuctions(query);
  const headingId = `${id}-heading`;

  return (
    <section aria-labelledby={headingId} data-testid={id} className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 id={headingId} className="text-2xl font-bold tracking-tight">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {data && data.total > 0 && (
          <Link to={seeAllTo} className="flex shrink-0 items-center gap-1 text-sm font-medium text-brand-ink hover:underline">
            See all <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </div>
      {isError ? (
        <Alert variant="destructive">We couldn't load these Auctions. Try again in a moment.</Alert>
      ) : isPending ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy>
          {Array.from({ length: query.pageSize ?? 4 }, (_, index) => (
            <li key={index}>
              <AuctionCardSkeleton />
            </li>
          ))}
        </ul>
      ) : data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {data.items.map((auction) => (
            <li key={auction.id}>
              <AuctionCard auction={auction} clockOffset={data.clockOffset} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
