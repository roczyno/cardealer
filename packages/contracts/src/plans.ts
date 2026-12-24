import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { PesewasSchema } from "./money.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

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

const AuctionLimitSchema = z.number().int().min(1).nullable().meta({
  description: "How many of the Seller's Auctions can be Scheduled or Active at once; null = unlimited",
});

/** One Plan as offered: its Auction limit, and for paid Plans the price and how long one purchase lasts. */
export const PlanOfferSchema = z
  .object({
    plan: PlanSchema,
    auctionLimit: AuctionLimitSchema,
    price: PesewasSchema.nullable().meta({
      description: "Price of one purchase in pesewas, set on the server; null for Free",
      example: 15_000,
    }),
    durationDays: z.number().int().positive().nullable().meta({
      description: "Days of Subscription one purchase gives; null for Free",
      example: 30,
    }),
  })
  .meta({ id: "PlanOffer" });
export type PlanOffer = z.infer<typeof PlanOfferSchema>;

export const PlanCatalogueSchema = z
  .object({ plans: z.array(PlanOfferSchema).meta({ description: "Free, Standard, Premium, in that order" }) })
  .meta({ id: "PlanCatalogue" });
export type PlanCatalogue = z.infer<typeof PlanCatalogueSchema>;

/** The signed-in user's Plan right now and their usage against its Auction limit. */
export const MyPlanSchema = z
  .object({
    plan: PlanSchema.meta({ description: "FREE unless a Subscription's paid period is running now" }),
    endsAt: z.iso.datetime().nullable().meta({ description: "When the paid period ends (the Plan lapses); null on Free" }),
    auctionLimit: AuctionLimitSchema,
    auctionsInUse: z.number().int().min(0).meta({ description: "The user's Scheduled and Active Auctions" }),
  })
  .meta({ id: "MyPlan" });
export type MyPlan = z.infer<typeof MyPlanSchema>;

export function registerPlanPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/plans",
    operationId: "listPlans",
    tags: ["Plans"],
    summary: "List the Plans",
    description:
      "Public. Each Plan's Auction limit, and the paid Plans' prices and durations, all set on the server. " +
      "Bidding is free on every Plan.",
    responses: { 200: jsonContent(PlanCatalogueSchema, "The Plans") },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/me/plan",
    operationId: "getMyPlan",
    tags: ["Plans"],
    summary: "Get your current Plan",
    description:
      "Your Plan at the server's current time (a Subscription lapses at its end time, back to Free) and how many " +
      "of your Auctions are Scheduled or Active against its limit. After a lapse you can be over the limit: " +
      "existing Auctions run to their end, and new ones are refused until you are under it.",
    security: bearerSecurity,
    responses: { 200: jsonContent(MyPlanSchema, "Your Plan"), ...protectedResponses },
  });
}
