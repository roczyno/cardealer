import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { PublicUserSchema } from "./auctions.ts";
import { AuctionSummarySchema } from "./browse.ts";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { ReputationSchema } from "./reputation.ts";
import {
  RATING_EDIT_HOURS,
  RATING_WINDOW_DAYS,
  RatingSchema,
  RatingScoreSchema,
  SaleErrorCode,
  SaleIdParamsSchema,
  SaleSchema,
} from "./sales.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

export const RATING_COMMENT_MAX_LENGTH = 1000;

export const RateSaleRequestSchema = z
  .object({
    score: RatingScoreSchema.meta({ description: "1 to 5", example: 5 }),
    comment: z
      .string()
      .trim()
      .min(1, "Say a few words about how it went")
      .max(RATING_COMMENT_MAX_LENGTH, `Use at most ${RATING_COMMENT_MAX_LENGTH} characters`)
      .meta({ example: "Honest seller, the car was exactly as described." }),
  })
  .strict()
  .meta({ id: "RateSaleRequest" });
export type RateSaleRequest = z.input<typeof RateSaleRequestSchema>;

/** Rating error codes (all 409). */
export const RatingErrorCode = {
  /** The Sale is not Completed (still Pending, or Fell Through): there is nothing to rate. */
  SaleNotCompleted: "SALE_NOT_COMPLETED",
  /** More than 30 days have passed since the Sale was Completed. */
  WindowClosed: "RATING_WINDOW_CLOSED",
  /** The caller's Rating was given more than 24 hours ago and can no longer be edited. */
  Locked: "RATING_LOCKED",
} as const;
export type RatingErrorCode = (typeof RatingErrorCode)[keyof typeof RatingErrorCode];

/** A Rating as shown on the public profile of the user who received it. */
export const ProfileRatingSchema = RatingSchema.omit({ editableUntil: true })
  .extend({ auction: z.object({ id: z.uuid(), title: z.string() }).meta({ description: "The Auction the Sale was for" }) })
  .meta({ id: "ProfileRating" });
export type ProfileRating = z.infer<typeof ProfileRatingSchema>;

/** How many recent Ratings and Active Auctions a public profile shows. */
export const PROFILE_RECENT_RATINGS = 10;
export const PROFILE_ACTIVE_AUCTIONS = 24;

export const PublicProfileSchema = z
  .object({
    user: PublicUserSchema,
    memberSince: z.iso.datetime(),
    reputation: ReputationSchema,
    recentRatings: z
      .array(ProfileRatingSchema)
      .meta({ description: `The ${PROFILE_RECENT_RATINGS} latest Ratings received, newest first` }),
    activeAuctions: z
      .array(AuctionSummarySchema)
      .meta({ description: `Up to ${PROFILE_ACTIVE_AUCTIONS} of their Active Auctions, ending soonest first` }),
    serverTime: z.iso.datetime().meta({ description: "The server's clock when this was read, to correct countdowns" }),
  })
  .meta({ id: "PublicProfile" });
export type PublicProfile = z.infer<typeof PublicProfileSchema>;

export const UserIdParamsSchema = z.object({ id: z.uuid().meta({ description: "User id" }) });

export const UserErrorCode = {
  /** 404: no such user. */
  NotFound: "USER_NOT_FOUND",
} as const;
export type UserErrorCode = (typeof UserErrorCode)[keyof typeof UserErrorCode];

export function registerRatingPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "put",
    path: "/api/v1/sales/{id}/rating",
    operationId: "rateSale",
    tags: ["Sales"],
    summary: "Rate the other party of a Completed Sale",
    description:
      `Gives (201) or edits (200) the caller's Rating of the other party. A Rating can be given within ` +
      `${RATING_WINDOW_DAYS} days of the Sale being Completed, one per party, and edited for ${RATING_EDIT_HOURS} ` +
      "hours after it was given.",
    security: bearerSecurity,
    request: {
      params: SaleIdParamsSchema,
      body: { content: { "application/json": { schema: RateSaleRequestSchema } } },
    },
    responses: {
      200: jsonContent(SaleSchema, "The Sale, with the edited Rating"),
      201: jsonContent(SaleSchema, "The Sale, with the new Rating"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...protectedResponses,
      404: jsonContent(ErrorResponseSchema, `${SaleErrorCode.NotFound}: no such Sale, or the caller is not a party to it`),
      409: jsonContent(
        ErrorResponseSchema,
        `${RatingErrorCode.SaleNotCompleted}, ${RatingErrorCode.WindowClosed} (new Rating) or ${RatingErrorCode.Locked} (edit)`,
      ),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/users/{id}/profile",
    operationId: "getPublicProfile",
    tags: ["Users"],
    summary: "A user's public profile",
    description: "Open to everyone: Reputation, recent Ratings received and Active Auctions.",
    request: { params: UserIdParamsSchema },
    responses: {
      200: jsonContent(PublicProfileSchema, "The public profile"),
      404: jsonContent(ErrorResponseSchema, `${UserErrorCode.NotFound}: no such user`),
    },
  });
}
