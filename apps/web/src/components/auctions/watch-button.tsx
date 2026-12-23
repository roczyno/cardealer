import type { Auction } from "@cardealer/contracts";
import { Eye } from "lucide-react";
import { Link, useLocation } from "react-router";
import { describeError } from "@/api/auth";
import { useSetWatching, useWatchStatus } from "@/api/watchlist";
import { loginPath } from "@/auth/route-guards";
import { useSession } from "@/auth/session";
import { Button } from "@/components/ui/button";

const watchers = (count: number) => (count === 1 ? "1 person watching" : `${count} people watching`);

/**
 * The Auction page's Watchlist control: a Watch / Watching toggle for signed-in users (a log-in link for
 * visitors), and for the Seller, how many people watch their Auction. Bidding watches automatically.
 */
export function WatchButton({ auction }: { auction: Auction }) {
  const session = useSession();
  const location = useLocation();
  const status = useWatchStatus(auction.id);
  const setWatching = useSetWatching(auction.id);
  const closed = auction.status === "CLOSED";

  if (session.status === "loading") return null;
  if (session.status !== "signed-in") {
    if (closed) return null;
    return (
      <Button asChild variant="outline" size="sm">
        <Link to={loginPath(location.pathname)}>
          <Eye aria-hidden /> Log in to watch
        </Link>
      </Button>
    );
  }
  if (!status.data) return null;
  if (session.user.id === auction.seller.id) {
    return (
      <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" aria-label="Watchers">
        <Eye className="size-4" aria-hidden />
        {watchers(status.data.watcherCount ?? 0)}
      </p>
    );
  }

  const { watching } = status.data;
  // Nothing more to watch for once Closed, but it can still be taken off the Watchlist.
  if (closed && !watching) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant={watching ? "default" : "outline"}
        size="sm"
        aria-pressed={watching}
        disabled={setWatching.isPending}
        onClick={() => setWatching.mutate(!watching)}
        title={watching ? "Remove from your Watchlist" : "Add to your Watchlist: we'll tell you when it ends soon and when it closes"}
      >
        <Eye aria-hidden />
        {watching ? "Watching" : "Watch"}
      </Button>
      {setWatching.error && (
        <p role="alert" className="text-xs text-destructive">
          {describeError(setWatching.error)}
        </p>
      )}
    </div>
  );
}
