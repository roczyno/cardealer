import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses } from "./sessions.ts";

// Notifications (spec 3.3): the in-app notification centre, pushed live to the user's own room
// (`user:<id>`, see realtime.ts), with email copies the user can switch off per type.

/** What a notification is about. Email preferences are per type. */
export const NotificationTypeSchema = z
  .enum([
    "OUTBID",
    "WATCHED_AUCTION_ENDING",
    "WATCHED_AUCTION_CLOSED",
    "AUCTION_WON",
    "AUCTION_CLOSED",
    "NEW_MESSAGE",
    "SALE_UPDATE",
    "RATING_RECEIVED",
    "AUCTION_REMOVED",
    "BIDS_VOIDED",
    "PLAN_EXPIRING",
    "PLAN_LAPSED",
  ])
  .meta({
    id: "NotificationType",
    description:
      "OUTBID: you were outbid. WATCHED_AUCTION_ENDING / WATCHED_AUCTION_CLOSED: an Auction on your Watchlist ends in " +
      "1 hour / closed. AUCTION_WON: you won. AUCTION_CLOSED: your Auction sold, or went Unsold. NEW_MESSAGE: a new " +
      "message. SALE_UPDATE: a Sale changed state or needs your action. RATING_RECEIVED: someone rated you. " +
      "AUCTION_REMOVED: CarDealer removed an Auction you sell or bid on. BIDS_VOIDED: a suspended Bidder's Bids on an " +
      "Auction you sell or bid on were voided and the Current Bid changed. " +
      "PLAN_EXPIRING: your paid Plan ends in 3 days. PLAN_LAPSED: your paid Plan ended (you are back on Free).",
  });
export type NotificationType = z.infer<typeof NotificationTypeSchema>;
export const NOTIFICATION_TYPES = NotificationTypeSchema.options;

export const NotificationSchema = z
  .object({
    id: z.uuid(),
    type: NotificationTypeSchema,
    title: z.string().meta({ example: "You were outbid on 2018 Toyota Corolla LE" }),
    body: z.string().meta({ example: "The Current Bid is now GHS 51,000.00." }),
    link: z.string().meta({ description: "Where it leads in the web app (a path)", example: "/auctions/0196e5a0-..." }),
    count: z
      .number()
      .int()
      .min(1)
      .meta({ description: "How many events it stands for: repeats within a short window are merged into one" }),
    readAt: z.iso.datetime().nullable().meta({ description: "When the user marked it read; null while unread" }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().meta({ description: "The latest event merged into it (the list is in this order)" }),
  })
  .meta({ id: "Notification" });
export type Notification = z.infer<typeof NotificationSchema>;

export const NOTIFICATION_PAGE_SIZE = 20;

export const NotificationListQuerySchema = z.object({
  before: z.uuid().optional().meta({ description: "A notification id: return the ones after it in the list (older)" }),
  limit: z.coerce.number().int().min(1).max(50).default(NOTIFICATION_PAGE_SIZE),
});

export const NotificationListSchema = z
  .object({
    items: z.array(NotificationSchema).meta({ description: "Latest event first" }),
    hasMore: z.boolean().meta({ description: "Whether older ones exist (pass the last item's id as `before`)" }),
    unreadCount: z.number().int().min(0),
  })
  .meta({ id: "NotificationList" });
export type NotificationList = z.infer<typeof NotificationListSchema>;

export const NotificationUnreadCountSchema = z
  .object({ unreadCount: z.number().int().min(0) })
  .meta({ id: "NotificationUnreadCount" });
export type NotificationUnreadCount = z.infer<typeof NotificationUnreadCountSchema>;

/** Whether a notification type is also sent by email. */
export const NotificationPreferenceSchema = z
  .object({ type: NotificationTypeSchema, email: z.boolean() })
  .meta({ id: "NotificationPreference" });
export type NotificationPreference = z.infer<typeof NotificationPreferenceSchema>;

export const NotificationPreferencesSchema = z
  .object({
    preferences: z.array(NotificationPreferenceSchema).meta({ description: "One per notification type; email is on by default" }),
  })
  .meta({ id: "NotificationPreferences" });
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

export const UpdateNotificationPreferencesRequestSchema = z
  .object({
    preferences: z
      .array(NotificationPreferenceSchema)
      .min(1)
      .refine((items) => new Set(items.map((item) => item.type)).size === items.length, "List each type at most once")
      .meta({ description: "The types to change; others keep their setting" }),
  })
  .strict()
  .meta({ id: "UpdateNotificationPreferencesRequest" });
export type UpdateNotificationPreferencesRequest = z.input<typeof UpdateNotificationPreferencesRequestSchema>;

export const NotificationIdParamsSchema = z.object({ id: z.uuid().meta({ description: "Notification id" }) });

/** Notification error codes. */
export const NotificationErrorCode = {
  /** 404: no such notification, or it is someone else's. */
  NotFound: "NOTIFICATION_NOT_FOUND",
} as const;
export type NotificationErrorCode = (typeof NotificationErrorCode)[keyof typeof NotificationErrorCode];

export function registerNotificationPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/notifications",
    operationId: "listNotifications",
    tags: ["Notifications"],
    summary: "My notifications",
    description: "The notification centre: latest event first, a page at a time, with the unread count.",
    security: bearerSecurity,
    request: { query: NotificationListQuerySchema },
    responses: {
      200: jsonContent(NotificationListSchema, "A page of notifications"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...protectedResponses,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/notifications/unread-count",
    operationId: "getNotificationUnreadCount",
    tags: ["Notifications"],
    summary: "Unread notifications",
    security: bearerSecurity,
    responses: { 200: jsonContent(NotificationUnreadCountSchema, "How many are unread"), ...protectedResponses },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/notifications/{id}/read",
    operationId: "markNotificationRead",
    tags: ["Notifications"],
    summary: "Mark a notification read",
    description: "Marking it again changes nothing.",
    security: bearerSecurity,
    request: { params: NotificationIdParamsSchema },
    responses: {
      200: jsonContent(NotificationSchema, "The notification, read"),
      ...protectedResponses,
      404: jsonContent(ErrorResponseSchema, `${NotificationErrorCode.NotFound}: no such notification, or not the caller's`),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/notifications/read-all",
    operationId: "markAllNotificationsRead",
    tags: ["Notifications"],
    summary: "Mark every notification read",
    security: bearerSecurity,
    responses: { 200: jsonContent(NotificationUnreadCountSchema, "Nothing is unread any more"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/notifications/preferences",
    operationId: "getNotificationPreferences",
    tags: ["Notifications"],
    summary: "Email preferences",
    description: "Whether each notification type is also sent by email. Every type always appears in the notification centre.",
    security: bearerSecurity,
    responses: { 200: jsonContent(NotificationPreferencesSchema, "One entry per type"), ...protectedResponses },
  });

  registry.registerPath({
    method: "patch",
    path: "/api/v1/notifications/preferences",
    operationId: "updateNotificationPreferences",
    tags: ["Notifications"],
    summary: "Switch email on or off per type",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: UpdateNotificationPreferencesRequestSchema } } } },
    responses: {
      200: jsonContent(NotificationPreferencesSchema, "Every type's setting after the change"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...protectedResponses,
    },
  });
}
