import {
  RATING_EDIT_HOURS,
  RATING_WINDOW_DAYS,
  type Rating,
  type SaleRatings,
  type SaleRole,
} from "@cardealer/contracts";
import type { Rating as RatingRow, User } from "../../generated/prisma/client.ts";
import { publicUser } from "../auctions/auction-view.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Until when a Sale Completed at `resolvedAt` can be rated. */
export const ratingClosesAt = (resolvedAt: Date) => new Date(resolvedAt.getTime() + RATING_WINDOW_DAYS * DAY);

/** Until when a Rating given at `createdAt` can be edited. */
export const ratingEditableUntil = (createdAt: Date) => new Date(createdAt.getTime() + RATING_EDIT_HOURS * HOUR);

/** Include this (as `rater`) when loading a Rating for `toRatingView`. */
export const raterSelect = { select: { id: true, firstName: true, lastName: true } } as const;

export type RatingWithRater = RatingRow & { rater: Pick<User, "id" | "firstName" | "lastName"> };

export function toRatingView(row: RatingWithRater): Rating {
  return {
    id: row.id,
    score: row.score,
    comment: row.comment,
    rater: publicUser(row.rater),
    raterRole: row.raterRole,
    createdAt: row.createdAt.toISOString(),
    editableUntil: ratingEditableUntil(row.createdAt).toISOString(),
  };
}

/**
 * The two parties' Ratings of each other on a Sale, as the party on `role`'s side sees them, and
 * whether they can rate (or still edit their Rating) at `now`.
 */
export function toSaleRatingsView(
  sale: { status: string; resolvedAt: Date | null; ratings: RatingWithRater[] },
  role: SaleRole,
  now: Date,
): SaleRatings {
  const mine = sale.ratings.find((rating) => rating.raterRole === role) ?? null;
  const theirs = sale.ratings.find((rating) => rating.raterRole !== role) ?? null;
  const closesAt = sale.status === "COMPLETED" && sale.resolvedAt ? ratingClosesAt(sale.resolvedAt) : null;
  const until = mine ? ratingEditableUntil(mine.createdAt) : closesAt;
  return {
    mine: mine && toRatingView(mine),
    theirs: theirs && toRatingView(theirs),
    closesAt: closesAt?.toISOString() ?? null,
    canRate: closesAt !== null && until !== null && now <= until,
  };
}
