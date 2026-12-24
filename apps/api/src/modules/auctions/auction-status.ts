import type { AuctionStatus } from "@cardealer/contracts";
import type { Prisma } from "../../generated/prisma/client.ts";

interface AuctionTiming {
  status: AuctionStatus;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The status an Auction has at `now`. The stored status lags behind the clock until the lifecycle
 * jobs run (and between a job's due time and its run), so every read derives it:
 * REMOVED once stored as REMOVED (final, whatever the clock says); CLOSED once stored as CLOSED or once
 * `endsAt` has passed; else ACTIVE from `startsAt`; else SCHEDULED.
 */
export function auctionStatusAt(auction: AuctionTiming, now: Date): AuctionStatus {
  if (auction.status === "REMOVED") return "REMOVED";
  if (auction.status === "CLOSED" || now >= auction.endsAt) return "CLOSED";
  if (now >= auction.startsAt) return "ACTIVE";
  return "SCHEDULED";
}

/** Milliseconds until the end time at `now`; 0 once Closed or Removed. */
export function timeLeftAt(auction: AuctionTiming, now: Date): number {
  const status = auctionStatusAt(auction, now);
  if (status === "CLOSED" || status === "REMOVED") return 0;
  return auction.endsAt.getTime() - now.getTime();
}

/** Stored statuses of an Auction that is still open (Scheduled or Active, unless its times have passed). */
export const OPEN_STATUSES = ["SCHEDULED", "ACTIVE"] as const;

/**
 * A Prisma filter matching the Auctions whose `auctionStatusAt(now)` is `status`: the same rule as a
 * query, for lists and searches. Also the guard for a conditional update that must only touch an
 * Active Auction (e.g. placing a Bid: `where: { id, ...statusAt("ACTIVE", now) }`).
 */
export function statusAt(status: AuctionStatus, now: Date): Prisma.AuctionWhereInput {
  switch (status) {
    case "SCHEDULED":
      return { status: { in: [...OPEN_STATUSES] }, startsAt: { gt: now }, endsAt: { gt: now } };
    case "ACTIVE":
      return { status: { in: [...OPEN_STATUSES] }, startsAt: { lte: now }, endsAt: { gt: now } };
    case "CLOSED":
      return { OR: [{ status: "CLOSED" }, { status: { in: [...OPEN_STATUSES] }, endsAt: { lte: now } }] };
    case "REMOVED":
      return { status: "REMOVED" };
  }
}
