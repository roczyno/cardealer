import {
  BIDDER_DASHBOARD_WON,
  SELLER_DASHBOARD_AUCTIONS,
  type BidderDashboard,
  type DailyActivity,
  type SaleAwaitingAction,
  type SellerDashboard,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { auctionViewInclude, toAuctionSummary } from "../auctions/auction-view.ts";
import { salePartiesInclude, toSaleAuction } from "../sales/sale-view.ts";
import { watcherCounts } from "../watchlist/watchlist.ts";
import { utcDay } from "./auction-views.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/*
 * Removed Auctions (6.1) are left out of everything here with `status::text <> 'REMOVED'` (text, so it
 * holds before and after REMOVED joins the enum). Voided Bids must not count either: the two queries on
 * "bids" marked "valid Bids" are where to add `AND voided_at IS NULL` once that column exists.
 */

/** Every day from `first` to `last` (both `YYYY-MM-DD`), inclusive. */
function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += DAY_MS) days.push(utcDay(new Date(t)));
  return days;
}

/** `key -> day -> n` from grouped rows. */
function byAuctionAndDay(rows: Array<{ auctionId: string; day: string; n: number }>) {
  const result = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const days = result.get(row.auctionId) ?? new Map<string, number>();
    days.set(row.day, row.n);
    result.set(row.auctionId, days);
  }
  return result;
}

const sum = (days: Map<string, number> | undefined) => [...(days?.values() ?? [])].reduce((total, n) => total + n, 0);

