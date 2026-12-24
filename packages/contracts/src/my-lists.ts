import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionCloseReasonSchema, AuctionOutcomeSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { AuctionSummarySchema, MAX_PAGE_SIZE } from "./browse.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

/** `GET /me/auctions` and `GET /me/bids` query: a 1-based page. */
export const MyListQuerySchema = z.object({
  page: z.number().int().min(1).default(1).meta({ description: "1-based page number" }),
  pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});
export type MyListQuery = z.input<typeof MyListQuerySchema>;

const pageFields = {
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
  serverTime: z.iso.datetime().meta({ description: "The server's clock when this was read, to correct countdowns" }),
};

/** One of the Seller's own Auctions: the card, plus how it ended once Closed. */
export const MyAuctionSchema = AuctionSummarySchema.extend({
  outcome: AuctionOutcomeSchema.nullable().meta({ description: "Set once the Auction is finalised as Closed" }),
  closeReason: AuctionCloseReasonSchema.nullable(),
  watcherCount: z.number().int().min(0).meta({ description: "How many users have this Auction on their Watchlist" }),
}).meta({ id: "MyAuction" });
export type MyAuction = z.infer<typeof MyAuctionSchema>;

export const MyAuctionsPageSchema = z
  .object({ items: z.array(MyAuctionSchema).meta({ description: "Newest first" }), ...pageFields })
  .meta({ id: "MyAuctionsPage" });
export type MyAuctionsPage = z.infer<typeof MyAuctionsPageSchema>;

/**
 * Where the user stands on an Auction they bid on. While it is open: WINNING (they hold the Current Bid)
 * or OUTBID. Once Closed (or past its end time): WON (they are the Winner) or LOST. REMOVED: CarDealer
 * removed the Auction (no Winner).
 */
export const BidStandingSchema = z.enum(["WINNING", "OUTBID", "WON", "LOST", "REMOVED"]).meta({ id: "BidStanding" });
export type BidStanding = z.infer<typeof BidStandingSchema>;

/** An Auction the user bid on, once per Auction however many Bids they placed. */
export const MyBidSchema = z
  .object({
    auction: AuctionSummarySchema,
    myHighestBid: PesewasSchema.meta({ description: "The user's highest Bid on this Auction" }),
    myBidCount: z.number().int().min(1),
    lastBidAt: z.iso.datetime().meta({ description: "When the user last bid on this Auction" }),
    standing: BidStandingSchema,
  })
  .meta({ id: "MyBid" });
export type MyBid = z.infer<typeof MyBidSchema>;

export const MyBidsPageSchema = z
  .object({ items: z.array(MyBidSchema).meta({ description: "Most recently bid on first" }), ...pageFields })
  .meta({ id: "MyBidsPage" });
export type MyBidsPage = z.infer<typeof MyBidsPageSchema>;

export function registerMyListPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/me/auctions",
    operationId: "myAuctions",
    tags: ["Auctions"],
    summary: "My Auctions: the Auctions I am selling or sold",
    description: "Every status, newest first. Closed ones say how they ended (`outcome`, `closeReason`).",
    security: bearerSecurity,
    request: { query: MyListQuerySchema },
    responses: {
      200: jsonContent(MyAuctionsPageSchema, "A page of the caller's Auctions"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...protectedResponses,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/bids",
    operationId: "myBids",
    tags: ["Bids"],
    summary: "My Bids: the Auctions I bid on, and whether I am winning",
    description:
      "One item per Auction the caller bid on, most recently bid on first, with their highest Bid and their " +
      "standing: WINNING or OUTBID while it is open, WON or LOST once it has closed.",
    security: bearerSecurity,
    request: { query: MyListQuerySchema },
    responses: {
      200: jsonContent(MyBidsPageSchema, "A page of the Auctions the caller bid on"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...protectedResponses,
    },
  });
}
