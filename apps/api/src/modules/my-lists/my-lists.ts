import { MyListQuerySchema, type AuctionStatus, type BidStanding, type MyAuctionsPage, type MyBidsPage, type MyListQuery } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { auctionStatusAt } from "../auctions/auction-status.ts";
import { auctionViewInclude, toAuctionSummary, toAuctionView } from "../auctions/auction-view.ts";
import { reputationOf } from "../ratings/reputation.ts";
import { watcherCounts } from "../watchlist/watchlist.ts";

const paging = (page: number, pageSize: number, total: number) => ({ page, pageSize, total, totalPages: Math.ceil(total / pageSize) });

/**
 * WINNING or OUTBID while the Auction is open; WON or LOST once Closed. The Winner is the high
 * Bidder at close (or the Buy Now buyer, who also becomes the high Bidder), so the high Bidder
 * decides it even before the close job has finalised the Auction. REMOVED once CarDealer removed it.
 */
function standingOf(auction: { highBidderId: string | null; status: AuctionStatus }, userId: string): BidStanding {
  if (auction.status === "REMOVED") return "REMOVED";
  const top = auction.highBidderId === userId;
  if (auction.status === "CLOSED") return top ? "WON" : "LOST";
  return top ? "WINNING" : "OUTBID";
}

/** The signed-in user's own lists: "My Auctions" (as Seller) and "My Bids" (as Bidder). */
export function myListsService(deps: Dependencies) {
  const { db, clock } = deps;

  return {
    async auctions(userId: string, query: MyListQuery | Record<string, unknown>): Promise<MyAuctionsPage> {
      const { page, pageSize } = MyListQuerySchema.parse(query);
      const now = clock.now();
      const where = { sellerId: userId };
      const [total, rows, reputation] = await Promise.all([
        db.auction.count({ where }),
        db.auction.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: auctionViewInclude,
        }),
        // Every row has the same Seller: the caller.
        reputationOf(db, userId),
      ]);
      const watchers = await watcherCounts(db, rows.map((row) => row.id));
      return {
        items: rows.map((row) => {
          const { outcome, closeReason } = toAuctionView(row, now, deps, reputation);
          const watcherCount = watchers.get(row.id) ?? 0;
          return { ...toAuctionSummary(row, now, deps), outcome, closeReason, watcherCount };
        }),
        ...paging(page, pageSize, total),
        serverTime: now.toISOString(),
      };
    },

    async bids(userId: string, query: MyListQuery | Record<string, unknown>): Promise<MyBidsPage> {
      const { page, pageSize } = MyListQuerySchema.parse(query);
      const now = clock.now();
      const [counted] = await db.$queryRaw<Array<{ total: number }>>`
        SELECT count(DISTINCT "auction_id")::int AS total FROM "bids"
        WHERE "bidder_id" = ${userId}::uuid AND "voided_at" IS NULL`;
      const groups = await db.$queryRaw<Array<{ auctionId: string; highest: number; count: number; lastBidAt: Date }>>`
        SELECT "auction_id" AS "auctionId", max("amount")::int AS "highest", count(*)::int AS "count",
               max("placed_at") AS "lastBidAt"
        FROM "bids" WHERE "bidder_id" = ${userId}::uuid AND "voided_at" IS NULL
        GROUP BY "auction_id"
        ORDER BY "lastBidAt" DESC, "auction_id"
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
      const rows = await db.auction.findMany({
        where: { id: { in: groups.map((group) => group.auctionId) } },
        include: auctionViewInclude,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        items: groups.flatMap((group) => {
          const row = byId.get(group.auctionId);
          if (!row) return [];
          return [
            {
              auction: toAuctionSummary(row, now, deps),
              myHighestBid: group.highest,
              myBidCount: group.count,
              lastBidAt: group.lastBidAt.toISOString(),
              standing: standingOf({ highBidderId: row.highBidderId, status: auctionStatusAt(row, now) }, userId),
            },
          ];
        }),
        ...paging(page, pageSize, counted?.total ?? 0),
        serverTime: now.toISOString(),
      };
    },
  };
}
