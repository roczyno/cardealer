import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { LocationSchema } from "./locations.ts";
import { PhotoIdsSchema, PhotoSchema } from "./photos.ts";
import { PlanLimitReachedErrorSchema } from "./plans.ts";
import { ReputationSchema } from "./reputation.ts";
import { bearerSecurity, protectedResponses, verifiedOnlyResponses } from "./sessions.ts";

export const TransmissionSchema = z.enum(["AUTOMATIC", "MANUAL", "CVT"]).meta({ id: "Transmission" });
export type Transmission = z.infer<typeof TransmissionSchema>;

export const FuelTypeSchema = z.enum(["PETROL", "DIESEL", "HYBRID", "ELECTRIC", "LPG"]).meta({ id: "FuelType" });
export type FuelType = z.infer<typeof FuelTypeSchema>;

export const BodyTypeSchema = z
  .enum(["SEDAN", "HATCHBACK", "SUV", "PICKUP", "VAN", "MINIBUS", "COUPE", "CONVERTIBLE", "WAGON", "TRUCK"])
  .meta({ id: "BodyType" });
export type BodyType = z.infer<typeof BodyTypeSchema>;

/** The condition checklist: known issues a Seller ticks. Anything else goes in the condition notes. */
export const ConditionIssueSchema = z
  .enum([
    "ACCIDENT_DAMAGE",
    "FLOOD_DAMAGE",
    "ENGINE_PROBLEMS",
    "TRANSMISSION_PROBLEMS",
    "ELECTRICAL_PROBLEMS",
    "SUSPENSION_PROBLEMS",
    "BRAKE_PROBLEMS",
    "AIR_CONDITIONING_FAULTY",
    "WARNING_LIGHTS_ON",
    "RUST",
    "PAINT_DAMAGE",
    "INTERIOR_DAMAGE",
    "TYRES_WORN",
  ])
  .meta({ id: "ConditionIssue" });
export type ConditionIssue = z.infer<typeof ConditionIssueSchema>;

/**
 * Scheduled until its start time, Active until its end time, then Closed. Removed: taken down by an
 * Admin (or because its Seller was suspended), with no Winner and no Sale; hidden from every public list.
 */
export const AuctionStatusSchema = z.enum(["SCHEDULED", "ACTIVE", "CLOSED", "REMOVED"]).meta({ id: "AuctionStatus" });
export type AuctionStatus = z.infer<typeof AuctionStatusSchema>;

/** The statuses public lists show and filter on: Removed Auctions never appear in them. */
export const ListedAuctionStatusSchema = z.enum(["SCHEDULED", "ACTIVE", "CLOSED"]).meta({ id: "ListedAuctionStatus" });
export type ListedAuctionStatus = z.infer<typeof ListedAuctionStatusSchema>;

/** Why a Closed Auction closed: its end time passed, someone used Buy Now, or the Seller closed it before any Bid. */
export const AuctionCloseReasonSchema = z
  .enum(["END_TIME_PASSED", "BUY_NOW", "SELLER_CLOSED"])
  .meta({ id: "AuctionCloseReason" });
export type AuctionCloseReason = z.infer<typeof AuctionCloseReasonSchema>;

/** WINNER: the Auction has a Winner. UNSOLD: it closed with no Bids. */
export const AuctionOutcomeSchema = z.enum(["WINNER", "UNSOLD"]).meta({ id: "AuctionOutcome" });
export type AuctionOutcome = z.infer<typeof AuctionOutcomeSchema>;

/** The largest amount the platform accepts, in pesewas (GHS 10,000,000); amounts are stored as 32-bit integers. */
export const MAX_AMOUNT_PESEWAS = 1_000_000_000;

/** An amount of money in pesewas (GHS 1 = 100 pesewas). */
export const PesewasSchema = z
  .number()
  .int("Use whole pesewas")
  .positive("Enter an amount above zero")
  .max(MAX_AMOUNT_PESEWAS, "Enter at most GHS 10,000,000")
  .meta({ description: "Amount in pesewas (GHS 1 = 100 pesewas)", example: 5_000_000 });

const text = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, min === 1 ? `Enter the ${label}` : `Use at least ${min} characters for the ${label}`)
    .max(max, `Use at most ${max} characters for the ${label}`);

/** 17 characters, digits and capital letters except I, O and Q (ISO 3779). */
const VinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-HJ-NPR-Z0-9]{17}$/, "Enter the 17-character VIN"))
  .meta({ example: "2T1BURHE5JC012345" });

