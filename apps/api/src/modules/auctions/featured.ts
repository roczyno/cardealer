import type { AuctionStatus } from "@cardealer/contracts";
import type { Prisma } from "../../generated/prisma/client.ts";
import { onPlanAt, planAt, type SubscriptionPeriod } from "../plans/plans.ts";
import { auctionStatusAt, statusAt } from "./auction-status.ts";

/**
 * Featured: an Auction that is Active while its Seller is on Premium. Nothing is stored: it is read
 * from the clock and the Seller's Subscription, so it starts with the Auction and ends when the
 * Auction closes or the Seller's Premium lapses, with no job to run.
 */
const FEATURED_PLAN = "PREMIUM";

interface FeaturedCandidate {
  status: AuctionStatus;
  startsAt: Date;
  endsAt: Date;
  seller: { subscription: SubscriptionPeriod | null };
}

/** Whether the Auction is Featured at `now` (load it with the Seller's Subscription). */
export function featuredAt(auction: FeaturedCandidate, now: Date): boolean {
  return auctionStatusAt(auction, now) === "ACTIVE" && planAt(auction.seller.subscription, now) === FEATURED_PLAN;
}

/** `featuredAt` as a Prisma filter: the Auctions that are Featured at `now`. */
export function featuredWhere(now: Date): Prisma.AuctionWhereInput {
  return { ...statusAt("ACTIVE", now), seller: { subscription: { is: onPlanAt(FEATURED_PLAN, now) } } };
}
