import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { aiFeatureResponses } from "./ai.ts";
import { BodyTypeSchema, ConditionIssueSchema, FuelTypeSchema, TransmissionSchema } from "./auctions.ts";
import { MAX_AMOUNT_PESEWAS, PesewasSchema } from "./money.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, verifiedOnlyResponses } from "./sessions.ts";

/** Below this many comparables, price guidance is labelled low confidence. */
export const MIN_CONFIDENT_COMPARABLES = 5;
/** From this many comparables on, price guidance is high confidence. */
export const HIGH_CONFIDENCE_COMPARABLES = 10;

const text = (label: string, max: number) =>
  z.string().trim().max(max, `Use at most ${max} characters for the ${label}`);

/**
 * The Vehicle being priced, as far as the Seller has described it. Make, model, year and mileage choose
 * the comparables; the rest helps the estimate (condition above all).
 */
export const PriceGuidanceVehicleSchema = z
  .object({
    make: text("make", 60).min(1, "Enter the make").meta({ example: "Toyota" }),
    model: text("model", 60).min(1, "Enter the model").meta({ example: "Corolla" }),
    year: z.number().int().min(1950, "Enter a year from 1950").max(2100).meta({ example: 2018 }),
    mileageKm: z.number().int("Use whole kilometres").min(0).max(2_000_000).meta({ example: 84_000 }),
    engineSizeCc: z.number().int().min(50).max(10_000).nullish(),
    colour: text("colour", 40).nullish(),
    transmission: TransmissionSchema.optional(),
    fuelType: FuelTypeSchema.optional(),
    bodyType: BodyTypeSchema.optional(),
    conditionIssues: z.array(ConditionIssueSchema).optional(),
    conditionNotes: text("condition notes", 2000).nullish(),
    description: text("description", 5000).nullish(),
  })
  .meta({ id: "PriceGuidanceVehicle" });
export type PriceGuidanceVehicle = z.output<typeof PriceGuidanceVehicleSchema>;

export const PriceGuidanceRequestSchema = z
  .object({ vehicle: PriceGuidanceVehicleSchema })
  .meta({ id: "PriceGuidanceRequest" });
export type PriceGuidanceRequest = z.input<typeof PriceGuidanceRequestSchema>;

/** A past sale the guidance is based on: a Closed Auction with a Winner. */
export const ComparableSaleSchema = z
  .object({
    auctionId: z.uuid(),
    title: z.string(),
    year: z.number().int(),
    mileageKm: z.number().int(),
    price: PesewasSchema.meta({ description: "The winning amount (final Current Bid or Buy Now Price)" }),
    closedAt: z.iso.datetime(),
  })
  .meta({ id: "ComparableSale" });
export type ComparableSale = z.infer<typeof ComparableSaleSchema>;

/** Which past sales count as comparable to the Vehicle being priced. */
export const ComparableCriteriaSchema = z
  .object({
    make: z.string(),
    model: z.string(),
    yearMin: z.number().int(),
    yearMax: z.number().int(),
    mileageMinKm: z.number().int(),
    mileageMaxKm: z.number().int(),
    closedFrom: z.iso.datetime().meta({ description: "12 months before `closedTo`" }),
    closedTo: z.iso.datetime().meta({ description: "When the guidance was made (server clock)" }),
  })
  .meta({ id: "ComparableCriteria" });
export type ComparableCriteria = z.infer<typeof ComparableCriteriaSchema>;

/** LOW: fewer than 5 comparables. MEDIUM: 5 to 9. HIGH: 10 or more. */
export const PriceConfidenceSchema = z.enum(["LOW", "MEDIUM", "HIGH"]).meta({ id: "PriceConfidence" });
export type PriceConfidence = z.infer<typeof PriceConfidenceSchema>;

/**
 * Suggested prices for a Vehicle the Seller is listing. Suggestions: the Seller accepts them (or not)
 * in the listing wizard; nothing is stored.
 */
export const PriceGuidanceSchema = z
  .object({
    startingBid: PesewasSchema.meta({ description: "Suggested Starting Bid" }),
    buyNowPrice: PesewasSchema.meta({ description: "Suggested Buy Now Price (above the Starting Bid)" }),
    expectedPrice: PesewasSchema.meta({
      description: "The likely winning price: the comparables' median blended with the model's estimate",
    }),
    reasoning: z.string().meta({ description: "Why: the model's explanation of its estimate, in plain text" }),
    confidence: PriceConfidenceSchema,
    confidenceNote: z.string().meta({
      description: "What the confidence rests on; for LOW, why the suggestion is uncertain. Show it with the label.",
      example:
        "Only 2 comparable sales in the last 12 months (at least 5 are needed), so this leans on the AI's estimate.",
    }),
    estimate: z.object({
      model: PesewasSchema.meta({ description: "The model's own estimate of the winning price" }),
      comparablesMedian: PesewasSchema.nullable().meta({ description: "Median winning price of the comparables" }),
      comparablesWeight: z.number().min(0).max(1).meta({
        description: "Share of `expectedPrice` that comes from the comparables (the rest is the model's estimate)",
      }),
    }),
    comparables: z.array(ComparableSaleSchema).meta({ description: "The comparables used, most recent first" }),
    criteria: ComparableCriteriaSchema,
    serverTime: z.iso.datetime(),
  })
  .meta({ id: "PriceGuidance" });
export type PriceGuidance = z.infer<typeof PriceGuidanceSchema>;

/** The model's structured reply for PRICE_GUIDANCE (not an HTTP shape). Amounts in whole Ghana cedis. */
export const PriceGuidanceReplySchema = z.object({
  estimatedPrice: z
    .number()
    .int()
    .min(1)
    .max(MAX_AMOUNT_PESEWAS / 100)
    .describe("The price in whole Ghana cedis (GHS) this Vehicle would most likely sell for at auction here"),
  reasoning: z.string().min(1).max(1500).describe("Plain text for the Seller: why this estimate, in at most four sentences"),
});
export type PriceGuidanceReply = z.infer<typeof PriceGuidanceReplySchema>;

export function registerPriceGuidancePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/price-guidance",
    operationId: "getPriceGuidance",
    tags: ["Auctions", "AI"],
    summary: "Suggest a Starting Bid and Buy Now Price",
    description:
      "AI feature PRICE_GUIDANCE (counts against the daily AI quota). Finds comparable sales (Closed Auctions " +
      "with a Winner, same make and model, year ±2, similar mileage, closed in the last 12 months), asks the " +
      "model for its estimate, and blends the two: the more comparables, the more they weigh. Below " +
      `${MIN_CONFIDENT_COMPARABLES} comparables the guidance is LOW confidence and \`confidenceNote\` says why. ` +
      "The prices are Suggestions for the Seller to accept; nothing is stored.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: PriceGuidanceRequestSchema } } } },
    responses: {
      200: jsonContent(PriceGuidanceSchema, "Suggested prices and what they are based on"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...aiFeatureResponses,
      ...verifiedOnlyResponses,
    },
  });
}
