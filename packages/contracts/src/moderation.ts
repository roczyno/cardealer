import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionErrorCode, AuctionIdParamsSchema, AuctionStatusSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { MAX_PAGE_SIZE } from "./browse.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { adminOnlyResponses, bearerSecurity, protectedResponses } from "./sessions.ts";

// Moderation (spec 6.1): users Report Auctions; Admins work through the Reports queue, remove Auctions,
// suspend and unsuspend users. Every admin action is written to the audit log. Every /admin route is
// Admins only (403 FORBIDDEN for anyone else).

// ---------------------------------------------------------------------------------------------------
// Reports (any signed-in user)
// ---------------------------------------------------------------------------------------------------

export const ReportCategorySchema = z
  .enum([
    "FRAUD_OR_SCAM",
    "MISLEADING_DESCRIPTION",
    "STOLEN_OR_PROHIBITED_VEHICLE",
    "DUPLICATE_LISTING",
    "OFFENSIVE_CONTENT",
    "OTHER",
  ])
  .meta({ id: "ReportCategory", description: "Why the Auction is being reported" });
export type ReportCategory = z.infer<typeof ReportCategorySchema>;
export const REPORT_CATEGORIES = ReportCategorySchema.options;

/** OPEN in the Admin queue; DISMISSED by an Admin; AUCTION_REMOVED when an Admin removed the Auction. */
export const ReportStatusSchema = z.enum(["OPEN", "DISMISSED", "AUCTION_REMOVED"]).meta({ id: "ReportStatus" });
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

export const REPORT_DETAILS_MAX = 1000;

export const CreateReportRequestSchema = z
  .strictObject({
    category: ReportCategorySchema,
    details: z
      .string()
      .trim()
      .min(1, "Tell us what is wrong with this Auction")
      .max(REPORT_DETAILS_MAX, `Use at most ${REPORT_DETAILS_MAX} characters`),
  })
  .meta({ id: "CreateReportRequest" });
export type CreateReportRequest = z.infer<typeof CreateReportRequestSchema>;

/** The reporter's own view of their Report. */
export const ReportSchema = z
  .object({
    id: z.uuid(),
    auctionId: z.uuid(),
    category: ReportCategorySchema,
    details: z.string(),
    status: ReportStatusSchema,
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "Report" });
export type Report = z.infer<typeof ReportSchema>;

export const ModerationErrorCode = {
  /** The caller already reported this Auction (one Report per user per Auction). */
  AlreadyReported: "ALREADY_REPORTED",
  /** Sellers can't report their own Auction. */
  OwnAuction: "OWN_AUCTION",
  NotFound: "REPORT_NOT_FOUND",
  /** The Report was already dismissed, or its Auction removed. */
  ReportResolved: "REPORT_RESOLVED",
  UserNotFound: "USER_NOT_FOUND",
  /** Admins can't be suspended (an Admin can't suspend themselves or another Admin). */
  CannotSuspendAdmin: "CANNOT_SUSPEND_ADMIN",
  AlreadySuspended: "USER_SUSPENDED",
  NotSuspended: "USER_NOT_SUSPENDED",
} as const;
export type ModerationErrorCode = (typeof ModerationErrorCode)[keyof typeof ModerationErrorCode];

// ---------------------------------------------------------------------------------------------------
// Admin views
// ---------------------------------------------------------------------------------------------------

const pageQuery = {
  page: z.number().int().min(1).default(1).meta({ description: "1-based page number" }),
  pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
};
const pageFields = {
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
};

/** A user as Admins see them in lists: full name and email. */
export const AdminUserRefSchema = z
  .object({ id: z.uuid(), name: z.string(), email: z.string() })
  .meta({ id: "AdminUserRef" });
export type AdminUserRef = z.infer<typeof AdminUserRefSchema>;

export const AdminAuctionSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    status: AuctionStatusSchema,
    seller: AdminUserRefSchema,
    startingBid: PesewasSchema,
    currentBid: PesewasSchema.nullable(),
    bidCount: z.number().int().min(0),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
    openReportCount: z.number().int().min(0),
    removedAt: z.iso.datetime().nullable(),
    removalReason: z.string().nullable(),
  })
  .meta({ id: "AdminAuction" });