export const VehicleInputSchema = z
  .object({
    make: text("make", 1, 60).meta({ example: "Toyota" }),
    model: text("model", 1, 60).meta({ example: "Corolla" }),
    year: z.number().int().min(1950, "Enter a year from 1950").meta({
      description: "Model year; at most next year (checked against the server's clock)",
      example: 2018,
    }),
    mileageKm: z.number().int("Use whole kilometres").min(0).max(2_000_000).meta({ example: 84_000 }),
    engineSizeCc: z
      .number()
      .int()
      .min(50, "Enter the engine size in cc")
      .max(10_000, "Enter the engine size in cc")
      .nullish()
      .meta({ description: "Engine displacement in cc. Required unless the fuel type is ELECTRIC.", example: 1800 }),
    colour: text("colour", 1, 40).meta({ example: "Silver" }),
    transmission: TransmissionSchema,
    fuelType: FuelTypeSchema,
    bodyType: BodyTypeSchema,
    conditionIssues: z
      .array(ConditionIssueSchema)
      .default([])
      .transform((issues) => [...new Set(issues)])
      .meta({ description: "Known issues from the checklist; empty when there are none" }),
    conditionNotes: text("condition notes", 0, 2000)
      .nullish()
      .transform((notes) => notes || null),
    description: text("description", 20, 5000),
    vin: z
      .union([VinSchema, z.literal("").transform(() => null)])
      .nullish()
      .transform((vin) => vin ?? null),
  })
  .superRefine((vehicle, ctx) => {
    if (vehicle.fuelType !== "ELECTRIC" && (vehicle.engineSizeCc === null || vehicle.engineSizeCc === undefined)) {
      ctx.addIssue({ code: "custom", path: ["engineSizeCc"], message: "Enter the engine size in cc" });
    }
  })
  .meta({ id: "VehicleInput" });

export const CreateAuctionRequestSchema = z
  .object({
    title: text("title", 5, 120).meta({ example: "2018 Toyota Corolla LE, one owner" }),
    vehicle: VehicleInputSchema,
    location: LocationSchema,
    photoIds: PhotoIdsSchema,
    startingBid: PesewasSchema,
    buyNowPrice: PesewasSchema.nullish()
      .transform((price) => price ?? null)
      .meta({ description: "Optional; must be above the Starting Bid" }),
    startsAt: z.iso
      .datetime({ offset: true })
      .nullish()
      .meta({
        description:
          "When bidding opens. Omit to start now (Active at once); a future instant makes the Auction Scheduled. " +
          "Can't be in the past.",
      }),
    endsAt: z.iso.datetime({ offset: true }).meta({
      description: "When bidding closes. After the start, within the configured duration limits (default 1 hour to 30 days).",
    }),
  })
  .superRefine(({ startingBid, buyNowPrice }, ctx) => {
    if (buyNowPrice !== null && buyNowPrice <= startingBid) {
      ctx.addIssue({ code: "custom", path: ["buyNowPrice"], message: "Set the Buy Now Price above the Starting Bid" });
    }
  })
  .meta({ id: "CreateAuctionRequest" });
export type CreateAuctionRequest = z.input<typeof CreateAuctionRequestSchema>;
export type CreateAuctionInput = z.output<typeof CreateAuctionRequestSchema>;

export const VehicleSchema = z
  .object({
    make: z.string(),
    model: z.string(),
    year: z.number().int(),
    mileageKm: z.number().int(),
    engineSizeCc: z.number().int().nullable(),
    colour: z.string(),
    transmission: TransmissionSchema,
    fuelType: FuelTypeSchema,
    bodyType: BodyTypeSchema,
    conditionIssues: z.array(ConditionIssueSchema),
    conditionNotes: z.string().nullable(),
    description: z.string(),
    vin: z.string().nullable(),
  })
  .meta({ id: "Vehicle" });
export type Vehicle = z.infer<typeof VehicleSchema>;

/** Another user as everyone may see them: never their email or full surname. */
export const PublicUserSchema = z
  .object({
    id: z.uuid(),
    displayName: z.string().meta({ description: "First name and last initial", example: "Ama M." }),
  })
  .meta({ id: "PublicUser" });
export type PublicUser = z.infer<typeof PublicUserSchema>;

/** The Seller as an Auction shows them (the Seller card): who they are and their Reputation. */
export const AuctionSellerSchema = PublicUserSchema.extend({ reputation: ReputationSchema })
  .meta({ id: "AuctionSeller" });
export type AuctionSeller = z.infer<typeof AuctionSellerSchema>;

