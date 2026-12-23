import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { aiFeatureResponses } from "./ai.ts";
import { BodyTypeSchema, FuelTypeSchema, TransmissionSchema } from "./auctions.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { MAX_PHOTOS_PER_AUCTION } from "./photos.ts";
import { bearerSecurity, verifiedOnlyResponses } from "./sessions.ts";

/** The most photos the assistant looks at (the first ones, Cover Photo first): enough to see every side. */
export const MAX_PHOTOS_PER_SUGGESTION = 8;

/** How sure the assistant is of a suggested value. LOW always comes with an `uncertainty` saying why. */
export const SuggestionConfidenceSchema = z.enum(["HIGH", "MEDIUM", "LOW"]).meta({ id: "SuggestionConfidence" });
export type SuggestionConfidence = z.infer<typeof SuggestionConfidenceSchema>;

/** The Vehicle fields the assistant suggests, as the wizard names them. */
export const SuggestedFieldSchema = z
  .enum(["make", "model", "year", "bodyType", "colour", "conditionNotes", "description"])
  .meta({ id: "SuggestedField" });
export type SuggestedField = z.infer<typeof SuggestedFieldSchema>;
export const SUGGESTED_FIELDS: readonly SuggestedField[] = SuggestedFieldSchema.options;

export const ListingSuggestionsRequestSchema = z
  .object({
    photoIds: z
      .array(z.uuid("Use the id of an uploaded photo"))
      .min(1, "Add at least one photo")
      .max(MAX_PHOTOS_PER_AUCTION, `Add at most ${MAX_PHOTOS_PER_AUCTION} photos`)
      .refine((ids) => new Set(ids).size === ids.length, "Use each photo once")
      .meta({
        description:
          "Your own uploads from POST /photo-uploads that aren't in an Auction yet, in display order. " +
          `The assistant looks at the first ${MAX_PHOTOS_PER_SUGGESTION}.`,
      }),
    known: z
      .object({
        make: z.string().trim().max(60).optional(),
        model: z.string().trim().max(60).optional(),
        year: z.number().int().min(1950).max(2100).optional(),
        mileageKm: z.number().int().min(0).max(2_000_000).optional(),
        transmission: TransmissionSchema.optional(),
        fuelType: FuelTypeSchema.optional(),
      })
      .optional()
      .meta({
        description:
          "Details the Seller already entered, so the drafted description agrees with them. Optional; " +
          "they are never changed by the Suggestions.",
      }),
  })
  .meta({ id: "ListingSuggestionsRequest" });
export type ListingSuggestionsRequest = z.infer<typeof ListingSuggestionsRequestSchema>;

const suggestionOf = <Value extends z.ZodType>(value: Value, id: string, example: z.input<Value>) =>
  z
    .object({
      value: value.nullable().meta({ description: "The suggested value; null when the photos don't show it", example }),
      confidence: SuggestionConfidenceSchema.nullable().meta({ description: "Null when there is no value" }),
      uncertainty: z.string().nullable().meta({
        description:
          "What the assistant isn't sure about, in plain words. Always set when `value` is null or confidence is LOW.",
        example: "Can't determine the year from the photos.",
      }),
    })
    .meta({ id });

export const YearRangeSchema = z
  .object({ from: z.number().int(), to: z.number().int() })
  .meta({ id: "YearRange", description: "Likely model years, inclusive; `from` = `to` when it is one year" });
export type YearRange = z.infer<typeof YearRangeSchema>;

export const TextSuggestionSchema = suggestionOf(z.string(), "TextSuggestion", "Toyota");
export type TextSuggestion = z.infer<typeof TextSuggestionSchema>;
export const YearSuggestionSchema = suggestionOf(YearRangeSchema, "YearSuggestion", { from: 2014, to: 2016 });
export type YearSuggestion = z.infer<typeof YearSuggestionSchema>;
export const BodyTypeSuggestionSchema = suggestionOf(BodyTypeSchema, "BodyTypeSuggestion", "SEDAN");
export type BodyTypeSuggestion = z.infer<typeof BodyTypeSuggestionSchema>;

/**
 * Suggestions for the Vehicle's details from its photos. Nothing is saved: each field is a Suggestion
 * the Seller accepts (copies into the form) or dismisses, one by one.
 */
export const ListingSuggestionsSchema = z
  .object({
    photosUsed: z.number().int().min(1).meta({ description: "How many of the photos the assistant looked at" }),
    suggestions: z.object({
      make: TextSuggestionSchema,
      model: TextSuggestionSchema,
      year: YearSuggestionSchema,
      bodyType: BodyTypeSuggestionSchema,
      colour: TextSuggestionSchema,
      conditionNotes: TextSuggestionSchema.meta({ description: "Notes on visible condition" }),
      description: TextSuggestionSchema.meta({ description: "A drafted description" }),
    }),
  })
  .meta({ id: "ListingSuggestions" });
export type ListingSuggestions = z.infer<typeof ListingSuggestionsSchema>;

const confidence = SuggestionConfidenceSchema.describe("How sure you are of the value, judged from the photos");
const uncertainty = z
  .string()
  .nullable()
  .describe("One short sentence on what you can't tell or aren't sure of; null when you are sure");
const replyField = <Value extends z.ZodType>(value: Value, description: string) =>
  z.object({ value: value.nullable().describe(description), confidence, uncertainty });

/**
 * The model's structured reply for LISTING_ASSISTANT (not an HTTP shape). The server turns it into
 * `ListingSuggestions`: it checks lengths and years, and makes sure every unsure field says so.
 */
export const ListingSuggestionsReplySchema = z.object({
  vehicleVisible: z.boolean().describe("False when the photos don't show a road vehicle you can describe"),
  make: replyField(z.string(), "The manufacturer, e.g. Toyota; null when you can't tell"),
  model: replyField(z.string(), "The model name without the make, e.g. Corolla; null when you can't tell"),
  year: z.object({
    from: z.number().int().nullable().describe("Earliest likely model year; null when you can't tell"),
    to: z.number().int().nullable().describe("Latest likely model year; null when you can't tell"),
    confidence,
    uncertainty,
  }),
  bodyType: replyField(BodyTypeSchema, "The body type from the fixed list; null when you can't tell"),
  colour: replyField(z.string(), "The exterior colour in plain words, e.g. Silver; null when you can't tell"),
  conditionNotes: replyField(z.string(), "Notes on the condition visible in the photos"),
  description: replyField(z.string(), "A drafted description for the Auction"),
});
export type ListingSuggestionsReply = z.infer<typeof ListingSuggestionsReplySchema>;

export function registerListingAssistantPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/listing-suggestions",
    operationId: "suggestListing",
    tags: ["Auctions", "AI"],
    summary: "Suggest a Vehicle's details from its photos",
    description:
      "AI feature LISTING_ASSISTANT (counts against the daily AI quota). Looks at photos the Seller uploaded " +
      "for a new Auction and suggests the make, model, likely year range, body type, colour, notes on visible " +
      "condition and a drafted description. Each field has a confidence, and says so when the photos don't " +
      "settle it. Nothing is saved: the Seller accepts or dismisses each Suggestion in the wizard, and a " +
      "field they already filled in is never replaced.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: ListingSuggestionsRequestSchema } } } },
    responses: {
      200: jsonContent(ListingSuggestionsSchema, "The Suggestions, one per field"),
      400: jsonContent(
        ErrorResponseSchema,
        "VALIDATION_FAILED; a photo that isn't the caller's usable upload is reported at `photoIds.<i>`",
      ),
      ...aiFeatureResponses,
      ...verifiedOnlyResponses,
    },
  });
}
