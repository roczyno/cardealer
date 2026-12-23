import type { Reputation as ReputationData } from "@cardealer/contracts";
import { cn } from "@/lib/utils";
import { formatScore, Stars } from "./stars";

const ratingsLabel = (count: number) => (count === 1 ? "1 Rating" : `${count} Ratings`);

/**
 * A user's Reputation: average Rating (stars), how many Ratings, and Completion Rate. Self-contained:
 * pass `reputation` from `auction.seller.reputation` (the Seller card) or a public profile.
 * `size="lg"` for a profile header; the default is compact, for cards.
 */
export function Reputation({
  reputation,
  size = "sm",
  className,
}: {
  reputation: ReputationData;
  size?: "sm" | "lg";
  className?: string;
}) {
  const { averageRating, ratingCount, completionRate, completedSales, resolvedSales } = reputation;
  return (
    <div
      role="group"
      aria-label="Reputation"
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", size === "lg" ? "text-base" : "text-sm", className)}
    >
      {averageRating === null ? (
        <span className="text-muted-foreground">No Ratings yet</span>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <Stars score={averageRating} className={size === "lg" ? "text-xl" : "text-base"} />
          <span className="font-semibold" aria-hidden>
            {formatScore(averageRating)}
          </span>
          <span className="text-muted-foreground">({ratingsLabel(ratingCount)})</span>
        </span>
      )}
      {completionRate !== null && (
        <span
          className="text-muted-foreground"
          title={`${completedSales} of ${resolvedSales} resolved Sales were Completed`}
        >
          <span className="font-semibold text-foreground">{completionRate}%</span> Completion Rate
        </span>
      )}
    </div>
  );
}
