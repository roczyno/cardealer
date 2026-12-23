import type { RateSaleRequest, Sale } from "@cardealer/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./client";
import { auctionKeys } from "./auctions";
import { saleKeys } from "./sales";

export const profileKeys = {
  all: ["profiles"] as const,
  detail: (userId: string) => ["profiles", userId] as const,
};

/**
 * A user's public profile (`GET /users/:id/profile`, open to everyone): Reputation, recent Ratings and
 * Active Auctions. `clockOffset` corrects the Auction cards' countdowns.
 */
export function usePublicProfile(userId: string) {
  return useQuery({
    queryKey: profileKeys.detail(userId),
    queryFn: async () => {
      const profile = await unwrap(api.GET("/api/v1/users/{id}/profile", { params: { path: { id: userId } } }));
      return { ...profile, clockOffset: Date.parse(profile.serverTime) - Date.now() };
    },
    retry: false,
  });
}

/** Gives or edits the caller's Rating of the other party of a Completed Sale. */
export function useRateSale(sale: Pick<Sale, "id" | "role" | "seller" | "winner">) {
  const queryClient = useQueryClient();
  const ratee = sale.role === "SELLER" ? sale.winner : sale.seller;
  return useMutation({
    mutationFn: (body: RateSaleRequest) =>
      unwrap(api.PUT("/api/v1/sales/{id}/rating", { params: { path: { id: sale.id } }, body })),
    onSuccess: (updated) => {
      queryClient.setQueryData(saleKeys.detail(sale.id), updated);
      // Their Reputation changed: on their profile and the Seller card of their Auctions.
      void queryClient.invalidateQueries({ queryKey: profileKeys.detail(ratee.id) });
      void queryClient.invalidateQueries({ queryKey: auctionKeys.all });
    },
    // A 409 (window closed, edit locked): show the Sale as it is now.
    onError: () => void queryClient.invalidateQueries({ queryKey: saleKeys.detail(sale.id) }),
  });
}
