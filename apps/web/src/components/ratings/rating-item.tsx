import type * as React from "react";
import type { Rating, SaleRole } from "@cardealer/contracts";
import { Link } from "react-router";
import { Stars } from "./stars";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

export const roleLabel = (role: SaleRole) => (role === "SELLER" ? "Seller" : "Winner");

/** One Rating: stars, comment, who gave it (linked to their profile) and when. `about` adds context, e.g. the Auction. */
export function RatingItem({
  rating,
  about,
}: {
  rating: Pick<Rating, "score" | "comment" | "rater" | "raterRole" | "createdAt">;
  about?: React.ReactNode;
}) {
  return (
    <figure className="grid gap-2">
      <Stars score={rating.score} className="text-base" />
      <blockquote className="text-sm whitespace-pre-line">{rating.comment}</blockquote>
      <figcaption className="text-xs text-muted-foreground">
        <Link to={`/users/${rating.rater.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
          {rating.rater.displayName}
        </Link>{" "}
        ({roleLabel(rating.raterRole)}){about && <> · {about}</>} ·{" "}
        <time dateTime={rating.createdAt}>{formatDate(rating.createdAt)}</time>
      </figcaption>
    </figure>
  );
}
