import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { useBrowseAuctions } from "@/api/auctions";
import { AuctionCard, AuctionCardSkeleton } from "@/components/auctions/auction-card";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { browseSearchParams } from "@/lib/auction-filters";
import { FilterChips } from "./filter-chips";
import { NaturalLanguageSearchBox } from "./natural-language-search-box";
import { useSearchInterpretation, type SearchInterpretationState } from "./use-search-interpretation";

const RESULTS = 8;

/**
 * Natural-language search on the home page hero: the box, then the understood filters as editable chips
 * and the first matching Auctions. Until the browse page exists (#25) this is where it lives; #25 reuses
 * `NaturalLanguageSearchBox` and `FilterChips` with its own results.
 */
export function HomeSearch() {
  const { interpretation, onInterpreted, setFilters, dismissUnrecognized, clear } = useSearchInterpretation();

  return (
    <div className="flex w-full max-w-3xl flex-col gap-4">
      <NaturalLanguageSearchBox onInterpreted={onInterpreted} />
      {interpretation && (
        <section aria-label="Search results" className="flex flex-col gap-4" data-testid="search-results">
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-medium">How we understood “{interpretation.query}”</h2>
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={clear}>
                Clear
              </Button>
            </div>
            {Object.keys(interpretation.filters).length === 0 && (
              <p className="text-sm text-muted-foreground">No filters: showing every Auction.</p>
            )}
          </div>
          <FilterChips
            filters={interpretation.filters}
            onChange={setFilters}
            unrecognized={interpretation.unrecognized}
            onDismissUnrecognized={dismissUnrecognized}
          />
          <SearchResults interpretation={interpretation} />
        </section>
      )}
    </div>
  );
}

function SearchResults({ interpretation }: { interpretation: SearchInterpretationState }) {
  const { filters, sort } = interpretation;
  const { data, isPending, isError } = useBrowseAuctions({ ...filters, ...(sort ? { sort } : {}), pageSize: RESULTS });

  if (isError) return <Alert variant="destructive">We couldn't load matching Auctions. Try again in a moment.</Alert>;
  if (isPending) {
    return (
      <ul className="grid gap-4 sm:grid-cols-2" aria-busy>
        {Array.from({ length: 2 }, (_, index) => (
          <li key={index}>
            <AuctionCardSkeleton />
          </li>
        ))}
      </ul>
    );
  }
  if (data.total === 0) {
    return (
      <p className="rounded-xl border border-dashed bg-card p-6 text-center text-muted-foreground">
        No Auctions match these filters. Remove a filter or try other words.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {data.total === 1 ? "1 Auction matches" : `${data.total} Auctions match`}
      </p>
      <ul className="grid gap-4 sm:grid-cols-2">
        {data.items.map((auction) => (
          <li key={auction.id}>
            <AuctionCard auction={auction} clockOffset={data.clockOffset} />
          </li>
        ))}
      </ul>
      {data.total > data.items.length && (
        <Link
          to={`/auctions?${browseSearchParams(filters, sort).toString()}`}
          className="flex items-center gap-1 self-start text-sm font-medium text-brand-ink hover:underline"
        >
          See all {data.total} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}
