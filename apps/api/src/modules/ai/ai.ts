import { AI_FEATURES, type AiFeature, type AiFeatures } from "@cardealer/contracts";
import type { Config } from "../../config.ts";
import type { Dependencies } from "../../container.ts";
import type { AiEffort } from "../../ports/ai-client.ts";
import { circuitBreaker, type CircuitBreaker } from "./circuit-breaker.ts";

/** Defaults per feature: effort (low for parsing a search, higher for photo analysis) and output token cap. */
export const AI_FEATURE_SETTINGS: Record<AiFeature, { effort: AiEffort; maxOutputTokens: number }> = {
  LISTING_ASSISTANT: { effort: "high", maxOutputTokens: 16_000 },
  NATURAL_LANGUAGE_SEARCH: { effort: "low", maxOutputTokens: 4_000 },
  PRICE_GUIDANCE: { effort: "medium", maxOutputTokens: 8_000 },
  ASK_ABOUT_CAR: { effort: "medium", maxOutputTokens: 8_000 },
};

const FEATURE_FLAGS: Record<AiFeature, keyof Config> = {
  LISTING_ASSISTANT: "AI_FEATURE_LISTING_ASSISTANT",
  NATURAL_LANGUAGE_SEARCH: "AI_FEATURE_NATURAL_LANGUAGE_SEARCH",
  PRICE_GUIDANCE: "AI_FEATURE_PRICE_GUIDANCE",
  ASK_ABOUT_CAR: "AI_FEATURE_ASK_ABOUT_CAR",
};

export interface AiPlatform {
  /** Whether the feature can be used now: its flag is on, AI is configured, and AI is not failing. */
  isAvailable(feature: AiFeature): boolean;
  features(): AiFeatures;
}

/** One platform per app, so every feature's routes share the circuit breaker. */
const platforms = new WeakMap<Dependencies, AiPlatform>();

/**
 * The shared base every AI feature calls Claude through. Get it with `aiPlatform(deps)` in a route
 * factory. See the notes in `ai.md` for how a feature plugs in.
 */
export function aiPlatform(deps: Dependencies): AiPlatform {
  let platform = platforms.get(deps);
  if (!platform) {
    platform = createAiPlatform(deps, circuitBreaker(deps.clock));
    platforms.set(deps, platform);
  }
  return platform;
}

function createAiPlatform(deps: Dependencies, breaker: CircuitBreaker): AiPlatform {
  const { config, ai } = deps;
  const flagOn = (feature: AiFeature) => config[FEATURE_FLAGS[feature]] === true;
  const isAvailable = (feature: AiFeature) => flagOn(feature) && ai !== null && breaker.isClosed();

  return {
    isAvailable,
    features: () => ({ features: AI_FEATURES.map((feature) => ({ feature, available: isAvailable(feature) })) }),
  };
}
