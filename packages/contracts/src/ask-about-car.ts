import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { aiFeatureResponses } from "./ai.ts";
import { AuctionErrorCode, AuctionIdParamsSchema } from "./auctions.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, verifiedOnlyResponses } from "./sessions.ts";

export const MAX_AUCTION_QUESTION_LENGTH = 500;

/** The facts of an Auction an answer can be based on. An answer names the ones it used. */
export const AuctionFieldSchema = z
  .enum([
    "TITLE",
    "MAKE",
    "MODEL",
    "YEAR",
    "MILEAGE",
    "ENGINE_SIZE",
    "COLOUR",
    "TRANSMISSION",
    "FUEL_TYPE",
    "BODY_TYPE",
    "CONDITION_ISSUES",
    "CONDITION_NOTES",
    "DESCRIPTION",
    "VIN",
    "LOCATION",
    "STATUS",
    "STARTING_BID",
    "BUY_NOW_PRICE",
    "CURRENT_BID",
    "BID_COUNT",
    "STARTS_AT",
    "ENDS_AT",
  ])
  .meta({ id: "AuctionField" });
export type AuctionField = z.infer<typeof AuctionFieldSchema>;
export const AUCTION_FIELDS: readonly AuctionField[] = AuctionFieldSchema.options;

/**
 * ANSWERED: the Auction's data and photos answer the question. PARTLY_ANSWERED: they answer part of it.
 * NOT_IN_AUCTION: they don't say; ask the Seller. OFF_TOPIC: not a question about this Vehicle or Auction.
 */
export const AuctionAnswerOutcomeSchema = z
  .enum(["ANSWERED", "PARTLY_ANSWERED", "NOT_IN_AUCTION", "OFF_TOPIC"])
  .meta({ id: "AuctionAnswerOutcome" });
export type AuctionAnswerOutcome = z.infer<typeof AuctionAnswerOutcomeSchema>;

export const AskAboutAuctionRequestSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(1, "Type your question")
      .max(MAX_AUCTION_QUESTION_LENGTH, `Use at most ${MAX_AUCTION_QUESTION_LENGTH} characters`)
      .meta({ example: "Has the timing belt been replaced?" }),
  })
  .meta({ id: "AskAboutAuctionRequest" });
export type AskAboutAuctionRequest = z.infer<typeof AskAboutAuctionRequestSchema>;

/** An answer to a question about one Auction, based only on its data and photos. */
export const AuctionAnswerSchema = z
  .object({
    auctionId: z.uuid(),
    question: z.string().meta({ description: "The question as it was answered (trimmed)" }),
    outcome: AuctionAnswerOutcomeSchema,
    answer: z.string().meta({
      description: "The answer, or what the Auction doesn't say. A Suggestion: only the Seller can confirm it.",
      example: "The description says it has a full service history, but not whether the timing belt was replaced.",
    }),
    sources: z
      .object({
        fields: z.array(AuctionFieldSchema).meta({ description: "The Auction's fields the answer used" }),
        photos: z
          .array(
            z.object({
              id: z.uuid(),
              url: z.string(),
              number: z.number().int().min(1).meta({ description: "Its position in the Auction's photos, from 1" }),
            }),
          )
          .meta({ description: "The photos the answer used" }),
      })
      .meta({ description: "Where the answer comes from. Empty unless it answered (at least partly)." }),
    askSeller: z.boolean().meta({
      description:
        "Offer \"Ask the Seller\" with the question pre-filled: the Auction doesn't (fully) answer it. " +
        "Open the Conversation with `POST /auctions/{id}/conversation`.",
    }),
  })
  .meta({ id: "AuctionAnswer" });
export type AuctionAnswer = z.infer<typeof AuctionAnswerSchema>;

/**
 * The model's structured reply for ASK_ABOUT_CAR (not an HTTP shape). Photos are numbered from 1 in the
 * order they were sent. The server keeps only sources that exist on the Auction.
 */
export const AuctionQuestionReplySchema = z.object({
  outcome: AuctionAnswerOutcomeSchema,
  answer: z.string().max(2000).describe("Plain text for the buyer, at most a few sentences"),
  fields: z.array(AuctionFieldSchema).describe("The fields the answer is based on; empty when nothing answers it"),
  photos: z.array(z.number().int()).describe("Numbers of the photos the answer is based on"),
});
export type AuctionQuestionReply = z.infer<typeof AuctionQuestionReplySchema>;

export const AskAboutAuctionErrorCode = {
  /** 403: the Seller can't ask about their own Auction (they know the answers). */
  OwnAuction: "OWN_AUCTION",
} as const;

export function registerAskAboutCarPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/questions",
    operationId: "askAboutAuction",
    tags: ["Auctions", "AI"],
    summary: "Ask about this car",
    description:
      "AI feature ASK_ABOUT_CAR (counts against the daily AI quota). Answers a question using only this " +
      "Auction's data and photos, and names the fields and photos it used. When they don't answer it, " +
      "`askSeller` is true: offer \"Ask the Seller\" with the question pre-filled. Nothing is stored.",
    security: bearerSecurity,
    request: {
      params: AuctionIdParamsSchema,
      body: { content: { "application/json": { schema: AskAboutAuctionRequestSchema } } },
    },
    responses: {
      200: jsonContent(AuctionAnswerSchema, "The answer"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...aiFeatureResponses,
      ...verifiedOnlyResponses,
      403: jsonContent(
        ErrorResponseSchema,
        `EMAIL_NOT_VERIFIED, or ${AskAboutAuctionErrorCode.OwnAuction}: the caller is the Seller`,
      ),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });
}
