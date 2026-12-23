import type { AuctionOutcome, AuctionStatus } from "@cardealer/contracts";
import { formatTimeLeft } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

interface CountdownProps {
  auction: { status: AuctionStatus; startsAt: string; endsAt: string; outcome?: AuctionOutcome | null };
  /** Server minus browser clock, in ms (from the query that loaded the Auction). */
  clockOffset: number;
  className?: string;
}

/** Time left (or until the start), ticking every second on the server's clock; how it ended once Closed. */
export function Countdown({ auction, clockOffset, className }: CountdownProps) {
  const now = useNow() + clockOffset;
  if (auction.status === "REMOVED") return <span className={className}>Removed</span>;
  if (auction.status === "CLOSED") {
    const ended = auction.outcome === "WINNER" ? "Sold" : auction.outcome === "UNSOLD" ? "Closed, unsold" : "Closed";
    return <span className={className}>{ended}</span>;
  }
  if (auction.status === "SCHEDULED") {
    return <span className={className}>Starts in {formatTimeLeft(Date.parse(auction.startsAt) - now)}</span>;
  }
  const left = Date.parse(auction.endsAt) - now;
  return (
    <span className={cn(left > 0 && left < 5 * 60 * 1000 && "text-destructive", className)}>
      {left > 0 ? `${formatTimeLeft(left)} left` : "Ending…"}
    </span>
  );
}
