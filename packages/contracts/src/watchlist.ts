import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionErrorCode, AuctionIdParamsSchema } from "./auctions.ts";
import { AuctionSummarySchema } from "./browse.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { MyListQuerySchema } from "./my-lists.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

/** Whether the caller watches an Auction; the Seller also sees how many users watch it. */
export const WatchStatusSchema = z
  .object({
    watching: z.boolean().meta({
      description: "Whether the Auction is on the caller's Watchlist",
    }),
    watcherCount: z.number().int().min(0).nullable().meta({
      description: "How many users watch the Auction: only for its Seller, null for everyone else",
    }),
  })
  .meta({ id: "WatchStatus" });
export type WatchStatus = z.infer<typeof WatchStatusSchema>;

/** `GET /me/watchlist` query: a 1-based page. */
export const WatchlistQuerySchema = MyListQuerySchema;
export type WatchlistQuery = z.input<typeof WatchlistQuerySchema>;

export const WatchlistItemSchema = z
  .object({
    auction: AuctionSummarySchema,
    watchedAt: z.iso.datetime().meta({
      description: "When the user started watching (or first bid on) the Auction",
    }),
  })
  .meta({ id: "WatchlistItem" });
export type WatchlistItem = z.infer<typeof WatchlistItemSchema>;

export const WatchlistPageSchema = z
  .object({
    items: z.array(WatchlistItemSchema).meta({
      description: "Open Auctions first, ending soonest first; then Closed ones (or past their end time), latest first",
    }),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
    serverTime: z.iso.datetime().meta({
      description: "The server's clock when this was read, to correct countdowns",
    }),
  })
  .meta({ id: "WatchlistPage" });
export type WatchlistPage = z.infer<typeof WatchlistPageSchema>;

/** Why watching was refused. */
export const WatchlistErrorCode = {
  /** 403: a Seller can't watch their own Auction (they are told how it ends anyway). */
  SellerCannotWatch: "SELLER_CANNOT_WATCH",
  /** 409: the Auction is Closed or past its end time: there is nothing left to watch for. */
  Closed: AuctionErrorCode.Closed,
} as const;
export type WatchlistErrorCode = (typeof WatchlistErrorCode)[keyof typeof WatchlistErrorCode];

export function registerWatchlistPaths(registry: OpenAPIRegistry) {
  const watchPath = "/api/v1/auctions/{id}/watch";

  registry.registerPath({
    method: "get",
    path: watchPath,
    operationId: "watchStatus",
    tags: ["Watchlist"],
    summary: "Whether I watch this Auction (and, for its Seller, how many users do)",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(WatchStatusSchema, "The caller's watch status"),
      ...protectedResponses,
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });

  registry.registerPath({
    method: "put",
    path: watchPath,
    operationId: "watchAuction",
    tags: ["Watchlist"],
    summary: "Add the Auction to my Watchlist",
    description:
      "Idempotent. Watchers are notified when the Auction ends in 1 hour and when it closes. Bidding adds the " +
      "Auction to the Bidder's Watchlist automatically. Not for the Seller, nor once the Auction is Closed.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(WatchStatusSchema, "Watching"),
      ...protectedResponses,
      403: jsonContent(ErrorResponseSchema, WatchlistErrorCode.SellerCannotWatch),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, WatchlistErrorCode.Closed),
    },
  });

  registry.registerPath({
    method: "delete",
    path: watchPath,
    operationId: "unwatchAuction",
    tags: ["Watchlist"],
    summary: "Remove the Auction from my Watchlist",
    description: "Idempotent; also for Closed Auctions.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(WatchStatusSchema, "Not watching"),
      ...protectedResponses,
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/watchlist",
    operationId: "myWatchlist",
    tags: ["Watchlist"],
    summary: "My Watchlist",
    description: "Open Auctions first, ending soonest first; then Closed ones, latest first.",
    security: bearerSecurity,
    request: { query: WatchlistQuerySchema },
    responses: {
      200: jsonContent(WatchlistPageSchema, "A page of the caller's Watchlist"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...protectedResponses,
    },
  });
}
