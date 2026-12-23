import type {
  Auction,
  AuctionPage,
  BidHistory,
  BrowseAuctionsQuery,
  FeaturedAuctions,
  MyAuctionsPage,
  MyBidsPage,
  MyListQuery,
  PlaceBidResponse,
  SimilarAuctions,
} from "@cardealer/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";
import type { paths } from "./schema.gen";

/** The create-Auction body as the API documents it (`CreateAuctionRequest`, defaults filled in). */
export type NewAuction = NonNullable<paths["/api/v1/auctions"]["post"]["requestBody"]>["content"]["application/json"];

/**
 * How far the server's clock is ahead of this browser's, in ms, measured when a response arrived.
 * Countdowns use `Date.now() + clockOffset` so they agree with the server.
 */
export interface ServerClock {
  clockOffset: number;
}

export const withClockOffset = <T extends { serverTime: string }>(body: T): T & ServerClock => ({
  ...body,
  clockOffset: Date.parse(body.serverTime) - Date.now(),
});

export const auctionKeys = {
  all: ["auctions"] as const,
  detail: (id: string) => ["auctions", id] as const,
  bids: (id: string) => ["auctions", id, "bids"] as const,
  /** Every browse query, whatever its filters. */
  browseAll: ["auctions", "browse"] as const,
  browse: (query: BrowseAuctionsQuery) => ["auctions", "browse", query] as const,
  featured: ["auctions", "featured"] as const,
  similar: (id: string) => ["auctions", id, "similar"] as const,
  /** The signed-in user's lists: "My Auctions", "My Bids" and the Watchlist. */
  mine: ["auctions", "mine"] as const,
  /** Whether the signed-in user watches the Auction (and, for its Seller, its watcher count). */
  watch: (id: string) => ["auctions", id, "watch"] as const,
  myAuctions: (query: MyListQuery) => ["auctions", "mine", "selling", query] as const,
  myBids: (query: MyListQuery) => ["auctions", "mine", "bids", query] as const,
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

/** "My Auctions" (`GET /me/auctions`): the signed-in Seller's Auctions, newest first. */
export function useMyAuctions(query: MyListQuery) {
  const session = useSession();
  return useQuery({
    queryKey: auctionKeys.myAuctions(query),
    queryFn: async (): Promise<MyAuctionsPage & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/me/auctions", { params: { query } }))),
    enabled: session.status === "signed-in",
    placeholderData: keepPreviousData,
  });
}

/** "My Bids" (`GET /me/bids`): the Auctions the signed-in user bid on, with WINNING / OUTBID / WON / LOST. */
export function useMyBids(query: MyListQuery) {
  const session = useSession();
  return useQuery({
    queryKey: auctionKeys.myBids(query),
    queryFn: async (): Promise<MyBidsPage & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/me/bids", { params: { query } }))),
    enabled: session.status === "signed-in",
    placeholderData: keepPreviousData,
  });
}

/** Publishes an Auction (`POST /auctions`). Errors: VALIDATION_FAILED (per field), PLAN_LIMIT_REACHED. */
export function useCreateAuction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: NewAuction) => unwrap(api.POST("/api/v1/auctions", { body })),
    onSuccess: (auction) => {
      queryClient.setQueryData(auctionKeys.detail(auction.id), withClockOffset(auction));
      void queryClient.invalidateQueries({ queryKey: auctionKeys.mine });
      void queryClient.invalidateQueries({ queryKey: auctionKeys.browseAll });
    },
  });
}

/**
 * Puts the Auction from a REST answer into the cache, unless the cache (kept live over Socket.IO)
 * already shows a later state: Bid counts only grow.
 */
function storeAuction(queryClient: QueryClient, auction: Auction) {
  queryClient.setQueryData<Auction & ServerClock>(auctionKeys.detail(auction.id), (cached) =>
    cached && cached.bidCount > auction.bidCount ? cached : withClockOffset(auction),
  );
}

function storeBid(queryClient: QueryClient, { bid, auction }: PlaceBidResponse) {
  storeAuction(queryClient, auction);
  queryClient.setQueryData<BidHistory>(auctionKeys.bids(auction.id), (history) =>
    !history || history.items.some((item) => item.id === bid.id) ? history : { ...history, items: [bid, ...history.items] },
  );
  void queryClient.invalidateQueries({ queryKey: auctionKeys.mine });
  // Bidding adds the Auction to the Bidder's Watchlist.
  void queryClient.invalidateQueries({ queryKey: auctionKeys.watch(auction.id) });
}

/** Places a Bid (`POST /auctions/:id/bids`), amount in pesewas. */
export function usePlaceBid(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (amount: number) =>
      unwrap(api.POST("/api/v1/auctions/{id}/bids", { params: { path: { id: auctionId } }, body: { amount } })),
    onSuccess: (response) => storeBid(queryClient, response),
  });
}

/** Buys at the Buy Now Price (`POST /auctions/:id/buy-now`), which closes the Auction. */
export function useBuyNow(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auctions/{id}/buy-now", { params: { path: { id: auctionId } } })),
    onSuccess: (response) => storeBid(queryClient, response),
  });
}

/** The Seller closes their Auction early, as Unsold (only before the first Bid). */
export function useCloseAuction(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/auctions/{id}/close", { params: { path: { id: auctionId } } })),
    onSuccess: (auction) => {
      storeAuction(queryClient, auction);
      void queryClient.invalidateQueries({ queryKey: auctionKeys.mine });
    },
  });
}

/** The Seller deletes their Auction (only before the first Bid). */
export function useDeleteAuction(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/auctions/{id}", { params: { path: { id: auctionId } } })),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: auctionKeys.detail(auctionId) });
      void queryClient.invalidateQueries({ queryKey: auctionKeys.mine });
    },
  });
}
