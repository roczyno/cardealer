import { AuctionErrorCode, BidErrorCode, type Bid, type PlaceBidResponse } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Prisma } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { auctionStatusAt, statusAt } from "../auctions/auction-status.ts";
import { auctionViewInclude, buyNowAvailableAt, minimumBidFor, publicUser, toAuctionView } from "../auctions/auction-view.ts";

const MINUTE = 60 * 1000;

/** Each attempt is one conditional update; a refused one whose cause has since gone away is tried again. */
const MAX_ATTEMPTS = 3;

const bidInclude = { bidder: { select: { id: true, firstName: true, lastName: true } } } as const;
type BidRow = Prisma.BidGetPayload<{ include: typeof bidInclude }>;

export function toBidView(row: BidRow): Bid {
  return {
    id: row.id,
    amount: row.amount,
    bidder: publicUser(row.bidder),
    buyNow: row.buyNow,
    placedAt: row.placedAt.toISOString(),
  };
}

const notFound = () => new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");

/** What a refused attempt needs to explain itself. */
type AuctionState = Prisma.AuctionGetPayload<{
  select: {
    sellerId: true;
    status: true;
    startsAt: true;
    endsAt: true;
    startingBid: true;
    currentBid: true;
    highBidderId: true;
    buyNowPrice: true;
  };
}>;

/** The refusals Bids and Buy Now share: no such Auction, the Seller's own, not Active. */
function commonRefusal(row: AuctionState | null, userId: string, now: Date): AppError | null {
  if (!row) return notFound();
  if (row.sellerId === userId) {
    return new AppError(403, BidErrorCode.SellerCannotBid, "You can't bid on your own Auction.");
  }
  const status = auctionStatusAt(row, now);
  if (status === "SCHEDULED") {
    return new AppError(409, BidErrorCode.NotStarted, "This Auction hasn't started yet. Bidding opens at its start time.");
  }
  if (status === "CLOSED") return new AppError(409, BidErrorCode.Closed, "This Auction has ended.");
  return null;
}

/**
 * Bids and Buy Now (spec 2.3, ADR-0004). Each is one conditional UPDATE of the Auction row inside a
 * transaction: the WHERE carries every rule, so Postgres's row lock serialises competing requests and
 * the Bid row is inserted only when exactly one row changed. A refused update is explained afterwards
 * by reading the Auction again. Events and job rescheduling happen only after commit.
 */
