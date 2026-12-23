import type { Auction, AuctionPage, BidHistory, BrowseAuctionsQuery, FeaturedAuctions, SimilarAuctions } from "@cardealer/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./client";

/**
 * How far the server's clock is ahead of this browser's, in ms, measured when a response arrived.
 * Countdowns use `Date.now() + clockOffset` so they agree with the server.
 */
export interface ServerClock {
  clockOffset: number;
}

const withClockOffset = <T extends { serverTime: string }>(body: T): T & ServerClock => ({
  ...body,
  clockOffset: Date.parse(body.serverTime) - Date.now(),
});

export const auctionKeys = {
  all: ["auctions"] as const,
  detail: (id: string) => ["auctions", id] as const,
  bids: (id: string) => ["auctions", id, "bids"] as const,
  browse: (query: BrowseAuctionsQuery) => ["auctions", "browse", query] as const,
  featured: ["auctions", "featured"] as const,
  similar: (id: string) => ["auctions", id, "similar"] as const,
};

/** A page of Auctions (`GET /auctions`): filters, search, sort and paging, as in `BrowseAuctionsQuerySchema`. */
export function useBrowseAuctions(query: BrowseAuctionsQuery) {
  return useQuery({
    queryKey: auctionKeys.browse(query),
    queryFn: async (): Promise<AuctionPage & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/auctions", { params: { query } }))),
    placeholderData: keepPreviousData,
  });
}

/** Up to 6 open Auctions like this one, for the Auction page. */
export function useSimilarAuctions(id: string) {
  return useQuery({
    queryKey: auctionKeys.similar(id),
    queryFn: async (): Promise<SimilarAuctions & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/auctions/{id}/similar", { params: { path: { id } } }))),
  });
}

/** Featured Auctions (Active, by Premium Sellers) for the home-page carousel, ending soonest first. */
export function useFeaturedAuctions() {
  return useQuery({
    queryKey: auctionKeys.featured,
    queryFn: async (): Promise<FeaturedAuctions & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/auctions/featured"))),
  });
}

/** One Auction (`GET /auctions/:id`). Keep it live with `useAuctionLive(id)`. */
export function useAuction(id: string) {
  return useQuery({
    queryKey: auctionKeys.detail(id),
    queryFn: async (): Promise<Auction & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/auctions/{id}", { params: { path: { id } } }))),
  });
}

/** The Auction's newest Bids, newest first (`GET /auctions/:id/bids`). Kept live by `useAuctionLive(id)`. */
export function useBidHistory(id: string) {
  return useQuery({
    queryKey: auctionKeys.bids(id),
    queryFn: (): Promise<BidHistory> => unwrap(api.GET("/api/v1/auctions/{id}/bids", { params: { path: { id } } })),
  });
}
