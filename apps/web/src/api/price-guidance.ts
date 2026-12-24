import type { PriceGuidanceRequest } from "@cardealer/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiKeys } from "./ai";
import { api, unwrap } from "./client";

/**
 * Price guidance (`POST /auctions/price-guidance`): a suggested Starting Bid and Buy Now Price for the
 * Vehicle being listed, from comparable sales and the model's estimate. An AI request: it counts against
 * the daily quota, so the quota is refreshed afterwards. On error, `isAiUnavailableError(error)` means
 * hide the feature; otherwise show `error.message`.
 */
export function usePriceGuidance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vehicle: PriceGuidanceRequest["vehicle"]) =>
      unwrap(api.POST("/api/v1/auctions/price-guidance", { body: { vehicle } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: aiKeys.usage }),
  });
}
