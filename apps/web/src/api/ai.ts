import { AiErrorCode, type AiFeature } from "@cardealer/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { ApiError, api, unwrap } from "./client";

export const aiKeys = {
  features: ["ai", "features"] as const,
  usage: ["ai", "usage"] as const,
};

/** Which AI features can be used right now (`GET /ai/features`). Rechecked every minute. */
export function useAiFeatures() {
  return useQuery({
    queryKey: aiKeys.features,
    queryFn: () => unwrap(api.GET("/api/v1/ai/features")),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

/**
 * True only once the API has said the feature is available. While loading, on error, or when the flag is
 * off or AI is down, it is false, so AI features stay hidden and never block the core flows.
 */
export function useAiFeatureAvailable(feature: AiFeature): boolean {
  const { data } = useAiFeatures();
  return data?.features.some((f) => f.feature === feature && f.available) ?? false;
}

/** The signed-in user's AI quota for today (`GET /me/ai-usage`). */
export function useMyAiUsage({ enabled = true } = {}) {
  const session = useSession();
  return useQuery({
    queryKey: aiKeys.usage,
    queryFn: () => unwrap(api.GET("/api/v1/me/ai-usage")),
    enabled: enabled && session.status === "signed-in",
  });
}

/**
 * Whether an error from an AI feature's request means "AI can't be used now" (flag off or AI down).
 * Hide the feature's UI then, rather than showing an error: the rest of the page works without it.
 */
export function isAiUnavailableError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === AiErrorCode.Unavailable || error.code === AiErrorCode.FeatureDisabled)
  );
}