export function biddingService(deps: Dependencies) {
  const { db, clock, config, logger, auctionEvents, auctionScheduler } = deps;
  const increment = config.MINIMUM_INCREMENT_PESEWAS;
  const extensionWindow = config.AUCTION_EXTENSION_WINDOW_MINUTES * MINUTE;
  const extension = config.AUCTION_EXTENSION_MINUTES * MINUTE;

  const readState = (id: string) =>
    db.auction.findUnique({
      where: { id },
      select: {
        sellerId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        startingBid: true,
        currentBid: true,
        highBidderId: true,
        buyNowPrice: true,
      },
    });

  /** Why a Bid of `amount` is refused now, or null when nothing would refuse it (it lost a race: try again). */
  function bidRefusal(row: AuctionState | null, bidderId: string, amount: number, now: Date): AppError | null {
    const common = commonRefusal(row, bidderId, now);
    if (common || !row) return common;
    if (row.highBidderId === bidderId) {
      return new AppError(409, BidErrorCode.AlreadyHighestBidder, "You already hold the highest Bid.");
    }
    const minimumBid = minimumBidFor(row, config);
    if (amount >= minimumBid) return null;
    return row.currentBid === null
      ? new AppError(422, BidErrorCode.BelowStartingBid, "Bid at least the Starting Bid.", { minimumBid })
      : new AppError(422, BidErrorCode.BelowMinimumIncrement, "Bid at least the Current Bid plus the Minimum Increment.", {
          minimumBid,
        });
  }

  function buyNowRefusal(row: AuctionState | null, buyerId: string, now: Date): AppError | null {
    const common = commonRefusal(row, buyerId, now);
    if (common || !row) return common;
    if (row.buyNowPrice === null) {
      return new AppError(409, BidErrorCode.BuyNowUnavailable, "This Auction has no Buy Now Price.");
    }
    if (row.currentBid !== null && row.currentBid >= row.buyNowPrice) {
      return new AppError(409, BidErrorCode.BuyNowUnavailable, "Bidding has reached the Buy Now Price, so Buy Now is no longer available.");
    }
    return null;
  }

  /** Post-commit side effects: their failures are logged, never returned, because the change has happened. */
  async function afterCommit(events: AuctionEvent[], endTimeChange?: { auctionId: string; endsAt: Date }) {
    if (endTimeChange) {
      try {
        await auctionScheduler.endTimeChanged(endTimeChange.auctionId, endTimeChange.endsAt);
      } catch (error) {
        logger.error({ err: error, auctionId: endTimeChange.auctionId }, "Could not reschedule the Auction's close job");
      }
    }
    for (const event of events) {
      try {
        await auctionEvents.publish(event);
      } catch (error) {
        logger.error({ err: error, auctionId: event.auctionId, event: event.type }, "Could not publish an Auction event");
      }
    }
  }

  /** The committed Auction after a Bid or Buy Now, as the response and the Bid placed event. */
  async function settle(bid: BidRow, now: Date, extended: boolean): Promise<PlaceBidResponse> {
    const row = await db.auction.findUniqueOrThrow({ where: { id: bid.auctionId }, include: auctionViewInclude });
    const response = { bid: toBidView(bid), auction: toAuctionView(row, now, config), extended };
    const events: AuctionEvent[] = [
      {
        type: "BID_PLACED",
        auctionId: row.id,
        bid: response.bid,
        currentBid: bid.amount,
        bidCount: row.bidCount,
        minimumBid: minimumBidFor(row, config),
        buyNowAvailable: buyNowAvailableAt(row, now),
        endsAt: row.endsAt,
        extended,
      },
    ];
    if (bid.buyNow && row.closeReason === "BUY_NOW" && row.closedAt) {
      events.push({
        type: "AUCTION_CLOSED",
        auctionId: row.id,
        closeReason: "BUY_NOW",
        winnerId: row.winnerId,
        currentBid: row.currentBid,
        closedAt: row.closedAt,
      });
    }
    await afterCommit(events, extended ? { auctionId: row.id, endsAt: row.endsAt } : undefined);
    return response;
  }

  /** One attempt at a Bid: the accepted Bid and whether it extended the Auction, or null if no row matched. */
  function attemptBid(auctionId: string, bidderId: string, amount: number, now: Date) {
    return db.$transaction(async (tx) => {
      const { count } = await tx.auction.updateMany({
        where: {
          id: auctionId,
          AND: [
            statusAt("ACTIVE", now),
            { sellerId: { not: bidderId } },
            {
              OR: [
                { currentBid: null, startingBid: { lte: amount } },
                {
                  currentBid: { lte: amount - increment },
                  OR: [{ highBidderId: null }, { highBidderId: { not: bidderId } }],
                },
              ],
            },
          ],
        },
        data: { currentBid: amount, bidCount: { increment: 1 }, highBidderId: bidderId, updatedAt: now },
      });
      if (count !== 1) return null;

      const bid = await tx.bid.create({ data: { auctionId, bidderId, amount, placedAt: now }, include: bidInclude });
      // This transaction holds the row lock from the update above, so the end time can't move under us.
      const { endsAt } = await tx.auction.findUniqueOrThrow({ where: { id: auctionId }, select: { endsAt: true } });
      const extended = endsAt.getTime() - now.getTime() <= extensionWindow;
      if (extended) {
        await tx.auction.update({
          where: { id: auctionId },
          data: { endsAt: new Date(endsAt.getTime() + extension), updatedAt: now },
        });
      }
      return { bid, extended };
    });
  }

  /** One attempt at Buy Now: the recorded Bid, or null if no row matched. */
  function attemptBuyNow(auctionId: string, buyerId: string, now: Date) {
    return db.$transaction(async (tx) => {
      // The Buy Now Price never changes once listed, so it is safe to read before the guarded update.
      const listed = await tx.auction.findUnique({ where: { id: auctionId }, select: { buyNowPrice: true } });
      const price = listed?.buyNowPrice;
      if (!price) return null;

      const { count } = await tx.auction.updateMany({
        where: {
          id: auctionId,
          buyNowPrice: price,
          AND: [
            statusAt("ACTIVE", now),
            { sellerId: { not: buyerId } },
            { OR: [{ currentBid: null }, { currentBid: { lt: price } }] },
          ],
        },
        data: {
          currentBid: price,
          bidCount: { increment: 1 },
          highBidderId: buyerId,
          winnerId: buyerId,
          status: "CLOSED",
          closedAt: now,
          closeReason: "BUY_NOW",
          updatedAt: now,
        },
      });
      if (count !== 1) return null;
      return tx.bid.create({ data: { auctionId, bidderId: buyerId, amount: price, buyNow: true, placedAt: now }, include: bidInclude });
    });
  }

  return {
    async place(auctionId: string, bidderId: string, amount: number): Promise<PlaceBidResponse> {
      for (let attempt = 1; ; attempt++) {
        const now = clock.now();
        const accepted = await attemptBid(auctionId, bidderId, amount, now);
        if (accepted) return settle(accepted.bid, now, accepted.extended);
        const refusal = bidRefusal(await readState(auctionId), bidderId, amount, now);
        if (refusal) throw refusal;
        if (attempt === MAX_ATTEMPTS) throw new AppError(409, BidErrorCode.NotAccepted, "Your Bid could not be placed. Please try again.");
      }
    },

    async buyNow(auctionId: string, buyerId: string): Promise<PlaceBidResponse> {
      for (let attempt = 1; ; attempt++) {
        const now = clock.now();
        const bid = await attemptBuyNow(auctionId, buyerId, now);
        if (bid) return settle(bid, now, false);
        const refusal = buyNowRefusal(await readState(auctionId), buyerId, now);
        if (refusal) throw refusal;
        if (attempt === MAX_ATTEMPTS) throw new AppError(409, BidErrorCode.NotAccepted, "Buy Now could not be completed. Please try again.");
      }
    },

    /** The newest `limit` Bids, newest first. */
    async history(auctionId: string, limit: number): Promise<Bid[]> {
      const auction = await db.auction.findUnique({ where: { id: auctionId }, select: { id: true } });
      if (!auction) throw notFound();
      const rows = await db.bid.findMany({
        where: { auctionId },
        // Accepted Bids strictly increase, so amount breaks ties between Bids placed in the same millisecond.
        orderBy: [{ placedAt: "desc" }, { amount: "desc" }],
        take: limit,
        include: bidInclude,
      });
      return rows.map(toBidView);
    },
  };
}
