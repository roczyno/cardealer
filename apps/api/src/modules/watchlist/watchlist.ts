import {
  AuctionErrorCode,
  WatchlistErrorCode,
  WatchlistQuerySchema,
  type WatchlistPage,
  type WatchlistQuery,
  type WatchStatus,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { auctionStatusAt } from "../auctions/auction-status.ts";
import { auctionViewInclude, toAuctionSummary } from "../auctions/auction-view.ts";

const notFound = () => new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");

type Db = Dependencies["db"];

/**
 * How many users watch each of `auctionIds` (missing = 0). For the Seller's views: the Auction page,
 * My Auctions and the Seller dashboard (#41).
 */
export async function watcherCounts(db: Db, auctionIds: string[]): Promise<Map<string, number>> {
  if (auctionIds.length === 0) return new Map();
  const groups = await db.watchlistEntry.groupBy({
    by: ["auctionId"],
    where: { auctionId: { in: auctionIds } },
    _count: { _all: true },
  });
  return new Map(groups.map((group) => [group.auctionId, group._count._all]));
}

/**
 * The Watchlist (spec 3.4): the Auctions a user follows, so they are told when each ends in 1 hour and
 * when it closes (`watchlist-jobs.ts`). Bidding adds the Auction automatically (`watchlist-subscriber.ts`).
 */
export function watchlistService(deps: Dependencies) {
  const { db, clock } = deps;

  const findAuction = async (auctionId: string) => {
    const auction = await db.auction.findUnique({
      where: { id: auctionId },
      select: {
        id: true,
        sellerId: true,
        status: true,
        startsAt: true,
        endsAt: true,
      },
    });
    if (!auction) throw notFound();
    return auction;
  };

  async function statusOf(auction: { id: string; sellerId: string }, userId: string): Promise<WatchStatus> {
    const [entry, count] = await Promise.all([
      db.watchlistEntry.findUnique({
        where: { userId_auctionId: { userId, auctionId: auction.id } },
        select: { userId: true },
      }),
      auction.sellerId === userId ? db.watchlistEntry.count({ where: { auctionId: auction.id } }) : null,
    ]);
    return { watching: entry !== null, watcherCount: count };
  }

  /** Adds the Auction to `userId`'s Watchlist unless it is already there. No checks: for Bids, which made them. */
  async function add(auctionId: string, userId: string): Promise<void> {
    await db.watchlistEntry.createMany({
      data: [{ userId, auctionId, createdAt: clock.now() }],
      skipDuplicates: true,
    });
  }

  return {
    add,

    async status(auctionId: string, userId: string): Promise<WatchStatus> {
      return statusOf(await findAuction(auctionId), userId);
    },

    async watch(auctionId: string, userId: string): Promise<WatchStatus> {
      const auction = await findAuction(auctionId);
      if (auction.sellerId === userId) {
        throw new AppError(403, WatchlistErrorCode.SellerCannotWatch, "You can't watch your own Auction.");
      }
      const status = auctionStatusAt(auction, clock.now());
      if (status === "REMOVED") {
        throw new AppError(409, AuctionErrorCode.Removed, "CarDealer removed this Auction, so it can't be watched.");
      }
      if (status === "CLOSED") {
        throw new AppError(409, WatchlistErrorCode.Closed, "This Auction has closed.");
      }
      await add(auction.id, userId);
      return statusOf(auction, userId);
    },

    async unwatch(auctionId: string, userId: string): Promise<WatchStatus> {
      const auction = await findAuction(auctionId);
      await db.watchlistEntry.deleteMany({
        where: { userId, auctionId: auction.id },
      });
      return statusOf(auction, userId);
    },

    /** Open Auctions first, ending soonest first; then Closed ones (or past their end time), latest first. */
    async list(userId: string, query: WatchlistQuery | Record<string, unknown>): Promise<WatchlistPage> {
      const { page, pageSize } = WatchlistQuerySchema.parse(query);
      const now = clock.now();
      const [total, entries] = await Promise.all([
        db.watchlistEntry.count({ where: { userId } }),
        db.$queryRaw<Array<{ auctionId: string; watchedAt: Date }>>`
          SELECT w.auction_id AS "auctionId", w.created_at AS "watchedAt"
          FROM watchlist_entries w JOIN auctions a ON a.id = w.auction_id
          WHERE w.user_id = ${userId}::uuid
          ORDER BY (a.status IN ('CLOSED', 'REMOVED') OR a.ends_at <= ${now}) ASC,
                   CASE WHEN a.status IN ('CLOSED', 'REMOVED') OR a.ends_at <= ${now} THEN NULL ELSE a.ends_at END ASC,
                   a.ends_at DESC, a.id
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      ]);
      const rows = await db.auction.findMany({
        where: { id: { in: entries.map((entry) => entry.auctionId) } },
        include: auctionViewInclude,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        items: entries.flatMap((entry) => {
          const row = byId.get(entry.auctionId);
          return row
            ? [
                {
                  auction: toAuctionSummary(row, now, deps),
                  watchedAt: entry.watchedAt.toISOString(),
                },
              ]
            : [];
        }),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        serverTime: now.toISOString(),
      };
    },
  };
}
