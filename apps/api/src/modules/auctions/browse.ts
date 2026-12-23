import type { AuctionFilters, AuctionSort, AuctionStatus, AuctionSummary, BrowseAuctionsQuery } from "@cardealer/contracts";
import { BrowseAuctionsQuerySchema, FEATURED_CAROUSEL_SIZE } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { Prisma } from "../../generated/prisma/client.ts";
import { auctionViewInclude, toAuctionSummary, type AuctionWithSeller } from "./auction-view.ts";
import { featuredWhere } from "./featured.ts";

const { sql, join, empty, raw } = Prisma;

/** Closed at `now`: the same rule as `auctionStatusAt` / `statusAt`, in SQL. */
const closedAt = (now: Date) => sql`("status" = 'CLOSED' OR ("status" <> 'REMOVED' AND "ends_at" <= ${now}))`;
const open = sql`"status" IN ('SCHEDULED', 'ACTIVE')`;

/** `statusAt(status, now)` as SQL, for queries Prisma can't express (full-text search, generated columns). */
function statusSql(status: AuctionStatus, now: Date): Prisma.Sql {
  switch (status) {
    case "SCHEDULED":
      return sql`(${open} AND "starts_at" > ${now} AND "ends_at" > ${now})`;
    case "ACTIVE":
      return sql`(${open} AND "starts_at" <= ${now} AND "ends_at" > ${now})`;
    case "CLOSED":
      return closedAt(now);
    case "REMOVED":
      return sql`"status" = 'REMOVED'`;
  }
}

/** `"column" = ANY($1::"EnumType"[])` */
const anyOf = (column: string, enumType: string, values: readonly string[]) =>
  sql`${raw(`"${column}"`)} = ANY(${values as string[]}::${raw(`"${enumType}"[]`)})`;

/** The WHERE conditions for a filter object. Prices compare against the generated `price` column. */
export function filterConditions(filters: AuctionFilters, now: Date): Prisma.Sql[] {
  // Removed Auctions are never listed, whatever the filters.
  const conditions: Prisma.Sql[] = [sql`"status" <> 'REMOVED'`];
  if (filters.q) conditions.push(sql`"search_vector" @@ websearch_to_tsquery('english', ${filters.q})`);
  if (filters.make) conditions.push(sql`lower("make") = lower(${filters.make})`);
  if (filters.model) conditions.push(sql`lower("model") = lower(${filters.model})`);
  if (filters.yearMin !== undefined) conditions.push(sql`"year" >= ${filters.yearMin}`);
  if (filters.yearMax !== undefined) conditions.push(sql`"year" <= ${filters.yearMax}`);
  if (filters.priceMin !== undefined) conditions.push(sql`"price" >= ${filters.priceMin}`);
  if (filters.priceMax !== undefined) conditions.push(sql`"price" <= ${filters.priceMax}`);
  if (filters.mileageMin !== undefined) conditions.push(sql`"mileage_km" >= ${filters.mileageMin}`);
  if (filters.mileageMax !== undefined) conditions.push(sql`"mileage_km" <= ${filters.mileageMax}`);
  if (filters.transmission) conditions.push(anyOf("transmission", "Transmission", filters.transmission));
  if (filters.fuelType) conditions.push(anyOf("fuel_type", "FuelType", filters.fuelType));
  if (filters.bodyType) conditions.push(anyOf("body_type", "BodyType", filters.bodyType));
  if (filters.region) conditions.push(anyOf("region", "GhanaRegion", filters.region));
  if (filters.endsFrom) conditions.push(sql`"ends_at" >= ${new Date(filters.endsFrom)}`);
  if (filters.endsBy) conditions.push(sql`"ends_at" <= ${new Date(filters.endsBy)}`);
  if (filters.status) {
    conditions.push(sql`(${join(filters.status.map((status) => statusSql(status, now)), " OR ")})`);
  }
  return conditions;
}