export type AdminAuction = z.infer<typeof AdminAuctionSchema>;

export const AdminReportSchema = z
  .object({
    id: z.uuid(),
    category: ReportCategorySchema,
    details: z.string(),
    status: ReportStatusSchema,
    reporter: AdminUserRefSchema,
    auction: AdminAuctionSchema,
    createdAt: z.iso.datetime(),
    resolvedAt: z.iso.datetime().nullable(),
    resolvedBy: AdminUserRefSchema.nullable(),
    resolutionNote: z.string().nullable().meta({ description: "The Admin's note when dismissing, or the removal reason" }),
  })
  .meta({ id: "AdminReport" });
export type AdminReport = z.infer<typeof AdminReportSchema>;

export const AdminReportsQuerySchema = z.object({
  status: ReportStatusSchema.default("OPEN").meta({ description: "OPEN (default): the queue, oldest first" }),
  ...pageQuery,
});
export type AdminReportsQuery = z.input<typeof AdminReportsQuerySchema>;

export const AdminReportPageSchema = z
  .object({
    items: z.array(AdminReportSchema).meta({ description: "OPEN: oldest first. Resolved: most recently resolved first." }),
    ...pageFields,
  })
  .meta({ id: "AdminReportPage" });
export type AdminReportPage = z.infer<typeof AdminReportPageSchema>;

export const ModerationNoteSchema = z.string().trim().min(1).max(500);

export const DismissReportRequestSchema = z
  .strictObject({ note: ModerationNoteSchema.optional().meta({ description: "Why it was dismissed (Admins only)" }) })
  .meta({ id: "DismissReportRequest" });
export type DismissReportRequest = z.infer<typeof DismissReportRequestSchema>;

export const RemoveAuctionRequestSchema = z
  .strictObject({
    reason: ModerationNoteSchema.meta({
      description: "Why it is removed. The Seller and every Bidder are told this.",
      example: "The photos are of a different car.",
    }),
  })
  .meta({ id: "RemoveAuctionRequest" });
export type RemoveAuctionRequest = z.infer<typeof RemoveAuctionRequestSchema>;

export const AdminAuctionsQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional().meta({ description: "Words in the title, make or model, or the Seller's email" }),
  status: AuctionStatusSchema.optional().meta({ description: "Status now (Removed included). Omit for every status." }),
  reported: z.boolean().optional().meta({ description: "true: only Auctions with an open Report" }),
  ...pageQuery,
});
export type AdminAuctionsQuery = z.input<typeof AdminAuctionsQuerySchema>;

export const AdminAuctionPageSchema = z
  .object({ items: z.array(AdminAuctionSchema).meta({ description: "Newest first" }), ...pageFields })
  .meta({ id: "AdminAuctionPage" });
export type AdminAuctionPage = z.infer<typeof AdminAuctionPageSchema>;

export const AdminUserSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    isAdmin: z.boolean(),
    verified: z.boolean(),
    suspendedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "AdminUser" });
export type AdminUser = z.infer<typeof AdminUserSchema>;

export const AdminUsersQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional().meta({ description: "Part of the email or name" }),
  suspended: z.boolean().optional().meta({ description: "true: only suspended users; false: only users not suspended" }),
  ...pageQuery,
});
export type AdminUsersQuery = z.input<typeof AdminUsersQuerySchema>;

export const AdminUserPageSchema = z
  .object({ items: z.array(AdminUserSchema).meta({ description: "Newest first" }), ...pageFields })
  .meta({ id: "AdminUserPage" });
export type AdminUserPage = z.infer<typeof AdminUserPageSchema>;

export const AdminUserDetailSchema = AdminUserSchema.extend({
  phone: z.string().nullable(),
  suspensionReason: z.string().nullable(),
  auctions: z.array(AdminAuctionSchema).meta({ description: "Their latest Auctions as Seller, newest first (up to 20)" }),
  auctionCount: z.number().int().min(0),
  bidCount: z.number().int().min(0).meta({ description: "Bids they placed, voided ones included" }),
  voidedBidCount: z.number().int().min(0),
  reportsMade: z.number().int().min(0),
  openReportsAgainst: z.number().int().min(0).meta({ description: "Open Reports on their Auctions" }),
}).meta({ id: "AdminUserDetail" });
export type AdminUserDetail = z.infer<typeof AdminUserDetailSchema>;

