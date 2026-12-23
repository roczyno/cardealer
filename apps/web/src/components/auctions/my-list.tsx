import type { AuctionSummary } from "@cardealer/contracts";
import { CarFront, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AuctionStatusBadge } from "./auction-status-badge";
import { Countdown } from "./countdown";

export const MY_LIST_PAGE_SIZE = 20;

/** The 1-based `?page=` of a list page. */
export function usePageParam(): number {
  const [params] = useSearchParams();
  const page = Number(params.get("page"));
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

interface MyListRowProps {
  auction: AuctionSummary & { outcome?: "WINNER" | "UNSOLD" | null };
  clockOffset: number;
  /** A badge next to the status, e.g. "Winning". */
  badge?: ReactNode;
  /** The amounts that matter for this list, right-aligned. */
  figures: ReactNode;
}

/** One Auction in "My Auctions" or "My Bids": cover, title, status, time left and the list's figures. */
export function MyListRow({ auction, clockOffset, badge, figures }: MyListRowProps) {
  return (
    <article className="relative flex gap-4 p-4 hover:bg-secondary/40 sm:items-center">
      {auction.coverPhoto ? (
        <img src={auction.coverPhoto.url} alt="" loading="lazy" className="h-20 w-28 shrink-0 rounded-md bg-secondary object-cover" />
      ) : (
        <div className="flex h-20 w-28 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground" aria-hidden>
          <CarFront className="size-8" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="truncate font-semibold">
            <Link to={`/auctions/${auction.id}`} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-ring focus-visible:after:ring-inset">
              {auction.title}
            </Link>
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <AuctionStatusBadge status={auction.status} />
            {badge}
            <Countdown auction={auction} clockOffset={clockOffset} />
          </div>
        </div>
        <div className="shrink-0 text-sm sm:text-right">{figures}</div>
      </div>
    </article>
  );
}

interface MyListProps<T> {
  title: string;
  description: string;
  query: { data?: { items: T[]; total: number; totalPages: number; page: number }; isPending: boolean; isError: boolean };
  empty: ReactNode;
  renderItem: (item: T) => ReactNode;
  itemKey: (item: T) => string;
}

/** A signed-in user's list page: heading, rows, empty state and paging through `?page=`. */
export function MyList<T>({ title, description, query, empty, renderItem, itemKey }: MyListProps<T>) {
  const { data, isPending, isError } = query;
  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">{description}</p>
      </header>
      {isError ? (
        <Alert variant="destructive">We couldn't load this list. Try again in a moment.</Alert>
      ) : isPending || !data ? (
        <div className="flex justify-center py-16">
          <LoaderCircle className="size-6 animate-spin text-muted-foreground" aria-label="Loading" />
        </div>
      ) : data.total === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">{empty}</div>
      ) : (
        <>
          <ul aria-label={title} className="divide-y overflow-hidden rounded-xl border bg-card">
            {data.items.map((item) => (
              <li key={itemKey(item)}>{renderItem(item)}</li>
            ))}
          </ul>
          {data.totalPages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between gap-3">
              {data.page > 1 ? (
                <Button variant="outline" asChild>
                  <Link to={`?page=${data.page - 1}`}>
                    <ChevronLeft aria-hidden /> Previous
                  </Link>
                </Button>
              ) : (
                <span />
              )}
              <p className="text-sm text-muted-foreground">
                Page {data.page} of {data.totalPages}
              </p>
              {data.page < data.totalPages ? (
                <Button variant="outline" asChild>
                  <Link to={`?page=${data.page + 1}`}>
                    Next <ChevronRight aria-hidden />
                  </Link>
                </Button>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
