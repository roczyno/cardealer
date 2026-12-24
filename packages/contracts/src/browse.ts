import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  AuctionIdParamsSchema,
  AuctionSchema,
  AuctionErrorCode,
  ListedAuctionStatusSchema,
  BodyTypeSchema,
  FuelTypeSchema,
  TransmissionSchema,
  VehicleSchema,
} from "./auctions.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { GhanaRegionSchema } from "./locations.ts";
import { PhotoSchema } from "./photos.ts";

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();
const optionalWhole = () => z.number().int().min(0).optional();

/**
 * What a buyer is looking for. THE filter object: browse (`GET /auctions`), natural-language search
 * (which must produce exactly this shape) and the home page all use this one schema. Every field is
 * optional and narrows the results; list fields match any of their values. Prices are in pesewas and
 * compare against the Current Bid, or the Starting Bid before the first Bid. No status means every status.
 */
export const AuctionFiltersSchema = z
  .object({
    q: optionalText(200).meta({
      description: "Words to search for in the make, model, title and description (Postgres full-text search)",
      example: "corolla one owner",
    }),
    make: optionalText(60).meta({ description: "Exact make, ignoring case", example: "Toyota" }),
    model: optionalText(60).meta({ description: "Exact model, ignoring case", example: "Corolla" }),
    yearMin: z.number().int().optional().meta({ description: "Model year from (inclusive)", example: 2015 }),
    yearMax: z.number().int().optional().meta({ description: "Model year up to (inclusive)", example: 2020 }),
    priceMin: optionalWhole().meta({ description: "Price from, in pesewas (inclusive)", example: 3_000_000 }),
    priceMax: optionalWhole().meta({ description: "Price up to, in pesewas (inclusive)", example: 8_000_000 }),
    mileageMin: optionalWhole().meta({ description: "Mileage from, in km (inclusive)" }),
    mileageMax: optionalWhole().meta({ description: "Mileage up to, in km (inclusive)", example: 100_000 }),
    transmission: z.array(TransmissionSchema).min(1).optional(),
    fuelType: z.array(FuelTypeSchema).min(1).optional(),
    bodyType: z.array(BodyTypeSchema).min(1).optional(),
    region: z.array(GhanaRegionSchema).min(1).optional(),
    status: z
      .array(ListedAuctionStatusSchema)
      .min(1)
      .optional()
      .meta({ description: "Status at the time of the request. Omit for every status." }),
    endsFrom: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: "End time from (inclusive), e.g. auctions ending tomorrow", example: "2026-01-02T00:00:00.000Z" }),
    endsBy: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: "End time up to (inclusive), e.g. auctions ending this week", example: "2026-01-04T23:59:59.999Z" }),
  })
  .meta({ id: "AuctionFilters" });
export type AuctionFilters = z.infer<typeof AuctionFiltersSchema>;

/**
 * ENDING_SOONEST: Auctions still open first, by end time, then Closed ones; NEWEST: most recently
 * listed first; PRICE_ASC / PRICE_DESC: by the Current Bid, or the Starting Bid before the first Bid.
 */
export const AuctionSortSchema = z
  .enum(["ENDING_SOONEST", "NEWEST", "PRICE_ASC", "PRICE_DESC"])
  .meta({ id: "AuctionSort" });
export type AuctionSort = z.infer<typeof AuctionSortSchema>;

export const MAX_PAGE_SIZE = 48;

/** `GET /auctions` query: the filters plus sort and page. Lists repeat the parameter or separate values with commas. */
export const BrowseAuctionsQuerySchema = AuctionFiltersSchema.extend({
  sort: AuctionSortSchema.default("ENDING_SOONEST"),
  page: z.number().int().min(1).default(1).meta({ description: "1-based page number" }),
  pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});
export type BrowseAuctionsQuery = z.input<typeof BrowseAuctionsQuerySchema>;

/** An Auction as a result card: no description, condition or Seller. `timeLeft` is at the page's `serverTime`. */
export const AuctionSummarySchema = AuctionSchema.pick({
  id: true,
  title: true,
  status: true,
  location: true,
  startingBid: true,
  buyNowPrice: true,
  currentBid: true,
  bidCount: true,
  featured: true,
  startsAt: true,
  endsAt: true,
  timeLeft: true,
  createdAt: true,
})
  .extend({
    vehicle: VehicleSchema.pick({
      make: true,
      model: true,
      year: true,
      mileageKm: true,
      transmission: true,
      fuelType: true,
      bodyType: true,
    }),
    coverPhoto: PhotoSchema.nullable().meta({ description: "The Auction's first photo, its Cover Photo" }),
  })
  .meta({ id: "AuctionSummary" });
export type AuctionSummary = z.infer<typeof AuctionSummarySchema>;

export const AuctionPageSchema = z
  .object({
    items: z.array(AuctionSummarySchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0).meta({ description: "Matching Auctions across every page" }),
    totalPages: z.number().int().min(0),
    serverTime: z.iso.datetime().meta({ description: "The server's clock when this was read, to correct countdowns" }),
  })
  .meta({ id: "AuctionPage" });
export type AuctionPage = z.infer<typeof AuctionPageSchema>;

export const SimilarAuctionsSchema = z
  .object({
    items: z.array(AuctionSummarySchema),
    serverTime: z.iso.datetime(),
  })
  .meta({ id: "SimilarAuctions" });
export type SimilarAuctions = z.infer<typeof SimilarAuctionsSchema>;

/** The most Featured Auctions the home-page carousel gets at once. */
export const FEATURED_CAROUSEL_SIZE = 12;

export const FeaturedAuctionsSchema = z
  .object({
    items: z.array(AuctionSummarySchema),
    serverTime: z.iso.datetime(),
  })
  .meta({ id: "FeaturedAuctions" });
export type FeaturedAuctions = z.infer<typeof FeaturedAuctionsSchema>;

export function registerBrowsePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/auctions",
    operationId: "browseAuctions",
    tags: ["Auctions"],
    summary: "Browse and search Auctions",
    description:
      "Public. Filters (`AuctionFilters`), full-text search over make, model, title and description, " +
      "sorting and pagination. List filters accept repeated parameters (`bodyType=SUV&bodyType=PICKUP`) " +
      "or commas (`bodyType=SUV,PICKUP`); empty parameters are ignored.",
    request: { query: BrowseAuctionsQuerySchema },
    responses: {
      200: jsonContent(AuctionPageSchema, "A page of matching Auctions"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/auctions/featured",
    operationId: "featuredAuctions",
    tags: ["Auctions"],
    summary: "Featured Auctions for the home-page carousel",
    description:
      `Public. Up to ${FEATURED_CAROUSEL_SIZE} Featured Auctions (Active, by a Seller on Premium now), ending soonest ` +
      "first. Featured is read from the Seller's current Plan, so an Auction leaves this list as soon as it closes " +
      "or its Seller's Premium lapses.",
    responses: {
      200: jsonContent(FeaturedAuctionsSchema, "Featured Auctions"),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/auctions/{id}/similar",
    operationId: "similarAuctions",
    tags: ["Auctions"],
    summary: "Similar Auctions",
    description:
      "Public. Up to 6 Scheduled or Active Auctions of the same make and model, year within 2, and price " +
      "within 30% of this one's (Current Bid, or Starting Bid), closest price first.",
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(SimilarAuctionsSchema, "Similar Auctions"),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });
}
