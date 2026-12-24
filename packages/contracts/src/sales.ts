import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { PublicUserSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { AuctionSummarySchema } from "./browse.ts";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

/**
 * PENDING: waiting for both parties to confirm (unresolved). COMPLETED: both confirmed. FELL_THROUGH:
 * one party said it did not go through. COMPLETED and FELL_THROUGH are final.
 */
export const SaleStatusSchema = z.enum(["PENDING", "COMPLETED", "FELL_THROUGH"]).meta({ id: "SaleStatus" });
export type SaleStatus = z.infer<typeof SaleStatusSchema>;

/** The caller's side of the Sale. */
export const SaleRoleSchema = z.enum(["SELLER", "WINNER"]).meta({ id: "SaleRole" });
export type SaleRole = z.infer<typeof SaleRoleSchema>;

/** One party of a Sale, as the two parties see each other: contact details included (ADR-0006). */
export const SalePartySchema = PublicUserSchema.extend({
  name: z.string().meta({ description: "Full name", example: "Ama Mensah" }),
  phone: z
    .string()
    .nullable()
    .meta({ description: "Shown only to the two parties of the Sale; null when not set", example: "+233241234567" }),
  confirmedAt: z.iso.datetime().nullable().meta({ description: "When this party confirmed the Sale went through" }),
}).meta({ id: "SaleParty" });
export type SaleParty = z.infer<typeof SalePartySchema>;

export const SaleAuctionSchema = AuctionSummarySchema.pick({ id: true, title: true, vehicle: true, coverPhoto: true }).meta({
  id: "SaleAuction",
});

export const RatingScoreSchema = z.number().int().min(1, "Choose 1 to 5 stars").max(5, "Choose 1 to 5 stars");

/** How many days after a Sale is Completed its parties may rate each other. */
export const RATING_WINDOW_DAYS = 30;
/** How many hours after it was given a Rating can still be edited. */
export const RATING_EDIT_HOURS = 24;

/** A Rating one party of a Completed Sale gave the other. */
export const RatingSchema = z
  .object({
    id: z.uuid(),
    score: RatingScoreSchema.meta({ description: "1 to 5", example: 5 }),
    comment: z.string().meta({ example: "Honest seller, the car was exactly as described." }),
    rater: PublicUserSchema.meta({ description: "Who gave it" }),
    raterRole: SaleRoleSchema.meta({ description: "The rater's side of the Sale" }),
    createdAt: z.iso.datetime(),
    editableUntil: z.iso.datetime().meta({ description: `${RATING_EDIT_HOURS} hours after it was given` }),
  })
  .meta({ id: "Rating" });
export type Rating = z.infer<typeof RatingSchema>;

export const SaleRatingsSchema = z
  .object({
    mine: RatingSchema.nullable().meta({ description: "The Rating the caller gave the other party" }),
    theirs: RatingSchema.nullable().meta({ description: "The Rating the other party gave the caller" }),
    closesAt: z.iso
      .datetime()
      .nullable()
      .meta({ description: `Until when a Rating can be given: ${RATING_WINDOW_DAYS} days after completion. Null unless Completed` }),
    canRate: z.boolean().meta({
      description: "Whether the caller can give (or still edit) their Rating now",
    }),
  })
  .meta({ id: "SaleRatings" });
export type SaleRatings = z.infer<typeof SaleRatingsSchema>;

export const SaleSchema = z
  .object({
    id: z.uuid(),
    auction: SaleAuctionSchema,
    amount: PesewasSchema.meta({ description: "The winning amount (the final Current Bid, or the Buy Now Price)" }),
    status: SaleStatusSchema,
    role: SaleRoleSchema.meta({ description: "The caller's side of the Sale" }),
    seller: SalePartySchema,
    winner: SalePartySchema,
    fellThrough: z
      .object({
        by: SaleRoleSchema.meta({ description: "Which party marked it Fell Through" }),
        reason: z.string(),
      })
      .nullable()
      .meta({ description: "Set when the Sale Fell Through" }),
    createdAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable().meta({ description: "When it became Completed or Fell Through" }),
    ratings: SaleRatingsSchema.meta({ description: "The two parties' Ratings of each other, once Completed" }),
  })
  .meta({ id: "Sale" });
export type Sale = z.infer<typeof SaleSchema>;

export const SaleListSchema = z
  .object({ items: z.array(SaleSchema).meta({ description: "Newest first" }) })
  .meta({ id: "SaleList" });
export type SaleList = z.infer<typeof SaleListSchema>;

export const SALE_REASON_MAX_LENGTH = 500;

export const MarkFellThroughRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, "Say why the Sale fell through")
      .max(SALE_REASON_MAX_LENGTH, `Use at most ${SALE_REASON_MAX_LENGTH} characters`)
      .meta({ example: "The buyer did not come to collect the car." }),
  })
  .strict()
  .meta({ id: "MarkFellThroughRequest" });
export type MarkFellThroughRequest = z.input<typeof MarkFellThroughRequestSchema>;

export const SaleIdParamsSchema = z.object({ id: z.uuid().meta({ description: "Sale id" }) });

/** Sale error codes. */
export const SaleErrorCode = {
  /** 404: no such Sale, or the caller is not one of its two parties. */
  NotFound: "SALE_NOT_FOUND",
  /** 409: the Sale is already Completed or Fell Through; both are final. */
  Resolved: "SALE_RESOLVED",
} as const;
export type SaleErrorCode = (typeof SaleErrorCode)[keyof typeof SaleErrorCode];

const saleResponses = {
  ...protectedResponses,
  404: jsonContent(ErrorResponseSchema, `${SaleErrorCode.NotFound}: no such Sale, or the caller is not a party to it`),
};

export function registerSalePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/sales",
    operationId: "listSales",
    tags: ["Sales"],
    summary: "My Sales",
    description: "Every Sale the caller is a party to, as Seller or Winner, newest first.",
    security: bearerSecurity,
    responses: { 200: jsonContent(SaleListSchema, "The caller's Sales"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/sales/{id}",
    operationId: "getSale",
    tags: ["Sales"],
    summary: "A Sale",
    description: "Only its two parties can read it; they see each other's phone number.",
    security: bearerSecurity,
    request: { params: SaleIdParamsSchema },
    responses: { 200: jsonContent(SaleSchema, "The Sale"), ...saleResponses },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/sales/{id}/confirm",
    operationId: "confirmSale",
    tags: ["Sales"],
    summary: "Confirm the Sale went through",
    description:
      "Records the caller's confirmation. Once both parties have confirmed, the Sale is Completed. Confirming " +
      "twice changes nothing.",
    security: bearerSecurity,
    request: { params: SaleIdParamsSchema },
    responses: {
      200: jsonContent(SaleSchema, "The Sale after the confirmation"),
      ...saleResponses,
      409: jsonContent(ErrorResponseSchema, `${SaleErrorCode.Resolved}: already Completed or Fell Through`),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/sales/{id}/fell-through",
    operationId: "markSaleFellThrough",
    tags: ["Sales"],
    summary: "Mark the Sale Fell Through",
    description: "Either party may, with a reason, while the Sale is unresolved (even after confirming). Final.",
    security: bearerSecurity,
    request: {
      params: SaleIdParamsSchema,
      body: { content: { "application/json": { schema: MarkFellThroughRequestSchema } } },
    },
    responses: {
      200: jsonContent(SaleSchema, "The Sale, now Fell Through"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...saleResponses,
      409: jsonContent(ErrorResponseSchema, `${SaleErrorCode.Resolved}: already Completed or Fell Through`),
    },
  });
}