export const SuspendUserRequestSchema = z
  .strictObject({ reason: ModerationNoteSchema.meta({ description: "Why (Admins only)", example: "Shill bidding" }) })
  .meta({ id: "SuspendUserRequest" });
export type SuspendUserRequest = z.infer<typeof SuspendUserRequestSchema>;

export const AdminActionSchema = z
  .enum(["REPORT_DISMISSED", "AUCTION_REMOVED", "USER_SUSPENDED", "USER_UNSUSPENDED"])
  .meta({ id: "AdminAction" });
export type AdminAction = z.infer<typeof AdminActionSchema>;

export const AuditTargetTypeSchema = z.enum(["AUCTION", "USER", "REPORT"]).meta({ id: "AuditTargetType" });
export type AuditTargetType = z.infer<typeof AuditTargetTypeSchema>;

export const AuditLogEntrySchema = z
  .object({
    id: z.uuid(),
    action: AdminActionSchema,
    admin: AdminUserRefSchema,
    target: z.object({
      type: AuditTargetTypeSchema,
      id: z.uuid(),
      label: z.string().meta({ description: "The Auction's title or the user's email at the time" }),
    }),
    reason: z.string().nullable(),
    details: z.record(z.string(), z.unknown()).meta({
      description: "Consequences, e.g. `removedAuctionIds`, `voidedBidCount`, `recomputedAuctionIds`, `resolvedReportIds`",
    }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "AuditLogEntry" });
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const AuditLogQuerySchema = z.object({
  action: AdminActionSchema.optional(),
  targetId: z.uuid().optional().meta({ description: "Only entries about this Auction, user or Report" }),
  ...pageQuery,
});
export type AuditLogQuery = z.input<typeof AuditLogQuerySchema>;

export const AuditLogPageSchema = z
  .object({ items: z.array(AuditLogEntrySchema).meta({ description: "Newest first" }), ...pageFields })
  .meta({ id: "AuditLogPage" });
export type AuditLogPage = z.infer<typeof AuditLogPageSchema>;

const IdParamsSchema = z.object({ id: z.uuid() });

// ---------------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------------

export function registerModerationPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/reports",
    operationId: "reportAuction",
    tags: ["Moderation"],
    summary: "Report an Auction",
    description:
      "Any signed-in user except the Seller, once per Auction. The Report goes to the Admins' queue. Removed Auctions " +
      "can't be reported.",
    security: bearerSecurity,
    request: {
      params: AuctionIdParamsSchema,
      body: { content: { "application/json": { schema: CreateReportRequestSchema } } },
    },
    responses: {
      201: jsonContent(ReportSchema, "Reported"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...protectedResponses,
      403: jsonContent(ErrorResponseSchema, `${ModerationErrorCode.OwnAuction}: the caller is the Seller`),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, `${ModerationErrorCode.AlreadyReported} or ${AuctionErrorCode.Removed}`),
      429: jsonContent(ErrorResponseSchema, "RATE_LIMITED"),
    },
  });

  const admin = (path: string) => `/api/v1/admin${path}`;
  const tags = ["Admin"];

  registry.registerPath({
    method: "get",
    path: admin("/reports"),
    operationId: "adminListReports",
    tags,
    summary: "The Reports queue",
    security: bearerSecurity,
    request: { query: AdminReportsQuerySchema },
    responses: {
      200: jsonContent(AdminReportPageSchema, "A page of Reports"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
    },
  });

  registry.registerPath({
    method: "post",
    path: admin("/reports/{id}/dismiss"),
    operationId: "adminDismissReport",
    tags,
    summary: "Dismiss a Report",
    description: "The Auction stays up. Written to the audit log.",
    security: bearerSecurity,
    request: { params: IdParamsSchema, body: { content: { "application/json": { schema: DismissReportRequestSchema } } } },
    responses: {
      200: jsonContent(AdminReportSchema, "Dismissed"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
      404: jsonContent(ErrorResponseSchema, ModerationErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, ModerationErrorCode.ReportResolved),
    },
  });

  registry.registerPath({
    method: "get",
    path: admin("/auctions"),
    operationId: "adminListAuctions",
    tags,
    summary: "Auctions for moderation (Removed included)",
    security: bearerSecurity,
    request: { query: AdminAuctionsQuerySchema },
    responses: {
      200: jsonContent(AdminAuctionPageSchema, "A page of Auctions"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
    },
  });

  registry.registerPath({
    method: "post",
    path: admin("/auctions/{id}/remove"),
    operationId: "adminRemoveAuction",
    tags,
    summary: "Remove an Auction",
    description:
      "Only a Scheduled or Active Auction. It becomes Removed: no Winner, no Sale, hidden from every public list. Its " +
      "Seller and Bidders are notified with the reason, its open Reports are resolved, and the action is written to " +
      "the audit log. Closed Auctions can't be removed (their Sale is between the parties).",
    security: bearerSecurity,
    request: { params: IdParamsSchema, body: { content: { "application/json": { schema: RemoveAuctionRequestSchema } } } },
    responses: {
      200: jsonContent(AdminAuctionSchema, "Removed"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, `${AuctionErrorCode.Closed} or ${AuctionErrorCode.Removed}`),
    },
  });

  registry.registerPath({
    method: "get",
    path: admin("/users"),
    operationId: "adminListUsers",
    tags,
    summary: "Search users",
    security: bearerSecurity,
    request: { query: AdminUsersQuerySchema },
    responses: {
      200: jsonContent(AdminUserPageSchema, "A page of users"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
    },
  });

  registry.registerPath({
    method: "get",
    path: admin("/users/{id}"),
    operationId: "adminGetUser",
    tags,
    summary: "A user's details",
    security: bearerSecurity,
    request: { params: IdParamsSchema },
    responses: {
      200: jsonContent(AdminUserDetailSchema, "The user"),
      ...adminOnlyResponses,
      404: jsonContent(ErrorResponseSchema, ModerationErrorCode.UserNotFound),
    },
  });

  registry.registerPath({
    method: "post",
    path: admin("/users/{id}/suspend"),
    operationId: "adminSuspendUser",
    tags,
    summary: "Suspend a user",
    description:
      "In one transaction: their sessions are revoked (and their sockets disconnected) and they can't log in; their " +
      "Scheduled and Active Auctions are Removed; their Bids on Active Auctions become Voided Bids, and each of those " +
      "Auctions' Current Bid falls back to the highest remaining valid Bid (the end time, including any Extension, is " +
      "kept). Everyone affected is notified. Written to the audit log.",
    security: bearerSecurity,
    request: { params: IdParamsSchema, body: { content: { "application/json": { schema: SuspendUserRequestSchema } } } },
    responses: {
      200: jsonContent(AdminUserDetailSchema, "Suspended"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
      404: jsonContent(ErrorResponseSchema, ModerationErrorCode.UserNotFound),
      409: jsonContent(ErrorResponseSchema, `${ModerationErrorCode.AlreadySuspended} or ${ModerationErrorCode.CannotSuspendAdmin}`),
    },
  });

  registry.registerPath({
    method: "post",
    path: admin("/users/{id}/unsuspend"),
    operationId: "adminUnsuspendUser",
    tags,
    summary: "Unsuspend a user",
    description: "Restores access only: removed Auctions and voided Bids stay as they are. Written to the audit log.",
    security: bearerSecurity,
    request: { params: IdParamsSchema },
    responses: {
      200: jsonContent(AdminUserDetailSchema, "Unsuspended"),
      ...adminOnlyResponses,
      404: jsonContent(ErrorResponseSchema, ModerationErrorCode.UserNotFound),
      409: jsonContent(ErrorResponseSchema, ModerationErrorCode.NotSuspended),
    },
  });

  registry.registerPath({
    method: "get",
    path: admin("/audit-log"),
    operationId: "adminAuditLog",
    tags,
    summary: "The audit log of admin actions",
    security: bearerSecurity,
    request: { query: AuditLogQuerySchema },
    responses: {
      200: jsonContent(AuditLogPageSchema, "A page of entries"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...adminOnlyResponses,
    },
  });
}
