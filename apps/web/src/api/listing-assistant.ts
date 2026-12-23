import type { ListingSuggestionsRequest } from "@cardealer/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiKeys } from "./ai";
import { api, unwrap } from "./client";

/**
 * The listing assistant (`POST /listing-suggestions`): Suggestions for the Vehicle's details from the
 * Seller's uploaded photos, each with a confidence. Nothing is saved; the wizard offers each field for
 * acceptance. An AI request: the quota is refreshed afterwards. On error, `isAiUnavailableError(error)`
 * means hide the feature; otherwise show `error.message`.
 */
export function useSuggestListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ListingSuggestionsRequest) => unwrap(api.POST("/api/v1/listing-suggestions", { body })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: aiKeys.usage }),
  });
}
