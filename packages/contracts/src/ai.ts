import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { PlanSchema } from "./plans.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

/** The AI features. Each has its own feature flag, and every call to one counts against the daily AI quota. */
export const AiFeatureSchema = z
  .enum(["LISTING_ASSISTANT", "NATURAL_LANGUAGE_SEARCH", "PRICE_GUIDANCE", "ASK_ABOUT_CAR"])
  .meta({ id: "AiFeature" });
export type AiFeature = z.infer<typeof AiFeatureSchema>;
export const AI_FEATURES: readonly AiFeature[] = AiFeatureSchema.options;

/** Error codes every AI feature route can return. */
export const AiErrorCode = {
  /** 503: the feature is switched off by its feature flag. Hide it. */
  FeatureDisabled: "AI_FEATURE_DISABLED",
  /** 503: AI is not configured or not responding right now. Hide the feature; the rest of the app works. */
  Unavailable: "AI_UNAVAILABLE",
  /** 429: the user has used their daily AI quota. `details` is `AiQuotaExceededDetails`; `Retry-After` is set. */
  QuotaExceeded: "AI_QUOTA_EXCEEDED",
  /** 422: the model declined the request (safety refusal), even after the server-side fallback. */
  Declined: "AI_DECLINED",
  /** 502: the model's reply did not match the expected shape, so it was discarded. */
  InvalidOutput: "AI_INVALID_OUTPUT",
} as const;
export type AiErrorCode = (typeof AiErrorCode)[keyof typeof AiErrorCode];

const resetsAt = z.iso.datetime().meta({ description: "When the daily quota resets (next midnight UTC, which is Ghana time)" });

/** `details` of an AI_QUOTA_EXCEEDED error. */
export const AiQuotaExceededDetailsSchema = z
  .object({
    plan: PlanSchema,
    limit: z.number().int().min(0).meta({ description: "AI requests per day on this Plan" }),
    used: z.number().int().min(0),
    resetsAt,
    upgradeTo: z.array(PlanSchema).meta({ description: "Plans with a higher daily quota, cheapest first" }),
    upgradePath: z.string().meta({ example: "/billing" }),
  })
  .meta({ id: "AiQuotaExceededDetails" });
export type AiQuotaExceededDetails = z.infer<typeof AiQuotaExceededDetailsSchema>;

export const AiQuotaExceededErrorSchema = ErrorResponseSchema.extend({
  code: z.literal(AiErrorCode.QuotaExceeded),
  details: AiQuotaExceededDetailsSchema,
}).meta({ id: "AiQuotaExceededError" });

/** Whether each AI feature can be used right now. The web app shows a feature only when it is available. */
export const AiFeaturesSchema = z
  .object({
    features: z.array(
      z.object({
        feature: AiFeatureSchema,
        available: z.boolean().meta({
          description: "False when the feature flag is off or AI is unavailable; hide the feature then",
        }),
      }),
    ),
  })
  .meta({ id: "AiFeatures" });
export type AiFeatures = z.infer<typeof AiFeaturesSchema>;

/** The signed-in user's AI quota for today. */
export const MyAiUsageSchema = z
  .object({
    plan: PlanSchema,
    dailyLimit: z.number().int().min(0),
    usedToday: z.number().int().min(0),
    remainingToday: z.number().int().min(0),
    resetsAt,
  })
  .meta({ id: "MyAiUsage" });
export type MyAiUsage = z.infer<typeof MyAiUsageSchema>;

/**
 * The error responses every AI feature route can return. Spread into the feature's `registerPath`:
 * `responses: { 200: ..., ...aiFeatureResponses, ...verifiedOnlyResponses }`.
 */
export const aiFeatureResponses = {
  422: jsonContent(ErrorResponseSchema, "AI_DECLINED: the model declined the request"),
  429: jsonContent(AiQuotaExceededErrorSchema, "AI_QUOTA_EXCEEDED: daily AI quota used; see Retry-After"),
  502: jsonContent(ErrorResponseSchema, "AI_INVALID_OUTPUT: the model's reply was unusable"),
  503: jsonContent(ErrorResponseSchema, "AI_FEATURE_DISABLED or AI_UNAVAILABLE: hide the feature"),
};

export function registerAiPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/ai/features",
    operationId: "getAiFeatures",
    tags: ["AI"],
    summary: "Which AI features are available",
    description:
      "Public. A feature is available when its feature flag is on and the AI service is configured and " +
      "responding. When it is not, hide the feature: every core flow works without AI.",
    responses: { 200: jsonContent(AiFeaturesSchema, "Each AI feature and whether it is available") },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/ai-usage",
    operationId: "getMyAiUsage",
    tags: ["AI"],
    summary: "Get your AI quota for today",
    description:
      "Every AI request counts against one daily quota that scales with your Plan; requests that fail " +
      "because AI is unavailable do not count. It resets at midnight UTC (Ghana time).",
    security: bearerSecurity,
    responses: { 200: jsonContent(MyAiUsageSchema, "Your AI quota"), ...protectedResponses },
  });
}
