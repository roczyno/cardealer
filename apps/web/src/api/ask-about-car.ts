import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiKeys } from "./ai";
import { api, unwrap } from "./client";

/**
 * Ask about this car (`POST /auctions/:id/questions`): an answer from the Auction's own data and photos,
 * naming its sources, or `askSeller` when they don't answer it. An AI request: it counts against the
 * daily quota, so the quota is refreshed afterwards. On error, `isAiUnavailableError(error)` means hide
 * the feature; otherwise show `error.message`.
 */
export function useAskAboutAuction(auctionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (question: string) =>
      unwrap(api.POST("/api/v1/auctions/{id}/questions", { params: { path: { id: auctionId } }, body: { question } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: aiKeys.usage }),
  });
}
