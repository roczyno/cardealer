import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSession } from "@/auth/session";
import { auctionKeys, withClockOffset } from "./auctions";
import { api, unwrap } from "./client";

/** Under `auctionKeys.mine`, so whatever refreshes the user's own lists refreshes the dashboards too. */
export const dashboardKeys = {
  seller: [...auctionKeys.mine, "dashboard", "seller"] as const,
  bidder: [...auctionKeys.mine, "dashboard", "bidder"] as const,
};

/** The Seller dashboard (`GET /me/dashboard/seller`). */
export function useSellerDashboard() {
  const session = useSession();
  return useQuery({
    queryKey: dashboardKeys.seller,
    queryFn: async () => withClockOffset(await unwrap(api.GET("/api/v1/me/dashboard/seller"))),
    enabled: session.status === "signed-in",
  });
}

/** The Bidder dashboard (`GET /me/dashboard/bidder`). */
export function useBidderDashboard() {
  const session = useSession();
  return useQuery({
    queryKey: dashboardKeys.bidder,
    queryFn: async () => withClockOffset(await unwrap(api.GET("/api/v1/me/dashboard/bidder"))),
    enabled: session.status === "signed-in",
  });
}

/**
 * Counts one view of the Auction page (`POST /auctions/:id/views`) once the session is known, so a
 * signed-in user is counted as themselves and not first as a visitor. Once per page per Auction; the
 * server dedupes per viewer per day. Failures are ignored: a missed view never bothers the user.
 */
export function useRecordAuctionView(auctionId: string) {
  const session = useSession();
  const recorded = useRef<string | null>(null);
  const ready = session.status !== "loading";
  useEffect(() => {
    if (!ready || !auctionId || recorded.current === auctionId) return;
    recorded.current = auctionId;
    void api.POST("/api/v1/auctions/{id}/views", { params: { path: { id: auctionId } } }).catch(() => undefined);
  }, [auctionId, ready]);
}