const where = (conditions: Prisma.Sql[]) => (conditions.length ? sql`WHERE ${join(conditions, " AND ")}` : empty);

function orderBy(sort: AuctionSort, now: Date): Prisma.Sql {
  switch (sort) {
    case "ENDING_SOONEST":
      // Still open first, soonest end first; then Closed, most recently closed first.
      return sql`CASE WHEN ${closedAt(now)} THEN NULL ELSE "ends_at" END ASC NULLS LAST,
        COALESCE("closed_at", "ends_at") DESC, "id"`;
    case "NEWEST":
      return sql`"created_at" DESC, "id" DESC`;
    case "PRICE_ASC":
      return sql`"price" ASC, "id"`;
    case "PRICE_DESC":
      return sql`"price" DESC, "id"`;
  }
}

/** Similar Auctions: same make and model, year within this, price within this fraction of the Auction's. */
const SIMILAR = { years: 2, priceBand: 0.3, limit: 6 };

export function browseService(deps: Dependencies) {
  const { db, clock } = deps;

  /** Loads the rows for `ids` and returns their summaries in the same order. */
  async function summaries(ids: string[], now: Date): Promise<AuctionSummary[]> {
    if (ids.length === 0) return [];
    const rows = await db.auction.findMany({ where: { id: { in: ids } }, include: auctionViewInclude });
    const byId = new Map<string, AuctionWithSeller>(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toAuctionSummary(row, now, deps)] : [];
    });
  }

  return {
    /** A page of Auctions matching the query (validated here: VALIDATION_FAILED on bad input). */
    async browse(query: BrowseAuctionsQuery | Record<string, unknown>) {
      const { sort, page, pageSize, ...filters } = BrowseAuctionsQuerySchema.parse(query);
      const now = clock.now();
      const conditions = where(filterConditions(filters, now));
      const [counted] = await db.$queryRaw<Array<{ total: number }>>`
        SELECT count(*)::int AS total FROM "auctions" ${conditions}`;
      const total = counted?.total ?? 0;
      const ids = await db.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "auctions" ${conditions}
        ORDER BY ${orderBy(sort, now)}
        LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
      return {
        items: await summaries(ids.map(({ id }) => id), now),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
        serverTime: now.toISOString(),
      };
    },

    /** The home-page carousel: Featured Auctions at this moment, ending soonest first. */
    async featured() {
      const now = clock.now();
      const rows = await db.auction.findMany({
        where: featuredWhere(now),
        orderBy: [{ endsAt: "asc" }, { id: "asc" }],
        take: FEATURED_CAROUSEL_SIZE,
        include: auctionViewInclude,
      });
      return { items: rows.map((row) => toAuctionSummary(row, now, deps)), serverTime: now.toISOString() };
    },

    /** Scheduled or Active Auctions like this one, closest price first; null when there is no such Auction. */
    async similar(id: string) {
      const now = clock.now();
      const auction = await db.auction.findUnique({ where: { id } });
      if (!auction) return null;
      const price = auction.currentBid ?? auction.startingBid;
      const conditions = [
        sql`"id" <> ${id}::uuid`,
        sql`lower("make") = lower(${auction.make})`,
        sql`lower("model") = lower(${auction.model})`,
        sql`"year" BETWEEN ${auction.year - SIMILAR.years} AND ${auction.year + SIMILAR.years}`,
        sql`"price" BETWEEN ${Math.floor(price * (1 - SIMILAR.priceBand))} AND ${Math.ceil(price * (1 + SIMILAR.priceBand))}`,
        sql`${open} AND "ends_at" > ${now}`,
      ];
      const ids = await db.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "auctions" ${where(conditions)}
        ORDER BY abs("price" - ${price}), "ends_at", "id"
        LIMIT ${SIMILAR.limit}`;
      return { items: await summaries(ids.map(({ id }) => id), now), serverTime: now.toISOString() };
    },
  };
}
