import type { AiFeature } from "@cardealer/contracts";
import type { z } from "zod";

/** How hard the model thinks: more effort is slower and costs more. */
export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

export type AiImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/**
 * One block of the user turn. Text is already rendered by the AI platform: user-written text arrives
 * wrapped in <user_data> tags, so adapters send blocks as they are.
 */
export type AiContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { kind: "base64"; mediaType: AiImageMediaType; data: string } | { kind: "url"; url: string } };

export interface AiCompletionRequest {
  feature: AiFeature;
  /** Fixed per feature, so the adapter can cache it. Never put per-request or user-written text here. */
  system: string;
  content: AiContentBlock[];
  /** The JSON shape the reply must follow (structured output). The platform validates the reply against it. */
  outputSchema: z.ZodType;
  effort: AiEffort;
  maxOutputTokens: number;
  /** Receives the reply's text as it streams in. */
  onText?: (delta: string) => void;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

/** How the model finished. `text` is the raw reply (JSON for a structured output), not yet validated. */
export type AiCompletion =
  | { stop: "completed"; text: string; model: string; usage: AiUsage }
  | { stop: "max_tokens"; text: string; model: string; usage: AiUsage }
  | { stop: "refusal"; category: string | null; model: string; usage: AiUsage };

/**
 * Calls the language model. Adapters: Anthropic (production), fake (tests). Throws when the model
 * can't be reached or answers with an error; the AI platform treats that as "AI unavailable".
 * Features don't call this directly: they go through `aiPlatform(deps).run(...)` (src/modules/ai).
 */
export interface AiClient {
  complete(request: AiCompletionRequest): Promise<AiCompletion>;
}