export const AuctionSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    status: AuctionStatusSchema.meta({
      description: "Computed at read time from the clock: Active from `startsAt`, Closed from `endsAt` or once closed early",
    }),
    vehicle: VehicleSchema,
    location: LocationSchema,
    photos: z.array(PhotoSchema).meta({ description: "In display order; the first is the Cover Photo" }),
    startingBid: PesewasSchema,
    buyNowPrice: PesewasSchema.nullable(),
    currentBid: PesewasSchema.nullable().meta({ description: "The highest Bid so far; null before the first Bid" }),
    bidCount: z.number().int().min(0),
    minimumBid: PesewasSchema.meta({
      description: "The lowest amount the next Bid may be: the Starting Bid, or the Current Bid plus the Minimum Increment",
    }),
    buyNowAvailable: z.boolean().meta({
      description: "Whether Buy Now can be used now: Active, with a Buy Now Price above the Current Bid",
    }),
    seller: AuctionSellerSchema,
    featured: z.boolean().meta({
      description:
        "Whether the Auction is Featured now: Active while its Seller is on Premium. Ends when the Auction " +
        "closes or the Seller's Premium lapses.",
    }),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime().meta({ description: "Can move later through Extensions" }),
    closedAt: z.iso.datetime().nullable().meta({ description: "When the Auction was finalised as Closed" }),
    closeReason: AuctionCloseReasonSchema.nullable(),
    outcome: AuctionOutcomeSchema.nullable().meta({ description: "Set once the Auction is finalised as Closed" }),
    removal: z
      .object({
        removedAt: z.iso.datetime(),
        reason: z.string().meta({ description: "Why CarDealer removed it, as its Seller and Bidders were told" }),
      })
      .nullable()
      .meta({ description: "Set when the Auction is Removed" }),
    timeLeft: z.number().int().min(0).meta({
      description: "Milliseconds until `endsAt` at `serverTime`; 0 once Closed",
      example: 86_400_000,
    }),
    serverTime: z.iso.datetime().meta({ description: "The server's clock when this was read, to correct countdowns" }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "Auction" });
export type Auction = z.infer<typeof AuctionSchema>;

/** Auction error codes. Validation problems (including timing) are VALIDATION_FAILED with per-field details. */
export const AuctionErrorCode = {
  NotFound: "AUCTION_NOT_FOUND",
  /** Only the Seller can close or delete their Auction. */
  NotSeller: "NOT_SELLER",
  /** It has a Bid (or a Winner): it now runs to its end time. */
  HasBids: "AUCTION_HAS_BIDS",
  /** It is already Closed (or past its end time). */
  Closed: "AUCTION_CLOSED",
  /** CarDealer removed it: nothing more can be done with it. */
  Removed: "AUCTION_REMOVED",
  /** Other users have a Conversation or an open Report about it, so it can only be closed, not deleted. */
  NotDeletable: "AUCTION_NOT_DELETABLE",
} as const;
export type AuctionErrorCode = (typeof AuctionErrorCode)[keyof typeof AuctionErrorCode];

export const AuctionIdParamsSchema = z.object({ id: z.uuid().meta({ description: "Auction id" }) });

export function registerAuctionPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions",
    operationId: "createAuction",
    tags: ["Auctions"],
    summary: "Create an Auction for one Vehicle",
    description:
      "Only Verified Users can sell. With no `startsAt` the Auction is Active at once; a future `startsAt` " +
      "makes it Scheduled. Timing problems (start in the past, end not after start, duration outside the limits, " +
      "year in the future) are VALIDATION_FAILED with details naming the field, as are photos that are not the " +
      "Seller's own finished, unused uploads from the last 24 hours (`photoIds.<index>`). The Seller's Plan limits " +
      "how many of their Auctions can be Scheduled or Active at once (Free 1, Standard 5, Premium unlimited): " +
      "PLAN_LIMIT_REACHED.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: CreateAuctionRequestSchema } } } },
    responses: {
      201: {
        ...jsonContent(AuctionSchema, "Created"),
        headers: z.object({ Location: z.string().meta({ description: "URL of the new Auction" }) }),
      },
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...verifiedOnlyResponses,
      403: jsonContent(
        z.union([ErrorResponseSchema, PlanLimitReachedErrorSchema]),
        "EMAIL_NOT_VERIFIED: only Verified Users can sell; or PLAN_LIMIT_REACHED: the Seller already has as many " +
          "Scheduled or Active Auctions as their Plan allows (details say the limit and which Plans allow more)",
      ),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/auctions/{id}",
    operationId: "getAuction",
    tags: ["Auctions"],
    summary: "Read an Auction",
    description: "Public. `status` and `timeLeft` are computed from the server's clock on every read.",
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(AuctionSchema, "The Auction"),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/close",
    operationId: "closeAuction",
    tags: ["Auctions"],
    summary: "Close an Auction early, as Unsold",
    description: "Only the Seller, and only before the first Bid. Works on Scheduled and Active Auctions.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(AuctionSchema, "Closed, Unsold"),
      ...protectedResponses,
      403: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotSeller),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, `${AuctionErrorCode.HasBids} or ${AuctionErrorCode.Closed}`),
    },
  });

  registry.registerPath({
    method: "delete",
    path: "/api/v1/auctions/{id}",
    operationId: "deleteAuction",
    tags: ["Auctions"],
    summary: "Delete an Auction",
    description:
      "Only the Seller, and only while it has no Bids and no Winner. An Auction someone has a Conversation about, " +
      "or with a Report waiting for an Admin, can't be deleted (AUCTION_NOT_DELETABLE): close it instead.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      204: { description: "Deleted" },
      ...protectedResponses,
      403: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotSeller),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(
        ErrorResponseSchema,
        `${AuctionErrorCode.HasBids}, ${AuctionErrorCode.Removed} or ${AuctionErrorCode.NotDeletable}`,
      ),
    },
  });
}
