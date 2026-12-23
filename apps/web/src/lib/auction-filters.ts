import {
  AuctionStatusSchema,
  BodyTypeSchema,
  FuelTypeSchema,
  GHANA_REGIONS,
  GhanaRegionSchema,
  TransmissionSchema,
  type AuctionFilters,
  type AuctionSort,
} from "@cardealer/contracts";
import { formatMileage, formatPesewas } from "./format";

const titleCase = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");

/** List filters (match any of their values): the choices and how each reads. */
export const OPTION_FILTERS = {
  transmission: { name: "Transmission", options: TransmissionSchema.options, label: (v: string) => (v === "CVT" ? "CVT" : titleCase(v)) },
  fuelType: { name: "Fuel", options: FuelTypeSchema.options, label: (v: string) => (v === "LPG" ? "LPG" : titleCase(v)) },
  bodyType: { name: "Body type", options: BodyTypeSchema.options, label: (v: string) => (v === "SUV" ? "SUV" : titleCase(v)) },
  region: {
    name: "Region",
    options: GhanaRegionSchema.options,
    label: (v: string) => GHANA_REGIONS[v as keyof typeof GHANA_REGIONS].name,
  },
  status: {
    name: "Status",
    options: AuctionStatusSchema.options,
    label: (v: string) => ({ SCHEDULED: "Starting soon", ACTIVE: "Open for bids", CLOSED: "Ended" })[v] ?? v,
  },
} as const;
export type OptionFilter = keyof typeof OPTION_FILTERS;

/** Range filters: their min/max fields and how a value reads (prices are pesewas, edited as cedis). */
export const RANGE_FILTERS = {
  year: { name: "Year", min: "yearMin", max: "yearMax", format: String, unit: null },
  price: { name: "Price", min: "priceMin", max: "priceMax", format: formatPesewas, unit: "GHS" },
  mileage: { name: "Mileage", min: "mileageMin", max: "mileageMax", format: formatMileage, unit: "km" },
} as const;
export type RangeFilter = keyof typeof RANGE_FILTERS;

export const TEXT_FILTERS = { q: "Words", make: "Make", model: "Model" } as const;
export type TextFilter = keyof typeof TEXT_FILTERS;

/** One chip per filter the object sets: ranges and end times are one chip each. */
export type FilterChipId = TextFilter | RangeFilter | OptionFilter | "ending";
export interface FilterChip {
  id: FilterChipId;
  /** What the chip says, e.g. "Under GH₵80,000" or "Automatic or Manual". */
  label: string;
}

const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });

function rangeLabel(id: RangeFilter, filters: AuctionFilters): string | null {
  const { min, max, format } = RANGE_FILTERS[id];
  const from = filters[min];
  const to = filters[max];
  if (from === undefined && to === undefined) return null;
  if (id === "year") {
    if (from !== undefined && to !== undefined) return from === to ? `Year ${from}` : `Year ${from}–${to}`;
    return from !== undefined ? `${from} or newer` : `${to} or older`;
  }
  const noun = id === "price" ? "Price" : "Mileage";
  if (from !== undefined && to !== undefined) return `${noun} ${format(from)}–${format(to)}`;
  return from !== undefined ? `${noun} from ${format(from)}` : `${noun} up to ${format(to as number)}`;
}

function endingLabel(filters: AuctionFilters): string | null {
  const { endsFrom, endsBy } = filters;
  if (!endsFrom && !endsBy) return null;
  const at = (iso: string) => dateLabel.format(new Date(iso));
  if (endsFrom && endsBy) return at(endsFrom) === at(endsBy) ? `Ending ${at(endsBy)}` : `Ending ${at(endsFrom)} – ${at(endsBy)}`;
  return endsBy ? `Ending by ${at(endsBy)}` : `Ending from ${at(endsFrom as string)}`;
}

/** The chips for a filter object, in a stable reading order. */
export function filterChips(filters: AuctionFilters): FilterChip[] {
  const chips: FilterChip[] = [];
  for (const id of ["make", "model"] as const) {
    const value = filters[id];
    if (value) chips.push({ id, label: `${TEXT_FILTERS[id]}: ${value}` });
  }
  for (const id of ["bodyType", "transmission", "fuelType"] as const) {
    const values = filters[id];
    if (values?.length) chips.push({ id, label: values.map(OPTION_FILTERS[id].label).join(" or ") });
  }
  for (const id of ["price", "year", "mileage"] as const) {
    const label = rangeLabel(id, filters);
    if (label) chips.push({ id, label });
  }
  if (filters.region?.length) chips.push({ id: "region", label: filters.region.map(OPTION_FILTERS.region.label).join(" or ") });
  const ending = endingLabel(filters);
  if (ending) chips.push({ id: "ending", label: ending });
  if (filters.status?.length) chips.push({ id: "status", label: filters.status.map(OPTION_FILTERS.status.label).join(" or ") });
  if (filters.q) chips.push({ id: "q", label: `“${filters.q}”` });
  return chips;
}

/** The filter fields each chip stands for. */
function chipFields(id: FilterChipId): Array<keyof AuctionFilters> {
  if (id === "ending") return ["endsFrom", "endsBy"];
  if (id in RANGE_FILTERS) {
    const { min, max } = RANGE_FILTERS[id as RangeFilter];
    return [min, max];
  }
  return [id as TextFilter | OptionFilter];
}

/** The filters without the ones a chip stands for. */
export function removeChip(filters: AuctionFilters, id: FilterChipId): AuctionFilters {
  const fields = chipFields(id);
  return Object.fromEntries(
    Object.entries(filters).filter(([key]) => !fields.includes(key as keyof AuctionFilters)),
  ) as AuctionFilters;
}

/**
 * The browse page's query string for these filters and sort (lists comma-separated, as `GET /auctions`
 * and the browse page read them), e.g. to link "See all" to `/auctions?${browseSearchParams(...)}`.
 */
export function browseSearchParams(filters: AuctionFilters, sort?: AuctionSort | null): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    params.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  if (sort) params.set("sort", sort);
  return params;
}
