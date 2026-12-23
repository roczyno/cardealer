import type { WatchlistPage, WatchlistQuery, WatchStatus } from "@cardealer/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { auctionKeys, withClockOffset, type ServerClock } from "./auctions";
import { api, unwrap } from "./client";

export const watchlistKeys = {
  list: (query: WatchlistQuery) => [...auctionKeys.mine, "watchlist", query] as const,
};

/** Whether the signed-in user watches the Auction; its Seller also gets `watcherCount`. */
export function useWatchStatus(auctionId: string) {
  const session = useSession();
  return useQuery({
    queryKey: auctionKeys.watch(auctionId),
    queryFn: () => unwrap(api.GET("/api/v1/auctions/{id}/watch", { params: { path: { id: auctionId } } })),
    enabled: session.status === "signed-in",
  });
}

/** Adds the Auction to the Watchlist (`watch: true`) or removes it. */
export function useSetWatching(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (watch: boolean) => {
      const params = { params: { path: { id: auctionId } } };
      return unwrap(watch ? api.PUT("/api/v1/auctions/{id}/watch", params) : api.DELETE("/api/v1/auctions/{id}/watch", params));
    },
    onSuccess: (status: WatchStatus) => {
      queryClient.setQueryData(auctionKeys.watch(auctionId), status);
      void queryClient.invalidateQueries({ queryKey: [...auctionKeys.mine, "watchlist"] });
    },
  });
}

/** The Watchlist (`GET /me/watchlist`): open Auctions ending soonest first, then Closed ones. */
export function useWatchlist(query: WatchlistQuery) {
  const session = useSession();
  return useQuery({
    queryKey: watchlistKeys.list(query),
    queryFn: async (): Promise<WatchlistPage & ServerClock> =>
      withClockOffset(await unwrap(api.GET("/api/v1/me/watchlist", { params: { query } }))),
    enabled: session.status === "signed-in",
    placeholderData: keepPreviousData,
  });
}
