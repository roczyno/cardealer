import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionErrorCode, AuctionIdParamsSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { AuctionSummarySchema } from "./browse.ts";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { SaleAuctionSchema, SaleRoleSchema, SaleStatusSchema } from "./sales.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

/** How many Auctions the Seller dashboard details (most recently created first); totals cover every Auction. */
export const SELLER_DASHBOARD_AUCTIONS = 20;
/** How many won Auctions the Bidder dashboard lists (most recently closed first); `totals.won` counts all. */
export const BIDDER_DASHBOARD_WON = 20;

const count = () => z.number().int().min(0);

/** One UTC calendar day of an Auction's activity. */
export const DailyActivitySchema = z
  .object({
    day: z.iso.date().meta({ description: "UTC calendar day", example: "2026-01-01" }),
    views: count().meta({ description: "Distinct viewers that day" }),
    bids: count().meta({ description: "Bids placed that day" }),
  })
  .meta({ id: "DailyActivity" });
export type DailyActivity = z.infer<typeof DailyActivitySchema>;

/** A Sale waiting for the caller to confirm it (or mark it Fell Through). */
export const SaleAwaitingActionSchema = z
  .object({
    id: z.uuid().meta({ description: "Sale id" }),
    auction: SaleAuctionSchema,
    amount: PesewasSchema,
    role: SaleRoleSchema.meta({ description: "The caller's side of the Sale" }),
    otherPartyConfirmed: z.boolean().meta({ description: "The other party has already confirmed it" }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "SaleAwaitingAction" });
export type SaleAwaitingAction = z.infer<typeof SaleAwaitingActionSchema>;

/** One of the Seller's Auctions with how it is doing. */
export const SellerDashboardAuctionSchema = z
  .object({
    auction: AuctionSummarySchema,
    views: count().meta({ description: "Views, each viewer counted once per UTC day; the Seller's own are not counted" }),
    bids: count(),
    watchers: count().meta({ description: "Users with the Auction on their Watchlist now" }),
    daily: z.array(DailyActivitySchema).meta({
      description: "Every day from the day it started to today (or the day it closed); empty while Scheduled",
    }),
  })
  .meta({ id: "SellerDashboardAuction" });
export type SellerDashboardAuction = z.infer<typeof SellerDashboardAuctionSchema>;

export const SellerDashboardSchema = z
  .object({
    totals: z.object({
      auctions: count().meta({ description: "Every Auction the caller listed (Removed ones excluded, as everywhere here)" }),
      views: count(),
      bids: count(),
      watchers: count().meta({ description: "Watchers of the caller's open (Scheduled or Active) Auctions" }),
      closed: count().meta({ description: "Auctions that have closed (past their end time, Buy Now or closed by the Seller)" }),
      sold: count().meta({ description: "Closed Auctions with a Winner" }),
      sellThroughRate: z
        .number()
        .min(0)
        .max(1)
        .nullable()
        .meta({ description: "sold / closed, from 0 to 1; null until an Auction has closed", example: 0.5 }),
      completedSales: count(),
      revenue: count().meta({ description: "Sum of the caller's Completed Sales, in pesewas" }),
    }),
    auctions: z.array(SellerDashboardAuctionSchema).meta({
      description: `The ${SELLER_DASHBOARD_AUCTIONS} most recently created Auctions, newest first`,
    }),
    salesAwaitingAction: z.array(SaleAwaitingActionSchema).meta({
      description: "Pending Sales the caller (as Seller) has not confirmed yet, oldest first",
    }),
    serverTime: z.iso.datetime(),
  })
  .meta({ id: "SellerDashboard" });
export type SellerDashboard = z.infer<typeof SellerDashboardSchema>;

/** An open Auction the caller bid on. */
export const ActiveBidSchema = z
  .object({
    auction: AuctionSummarySchema,
    myHighestBid: PesewasSchema,
    standing: z.enum(["WINNING", "OUTBID"]).meta({ description: "WINNING when the caller holds the Current Bid" }),
  })
  .meta({ id: "ActiveBid" });
export type ActiveBid = z.infer<typeof ActiveBidSchema>;

/** An Auction the caller won, with its Sale once opened. */
export const WonAuctionSchema = z
  .object({
    auction: AuctionSummarySchema,
    amount: PesewasSchema.meta({ description: "The winning amount" }),
    sale: z
      .object({ id: z.uuid(), status: SaleStatusSchema })
      .nullable()
      .meta({ description: "Null for the moment between the close and the Sale being opened" }),
  })
  .meta({ id: "WonAuction" });
export type WonAuction = z.infer<typeof WonAuctionSchema>;

export const BidderDashboardSchema = z
  .object({
    totals: z.object({
      winning: count().meta({ description: "Open Auctions where the caller holds the Current Bid" }),
      outbid: count().meta({ description: "Open Auctions the caller bid on where someone else holds the Current Bid" }),
      won: count(),
      salesAwaitingAction: count(),
    }),
    activeBids: z.array(ActiveBidSchema).meta({ description: "Every open Auction the caller bid on, ending soonest first" }),
    won: z.array(WonAuctionSchema).meta({ description: `The ${BIDDER_DASHBOARD_WON} most recently won, newest first` }),
    salesAwaitingAction: z.array(SaleAwaitingActionSchema).meta({
      description: "Pending Sales the caller (as Winner) has not confirmed yet, oldest first",
    }),
    serverTime: z.iso.datetime(),
  })
  .meta({ id: "BidderDashboard" });
export type BidderDashboard = z.infer<typeof BidderDashboardSchema>;

export function registerDashboardPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/views",
    operationId: "recordAuctionView",
    tags: ["Dashboards"],
    summary: "Count a view of the Auction page",
    description:
      "The web app calls this once when the Auction page opens (after the session is known). Public; send the " +
      "access token when signed in. Each viewer counts once per UTC day: a signed-in user by account, a visitor " +
      "by IP address and browser. Only a daily-salted hash of that is kept, and each day's salt is deleted once " +
      "the day is over. The Seller's own views, repeats and views of Removed Auctions are not counted (still 204).",
    request: { params: AuctionIdParamsSchema },
    responses: {
      204: { description: "Counted (or not counted, see above)" },
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      429: jsonContent(ErrorResponseSchema, `${CommonErrorCode.RateLimited}: too many views from one IP address; see Retry-After`),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/dashboard/seller",
    operationId: "sellerDashboard",
    tags: ["Dashboards"],
    summary: "Seller dashboard: views, Bids and watchers per Auction, sell-through rate and revenue",
    description:
      "Views are counted once per viewer per UTC day (POST /auctions/:id/views records them; the Seller's own " +
      "views are not counted). Revenue is the sum of Completed Sales. Removed Auctions are left out entirely.",
    security: bearerSecurity,
    responses: { 200: jsonContent(SellerDashboardSchema, "The caller's Seller dashboard"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/dashboard/bidder",
    operationId: "bidderDashboard",
    tags: ["Dashboards"],
    summary: "Bidder dashboard: active Bids (winning or outbid), Auctions won, Sales awaiting action",
    security: bearerSecurity,
    responses: { 200: jsonContent(BidderDashboardSchema, "The caller's Bidder dashboard"), ...protectedResponses },
  });
}
