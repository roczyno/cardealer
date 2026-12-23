import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";

/** The tier a Seller is on. FREE needs no Subscription; STANDARD and PREMIUM come from a paid Subscription. */
export const PlanSchema = z.enum(["FREE", "STANDARD", "PREMIUM"]).meta({ id: "Plan" });
export type Plan = z.infer<typeof PlanSchema>;

/** Plan error codes. */
export const PlanErrorCode = {
  /**
   * 403: the Seller already has as many Scheduled or Active Auctions as their Plan allows.
   * `details` is `PlanLimitReachedDetails`.
   */
  LimitReached: "PLAN_LIMIT_REACHED",
} as const;
export type PlanErrorCode = (typeof PlanErrorCode)[keyof typeof PlanErrorCode];

/** `details` of a PLAN_LIMIT_REACHED error: the limit, current usage, and the Plans that would allow more. */
export const PlanLimitReachedDetailsSchema = z
  .object({
    plan: PlanSchema,
    limit: z.number().int().min(0),
    inUse: z.number().int().min(0).meta({ description: "The Seller's Scheduled and Active Auctions" }),
    upgradeTo: z.array(PlanSchema).meta({ description: "Plans with a higher limit, cheapest first" }),
    upgradePath: z.string().meta({ description: "Web app path where the Seller can upgrade", example: "/billing" }),
  })
  .meta({ id: "PlanLimitReachedDetails" });
export type PlanLimitReachedDetails = z.infer<typeof PlanLimitReachedDetailsSchema>;

/** The PLAN_LIMIT_REACHED error body. */
export const PlanLimitReachedErrorSchema = ErrorResponseSchema.extend({
  code: z.literal(PlanErrorCode.LimitReached),
  details: PlanLimitReachedDetailsSchema,
}).meta({ id: "PlanLimitReachedError" });
