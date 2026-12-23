import { useMutation, useQueryClient } from "@tanstack/react-query";
import { aiKeys } from "./ai";
import { api, unwrap } from "./client";

/**
 * Natural-language search (`POST /search/interpretations`): turns what the buyer typed into browse
 * filters. An AI request: it counts against the daily quota, so the quota is refreshed afterwards.
 * On error, `isAiUnavailableError(error)` means hide the feature; otherwise show `error.message`.
 */
export function useInterpretSearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (query: string) => unwrap(api.POST("/api/v1/search/interpretations", { body: { query } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: aiKeys.usage }),
  });
}
