import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionErrorCode, AuctionIdParamsSchema, AuctionSchema, PublicUserSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

export const PlaceBidRequestSchema = z
  .object({
    amount: PesewasSchema.meta({
      description:
        "The Bid in pesewas. The first Bid must be at least the Starting Bid; every later Bid at least the " +
        "Current Bid plus the Minimum Increment (the Auction's `minimumBid`).",
      example: 5_000_000,
    }),
  })
  .meta({ id: "PlaceBidRequest" });
export type PlaceBidRequest = z.input<typeof PlaceBidRequestSchema>;

/** One accepted Bid. The Bidder appears only as a display name. */
export const BidSchema = z
  .object({
    id: z.uuid(),
    amount: PesewasSchema,
    bidder: PublicUserSchema,
    buyNow: z.boolean().meta({ description: "True for the Bid recorded when the Bidder used Buy Now" }),
    placedAt: z.iso.datetime(),
  })
  .meta({ id: "Bid" });
export type Bid = z.infer<typeof BidSchema>;

export const PlaceBidResponseSchema = z
  .object({
    bid: BidSchema,
    auction: AuctionSchema.meta({ description: "The Auction after the Bid, with any Extension applied to `endsAt`" }),
    extended: z.boolean().meta({ description: "Whether this Bid, in the final minutes, pushed the end time back" }),
  })
  .meta({ id: "PlaceBidResponse" });
export type PlaceBidResponse = z.infer<typeof PlaceBidResponseSchema>;

export const BID_HISTORY_DEFAULT_LIMIT = 50;
export const BID_HISTORY_MAX_LIMIT = 100;

export const BidHistoryQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(BID_HISTORY_MAX_LIMIT)
    .default(BID_HISTORY_DEFAULT_LIMIT)
    .meta({ description: "How many of the newest Bids to return" }),
});

export const BidHistorySchema = z
  .object({
    items: z.array(BidSchema).meta({ description: "Newest first" }),
  })
  .meta({ id: "BidHistory" });
export type BidHistory = z.infer<typeof BidHistorySchema>;

/** Why a Bid or Buy Now was refused. Each Bid rule has its own code. */
export const BidErrorCode = {
  /** 422: the first Bid is below the Starting Bid. `details.minimumBid` says the lowest acceptable amount. */
  BelowStartingBid: "BID_BELOW_STARTING_BID",
  /** 422: below the Current Bid plus the Minimum Increment. `details.minimumBid` says the lowest acceptable amount. */
  BelowMinimumIncrement: "BID_BELOW_MINIMUM_INCREMENT",
  /** 403: a Seller can't bid on, or use Buy Now on, their own Auction. */
  SellerCannotBid: "SELLER_CANNOT_BID",
  /** 409: the Bidder already holds the Current Bid. */
  AlreadyHighestBidder: "ALREADY_HIGHEST_BIDDER",
  /** 409: the Auction is Scheduled: bidding opens at its start time. */
  NotStarted: "AUCTION_NOT_STARTED",
  /** 409: the Auction is Closed or past its end time (shared with the Auction codes). */
  Closed: AuctionErrorCode.Closed,
  /** 409: the Auction has no Buy Now Price, or its Current Bid has reached it. */
  BuyNowUnavailable: "BUY_NOW_UNAVAILABLE",
  /** 409: lost a race several times in a row under heavy contention; read the Auction and try again. */
  NotAccepted: "BID_NOT_ACCEPTED",
} as const;
export type BidErrorCode = (typeof BidErrorCode)[keyof typeof BidErrorCode];

const biddingResponses = {
  ...protectedResponses,
  403: jsonContent(ErrorResponseSchema, `${CommonErrorCode.EmailNotVerified} or ${BidErrorCode.SellerCannotBid}`),
  404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
  429: jsonContent(ErrorResponseSchema, `${CommonErrorCode.RateLimited}: too many Bids; see Retry-After`),
};

export function registerBidPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/bids",
    operationId: "placeBid",
    tags: ["Bids"],
    summary: "Place a Bid",
    description:
      "Only Verified Users, never the Seller, and not while already holding the Current Bid. The Auction must be " +
      "Active and before its end time (whether or not it has been closed yet). A Bid in the final minutes pushes " +
      "the end time back (Extension). Bids are binding.",
    security: bearerSecurity,
    request: {
      params: AuctionIdParamsSchema,
      body: { content: { "application/json": { schema: PlaceBidRequestSchema } } },
    },
    responses: {
      201: jsonContent(PlaceBidResponseSchema, "Bid accepted"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...biddingResponses,
      409: jsonContent(
        ErrorResponseSchema,
        `${BidErrorCode.AlreadyHighestBidder}, ${BidErrorCode.NotStarted}, ${BidErrorCode.Closed} or ${BidErrorCode.NotAccepted}`,
      ),
      422: jsonContent(ErrorResponseSchema, `${BidErrorCode.BelowStartingBid} or ${BidErrorCode.BelowMinimumIncrement}`),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/auctions/{id}/bids",
    operationId: "listBids",
    tags: ["Bids"],
    summary: "Bid history",
    description: "Public. Amount, Bidder display name and time, newest first.",
    request: { params: AuctionIdParamsSchema, query: BidHistoryQuerySchema },
    responses: {
      200: jsonContent(BidHistorySchema, "The newest Bids"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/buy-now",
    operationId: "buyNow",
    tags: ["Bids"],
    summary: "Buy Now",
    description:
      "Buys the Vehicle at exactly the Buy Now Price: closes the Auction at once and makes the caller its Winner. " +
      "Only while the Auction is Active and its Current Bid is below the Buy Now Price. Recorded as a Bid.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(PlaceBidResponseSchema, "Bought: the Auction is Closed with the caller as Winner"),
      ...biddingResponses,
      409: jsonContent(
        ErrorResponseSchema,
        `${BidErrorCode.BuyNowUnavailable}, ${BidErrorCode.NotStarted}, ${BidErrorCode.Closed} or ${BidErrorCode.NotAccepted}`,
      ),
    },
  });
}
