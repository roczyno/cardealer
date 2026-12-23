import type { AiFeature as AiFeatureName } from "@cardealer/contracts";
import type { ReactNode } from "react";
import { useAiFeatureAvailable } from "@/api/ai";

/**
 * Renders its children only while the AI feature is available (flag on, AI up). Otherwise it renders
 * `fallback` (nothing by default), leaving no gap or error: the page works the same without AI.
 *
 *     <AiFeature feature="LISTING_ASSISTANT"><SuggestFromPhotosButton /></AiFeature>
 */
export function AiFeature({
  feature,
  children,
  fallback = null,
}: {
  feature: AiFeatureName;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return useAiFeatureAvailable(feature) ? children : fallback;
}