/** The Seller and Bidder dashboards (spec 6.2). */
export function dashboardService(deps: Dependencies) {
  const { db, clock, storage } = deps;

  /** Pending Sales `userId` has yet to confirm on their `role` side, oldest first. */
  async function salesAwaitingAction(userId: string, role: "SELLER" | "WINNER"): Promise<SaleAwaitingAction[]> {
    const sales = await db.sale.findMany({
      where:
        role === "SELLER"
          ? { sellerId: userId, status: "PENDING", sellerConfirmedAt: null }
          : { winnerId: userId, status: "PENDING", winnerConfirmedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { auction: salePartiesInclude.auction },
    });
    return sales.map((sale) => ({
      id: sale.id,
      auction: toSaleAuction(sale.auction, storage),
      amount: sale.amount,
      role,
      otherPartyConfirmed: (role === "SELLER" ? sale.winnerConfirmedAt : sale.sellerConfirmedAt) !== null,
      createdAt: sale.createdAt.toISOString(),
    }));
  }

  return {
    async seller(userId: string): Promise<SellerDashboard> {
      const now = clock.now();
      const today = utcDay(now);
      // Closed as every read derives it: stored CLOSED, or past the end time before the close job ran.
      const auctions = await db.$queryRaw<Array<{ id: string; closed: boolean; sold: boolean }>>`
        SELECT "id",
               ("status" = 'CLOSED' OR "ends_at" <= ${now}) AS "closed",
               (("status" = 'CLOSED' OR "ends_at" <= ${now}) AND "high_bidder_id" IS NOT NULL) AS "sold"
        FROM "auctions"
        WHERE "seller_id" = ${userId}::uuid AND "status"::text <> 'REMOVED'
        ORDER BY "created_at" DESC, "id" DESC`;
      const ids = auctions.map((auction) => auction.id);

      const [viewRows, bidRows, watchers, completed, awaiting] = await Promise.all([
        db.$queryRaw<Array<{ auctionId: string; day: string; n: number }>>`
          SELECT "auction_id" AS "auctionId", to_char("day", 'YYYY-MM-DD') AS "day", count(*)::int AS "n"
          FROM "auction_views" WHERE "auction_id" = ANY(${ids}::uuid[])
          GROUP BY 1, 2`,
        db.$queryRaw<Array<{ auctionId: string; day: string; n: number }>>`
          SELECT "auction_id" AS "auctionId", to_char("placed_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "day",
                 count(*)::int AS "n"
          FROM "bids" WHERE "auction_id" = ANY(${ids}::uuid[]) -- valid Bids
          GROUP BY 1, 2`,
        watcherCounts(db, ids),
        db.sale.aggregate({ where: { sellerId: userId, status: "COMPLETED" }, _sum: { amount: true }, _count: { _all: true } }),
        salesAwaitingAction(userId, "SELLER"),
      ]);
      const views = byAuctionAndDay(viewRows);
      const bids = byAuctionAndDay(bidRows);

      const detailed = await db.auction.findMany({
        where: { id: { in: ids.slice(0, SELLER_DASHBOARD_AUCTIONS) } },
        include: auctionViewInclude,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });

      const closed = auctions.filter((auction) => auction.closed);
      const sold = closed.filter((auction) => auction.sold).length;

      return {
        totals: {
          auctions: auctions.length,
          views: ids.reduce((total, id) => total + sum(views.get(id)), 0),
          bids: ids.reduce((total, id) => total + sum(bids.get(id)), 0),
          watchers: auctions.filter((auction) => !auction.closed).reduce((total, { id }) => total + (watchers.get(id) ?? 0), 0),
          closed: closed.length,
          sold,
          sellThroughRate: closed.length === 0 ? null : sold / closed.length,
          completedSales: completed._count._all,
          revenue: completed._sum.amount ?? 0,
        },
        auctions: detailed.map((row) => {
          const auctionViews = views.get(row.id);
          const auctionBids = bids.get(row.id);
          // From the day it was listed to the day it closed (or today), and any later day with activity.
          const closedOn = row.closedAt ?? (row.endsAt <= now ? row.endsAt : now);
          const activityDays = [...(auctionViews?.keys() ?? []), ...(auctionBids?.keys() ?? [])];
          const last = [utcDay(closedOn), ...activityDays].reduce((a, b) => (a > b ? a : b));
          const daily: DailyActivity[] = daysBetween(utcDay(row.createdAt), last > today ? today : last).map((day) => ({
            day,
            views: auctionViews?.get(day) ?? 0,
            bids: auctionBids?.get(day) ?? 0,
          }));
          return {
            auction: toAuctionSummary(row, now, deps),
            views: sum(auctionViews),
            bids: sum(auctionBids),
            watchers: watchers.get(row.id) ?? 0,
            daily,
          };
        }),
        salesAwaitingAction: awaiting,
        serverTime: now.toISOString(),
      };
    },

    async bidder(userId: string): Promise<BidderDashboard> {
      const now = clock.now();
      const [active, wonIds, awaiting] = await Promise.all([
        // Open Auctions the caller bid on, with their highest Bid.
        db.$queryRaw<Array<{ auctionId: string; highest: number }>>`
          SELECT b."auction_id" AS "auctionId", max(b."amount")::int AS "highest"
          FROM "bids" b JOIN "auctions" a ON a."id" = b."auction_id"
          WHERE b."bidder_id" = ${userId}::uuid -- valid Bids
            AND a."status"::text NOT IN ('CLOSED', 'REMOVED') AND a."ends_at" > ${now}
          GROUP BY b."auction_id"`,
        // Won: the high Bidder of a closed Auction (before the close job too), latest close first.
        db.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "auctions"
          WHERE "high_bidder_id" = ${userId}::uuid AND "status"::text <> 'REMOVED'
            AND ("status" = 'CLOSED' OR "ends_at" <= ${now})
          ORDER BY COALESCE("closed_at", "ends_at") DESC, "id" DESC`,
        salesAwaitingAction(userId, "WINNER"),
      ]);
      const highest = new Map(active.map((row) => [row.auctionId, row.highest]));
      const recentWon = wonIds.slice(0, BIDDER_DASHBOARD_WON).map((row) => row.id);
      const rows = await db.auction.findMany({
        where: { id: { in: [...highest.keys(), ...recentWon] } },
        include: { ...auctionViewInclude, sale: { select: { id: true, status: true } } },
      });
      const byId = new Map(rows.map((row) => [row.id, row]));

      const activeBids = active
        .flatMap(({ auctionId }) => {
          const row = byId.get(auctionId);
          return row ? [row] : [];
        })
        .sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime() || a.id.localeCompare(b.id))
        .map((row) => ({
          auction: toAuctionSummary(row, now, deps),
          myHighestBid: highest.get(row.id) ?? 0,
          standing: row.highBidderId === userId ? ("WINNING" as const) : ("OUTBID" as const),
        }));

      const won = recentWon.flatMap((id) => {
        const row = byId.get(id);
        if (!row || row.currentBid === null) return [];
        return [{ auction: toAuctionSummary(row, now, deps), amount: row.currentBid, sale: row.sale }];
      });

      return {
        totals: {
          winning: activeBids.filter((bid) => bid.standing === "WINNING").length,
          outbid: activeBids.filter((bid) => bid.standing === "OUTBID").length,
          won: wonIds.length,
          salesAwaitingAction: awaiting.length,
        },
        activeBids,
        won,
        salesAwaitingAction: awaiting,
        serverTime: now.toISOString(),
      };
    },
  };
}
