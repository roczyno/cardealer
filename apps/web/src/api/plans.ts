import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";

export const planKeys = {
  mine: ["plans", "mine"] as const,
};

/** The signed-in user's Plan and how many of its Auction places are in use (`GET /me/plan`). */
export function useMyPlan() {
  const session = useSession();
  return useQuery({
    queryKey: planKeys.mine,
    queryFn: () => unwrap(api.GET("/api/v1/me/plan")),
    enabled: session.status === "signed-in",
  });
}
