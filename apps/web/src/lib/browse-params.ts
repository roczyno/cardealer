import { AuctionFiltersSchema, AuctionSortSchema, type AuctionFilters, type AuctionSort } from "@cardealer/contracts";
import { browseSearchParams } from "./auction-filters";

export interface BrowseState {
  filters: AuctionFilters;
  sort: AuctionSort;
  page: number;
}

const DEFAULT_SORT: AuctionSort = "ENDING_SOONEST";

const LIST_FIELDS = new Set(["transmission", "fuelType", "bodyType", "region", "status"]);
const NUMBER_FIELDS = new Set(["yearMin", "yearMax", "priceMin", "priceMax", "mileageMin", "mileageMax"]);

/**
 * The browse page's state from its URL (`/auctions?make=Toyota&bodyType=SUV,PICKUP&sort=NEWEST&page=2`),
 * read the way `GET /auctions` reads its query. Values that don't parse are ignored rather than failing
 * the page, so old or hand-edited links still work.
 */
export function readBrowseParams(params: URLSearchParams): BrowseState {
  const filters: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(AuctionFiltersSchema.shape)) {
    const raw = params.get(key)?.trim();
    if (!raw) continue;
    const value = LIST_FIELDS.has(key)
      ? raw.split(",").map((part) => part.trim()).filter(Boolean)
      : NUMBER_FIELDS.has(key)
        ? Number(raw)
        : raw;
    const parsed = field.safeParse(value);
    if (parsed.success && parsed.data !== undefined) filters[key] = parsed.data;
  }
  const sort = AuctionSortSchema.safeParse(params.get("sort"));
  const page = Number(params.get("page"));
  return {
    filters: filters as AuctionFilters,
    sort: sort.success ? sort.data : DEFAULT_SORT,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** The URL query for a browse state (the default sort and page 1 are left out). */
export function writeBrowseParams({ filters, sort, page }: BrowseState): URLSearchParams {
  const params = browseSearchParams(filters, sort === DEFAULT_SORT ? null : sort);
  if (page > 1) params.set("page", String(page));
  return params;
}
