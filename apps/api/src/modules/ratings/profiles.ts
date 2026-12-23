import {
  PROFILE_ACTIVE_AUCTIONS,
  PROFILE_RECENT_RATINGS,
  UserErrorCode,
  type PublicProfile,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { statusAt } from "../auctions/auction-status.ts";
import { auctionViewInclude, publicUser, toAuctionSummary } from "../auctions/auction-view.ts";
import { raterSelect, toRatingView } from "./rating-view.ts";
import { reputationOf } from "./reputation.ts";

export const userNotFound = () => new AppError(404, UserErrorCode.NotFound, "There is no such user.");

/** Public profiles (3.5): what anyone can see about a user. Nothing private (no email, phone or surname). */
export function profileService(deps: Dependencies) {
  const { db, clock } = deps;

  async function get(userId: string): Promise<PublicProfile> {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, firstName: true, lastName: true, createdAt: true, suspendedAt: true },
    });
    // Suspended users have no public profile while suspended (6.1).
    if (!user || user.suspendedAt) throw userNotFound();
    const now = clock.now();
    const [reputation, ratings, auctions] = await Promise.all([
      reputationOf(db, userId),
      db.rating.findMany({
        where: { rateeId: userId },
        include: { rater: raterSelect, sale: { select: { auction: { select: { id: true, title: true } } } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: PROFILE_RECENT_RATINGS,
      }),
      db.auction.findMany({
        where: { sellerId: userId, ...statusAt("ACTIVE", now) },
        include: auctionViewInclude,
        orderBy: [{ endsAt: "asc" }, { id: "asc" }],
        take: PROFILE_ACTIVE_AUCTIONS,
      }),
    ]);
    return {
      user: publicUser(user),
      memberSince: user.createdAt.toISOString(),
      reputation,
      recentRatings: ratings.map(({ sale, ...rating }) => {
        const { editableUntil: _editableUntil, ...view } = toRatingView(rating);
        return { ...view, auction: sale.auction };
      }),
      activeAuctions: auctions.map((row) => toAuctionSummary(row, now, deps)),
      serverTime: now.toISOString(),
    };
  }

  return { get };
}
