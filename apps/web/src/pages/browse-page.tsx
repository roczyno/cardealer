import { AuctionSortSchema, type AuctionFilters, type AuctionSort, type SearchInterpretation } from "@cardealer/contracts";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useBrowseAuctions } from "@/api/auctions";
import { AuctionCard, AuctionCardSkeleton } from "@/components/auctions/auction-card";
import { AddFilter, FilterChips } from "@/components/search/filter-chips";
import { NaturalLanguageSearchBox } from "@/components/search/natural-language-search-box";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { removeChip } from "@/lib/auction-filters";
import { readBrowseParams, writeBrowseParams, type BrowseState } from "@/lib/browse-params";

const PAGE_SIZE = 24;

const SORT_LABELS: Record<AuctionSort, string> = {
  ENDING_SOONEST: "Ending soonest",
  NEWEST: "Newly listed",
  PRICE_ASC: "Price: low to high",
  PRICE_DESC: "Price: high to low",
};

/** The keyword box: words to find in the make, model, title and description (`q`). */
function KeywordSearch({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  const [last, setLast] = useState(value);
  // Follow the URL when it changes from elsewhere (a removed chip, back button, natural-language search).
  if (value !== last) {
    setLast(value);
    setText(value);
  }
  const inputId = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim());
  };
  return (
    <form role="search" aria-label="Search Auctions" onSubmit={submit} className="flex gap-2">
      <label htmlFor={inputId} className="sr-only">
        Search Auctions
      </label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={inputId}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={200}
          placeholder="Make, model or keywords, e.g. Corolla one owner"
          className="h-11 bg-card pl-9"
        />
      </div>
      <Button type="submit" size="lg">
        Search
      </Button>
    </form>
  );
}

function Pagination({ state, totalPages, to }: { state: BrowseState; totalPages: number; to: (page: number) => string }) {
  if (totalPages <= 1) return null;
  const { page } = state;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t pt-5">
      {page > 1 ? (
        <Button variant="outline" asChild>
          <Link to={to(page - 1)} rel="prev">
            <ChevronLeft aria-hidden /> Previous
          </Link>
        </Button>
      ) : (
        <span />
      )}
      <p className="text-sm text-muted-foreground" aria-current="page">
        Page {page} of {totalPages}
      </p>
      {page < totalPages ? (
        <Button variant="outline" asChild>
          <Link to={to(page + 1)} rel="next">
            Next <ChevronRight aria-hidden />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}

/**
 * `/auctions`: browse and search. Everything that shapes the results (filters, words, sort, page)
 * lives in the URL, so results can be shared, bookmarked and navigated with back and forward.
 */
export function BrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = readBrowseParams(searchParams);
  const { filters, sort, page } = state;
  // Parts of a natural-language query that weren't understood: shown until dismissed or the next search.
  const [unrecognized, setUnrecognized] = useState<string[]>([]);
  const { data, isPending, isError, isPlaceholderData } = useBrowseAuctions({ ...filters, sort, page, pageSize: PAGE_SIZE });
  const sortId = useId();

  const go = (next: Partial<BrowseState>) => setSearchParams(writeBrowseParams({ ...state, page: 1, ...next }));
  const setFilters = (next: AuctionFilters) => go({ filters: next });
  const pageLink = (target: number) => `/auctions?${writeBrowseParams({ ...state, page: target }).toString()}`;

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [page]);

  const onInterpreted = (interpretation: SearchInterpretation) => {
    setUnrecognized(interpretation.unrecognized);
    go({ filters: interpretation.filters, sort: interpretation.sort ?? sort });
  };
  const hasFilters = Object.keys(filters).length > 0;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Browse Auctions</h1>
        <p className="text-muted-foreground">Cars for sale across Ghana, open for bids, starting soon, or recently ended.</p>
      </header>

      <div className="grid gap-4 rounded-xl border bg-secondary/40 p-4 sm:p-5">
        <KeywordSearch value={filters.q ?? ""} onSearch={(q) => setFilters(q ? { ...filters, q } : removeChip(filters, "q"))} />
        <NaturalLanguageSearchBox onInterpreted={onInterpreted} />
      </div>

      <section aria-label="Filters and sorting" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden />
          <AddFilter filters={filters} onChange={setFilters} />
          {hasFilters && (
            <Button type="button" variant="link" size="sm" className="h-auto px-1" onClick={() => setFilters({})}>
              Clear all
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <label htmlFor={sortId} className="text-sm whitespace-nowrap text-muted-foreground">
              Sort by
            </label>
            <NativeSelect
              id={sortId}
              value={sort}
              onChange={(event) => go({ sort: event.target.value as AuctionSort })}
              className="w-44"
            >
              {AuctionSortSchema.options.map((option) => (
                <option key={option} value={option}>
                  {SORT_LABELS[option]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <FilterChips
          filters={filters}
          onChange={setFilters}
          unrecognized={unrecognized}
          onDismissUnrecognized={(part) => setUnrecognized((parts) => parts.filter((p) => p !== part))}
        />
      </section>

      <section aria-label="Results" aria-busy={isPending || isPlaceholderData} className="flex flex-col gap-4">
        {isError ? (
          <Alert variant="destructive">We couldn't load Auctions. Try again in a moment.</Alert>
        ) : isPending ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <li key={index}>
                <AuctionCardSkeleton />
              </li>
            ))}
          </ul>
        ) : data.total === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
            <p className="font-medium">No Auctions match{hasFilters ? " these filters" : " yet"}.</p>
            <p className="text-sm text-muted-foreground">
              {hasFilters ? "Remove a filter or try other words." : "Check back soon, or be the first to list a car."}
            </p>
            {hasFilters && (
              <Button type="button" variant="outline" onClick={() => setFilters({})}>
                Clear all filters
              </Button>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {data.total === 1 ? "1 Auction" : `${data.total.toLocaleString()} Auctions`}
            </p>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.items.map((auction) => (
                <li key={auction.id}>
                  <AuctionCard auction={auction} clockOffset={data.clockOffset} />
                </li>
              ))}
            </ul>
            <Pagination state={state} totalPages={data.totalPages} to={pageLink} />
          </>
        )}
      </section>
    </div>
  );
}
