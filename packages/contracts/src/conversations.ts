import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { AuctionErrorCode, AuctionIdParamsSchema, PublicUserSchema } from "./auctions.ts";
import { AuctionSummarySchema } from "./browse.ts";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses, verifiedOnlyResponses } from "./sessions.ts";

// Conversations (spec 3.2): private messages about one Auction between its Seller and one other user.
// Messages are sent through REST and pushed live to the `conversation:<id>` room (see realtime.ts).

/** The caller's side of a Conversation: the Auction's Seller, or the other user (who asked, or won). */
export const ConversationRoleSchema = z.enum(["SELLER", "ENQUIRER"]).meta({ id: "ConversationRole" });
export type ConversationRole = z.infer<typeof ConversationRoleSchema>;

export const ConversationAuctionSchema = AuctionSummarySchema.pick({ id: true, title: true, vehicle: true, coverPhoto: true }).meta({
  id: "ConversationAuction",
});
export type ConversationAuction = z.infer<typeof ConversationAuctionSchema>;

/** USER: written by a participant. SYSTEM: written by CarDealer (e.g. the Sale summary); it has no sender. */
export const MessageKindSchema = z.enum(["USER", "SYSTEM"]).meta({ id: "MessageKind" });
export type MessageKind = z.infer<typeof MessageKindSchema>;

export const MESSAGE_MAX_LENGTH = 2000;

export const MessageSchema = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    kind: MessageKindSchema,
    sender: PublicUserSchema.nullable().meta({ description: "Who wrote it; null for SYSTEM messages" }),
    body: z.string(),
    saleId: z.uuid().nullable().meta({ description: "The Sale a SYSTEM message is about, if any" }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "Message" });
export type Message = z.infer<typeof MessageSchema>;

/** Read state of one participant. */
export const ParticipantSchema = PublicUserSchema.extend({
  role: ConversationRoleSchema,
  lastReadAt: z.iso.datetime().nullable().meta({ description: "When they last read the Conversation; null if never" }),
}).meta({ id: "ConversationParticipant" });
export type ConversationParticipant = z.infer<typeof ParticipantSchema>;

export const ConversationSchema = z
  .object({
    id: z.uuid(),
    auction: ConversationAuctionSchema,
    role: ConversationRoleSchema.meta({ description: "The caller's side" }),
    seller: ParticipantSchema,
    enquirer: ParticipantSchema,
    otherParty: PublicUserSchema.meta({ description: "The participant who is not the caller" }),
    unreadCount: z.number().int().min(0).meta({ description: "Messages the caller has not read (never their own)" }),
    lastMessage: MessageSchema.nullable().meta({ description: "The latest message; null before the first" }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "Conversation" });
export type Conversation = z.infer<typeof ConversationSchema>;

/** One Auction's Conversations in the inbox (a Seller has one per user who wrote; anyone else has one). */
export const InboxGroupSchema = z
  .object({
    auction: ConversationAuctionSchema,
    unreadCount: z.number().int().min(0),
    conversations: z.array(ConversationSchema).meta({ description: "Latest message first" }),
  })
  .meta({ id: "InboxGroup" });
export type InboxGroup = z.infer<typeof InboxGroupSchema>;

export const InboxSchema = z
  .object({
    groups: z.array(InboxGroupSchema).meta({ description: "Grouped by Auction, the group with the latest message first" }),
    unreadTotal: z.number().int().min(0),
  })
  .meta({ id: "Inbox" });
export type Inbox = z.infer<typeof InboxSchema>;

export const InboxQuerySchema = z.object({
  auctionId: z.uuid().optional().meta({ description: "Only this Auction's Conversations" }),
});

export const UnreadCountSchema = z
  .object({ unreadTotal: z.number().int().min(0).meta({ description: "Unread messages across every Conversation" }) })
  .meta({ id: "UnreadCount" });
export type UnreadCount = z.infer<typeof UnreadCountSchema>;

export const MESSAGE_PAGE_SIZE = 50;

export const MessageListQuerySchema = z.object({
  before: z.uuid().optional().meta({ description: "A message id: return the messages sent before it (older page)" }),
  limit: z.coerce.number().int().min(1).max(100).default(MESSAGE_PAGE_SIZE),
});

export const MessageListSchema = z
  .object({
    items: z.array(MessageSchema).meta({ description: "Oldest first" }),
    hasMore: z.boolean().meta({ description: "Whether older messages exist (pass the first item's id as `before`)" }),
  })
  .meta({ id: "MessageList" });
export type MessageList = z.infer<typeof MessageListSchema>;

export const SendMessageRequestSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1, "Write a message")
      .max(MESSAGE_MAX_LENGTH, `Use at most ${MESSAGE_MAX_LENGTH} characters`)
      .meta({ example: "Is the price negotiable?" }),
  })
  .strict()
  .meta({ id: "SendMessageRequest", description: "The sender is always the signed-in user; it cannot be set." });
export type SendMessageRequest = z.input<typeof SendMessageRequestSchema>;

export const ConversationIdParamsSchema = z.object({ id: z.uuid().meta({ description: "Conversation id" }) });

/** Conversation error codes. */
export const ConversationErrorCode = {
  /** 404: no such Conversation, or the caller is not one of its two participants. */
  NotFound: "CONVERSATION_NOT_FOUND",
  /** 403: a Seller can't start a Conversation about their own Auction. */
  OwnAuction: "OWN_AUCTION",
  /** 409: the other participant (or the Seller you'd ask) deleted their account; the history stays readable. */
  ParticipantDeleted: "PARTICIPANT_DELETED",
} as const;
export type ConversationErrorCode = (typeof ConversationErrorCode)[keyof typeof ConversationErrorCode];

const conversationResponses = {
  ...protectedResponses,
  404: jsonContent(ErrorResponseSchema, `${ConversationErrorCode.NotFound}: no such Conversation, or the caller is not in it`),
};

export function registerConversationPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auctions/{id}/conversation",
    operationId: "startConversation",
    tags: ["Conversations"],
    summary: "Ask the Seller",
    description:
      "Opens the caller's Conversation with the Auction's Seller, or returns it if it already exists (one per Auction " +
      "per user). The Seller can't start one about their own Auction.",
    security: bearerSecurity,
    request: { params: AuctionIdParamsSchema },
    responses: {
      200: jsonContent(ConversationSchema, "The caller's existing Conversation about this Auction"),
      201: jsonContent(ConversationSchema, "A new Conversation"),
      ...verifiedOnlyResponses,
      403: jsonContent(ErrorResponseSchema, `EMAIL_NOT_VERIFIED, or ${ConversationErrorCode.OwnAuction}: the caller is the Seller`),
      404: jsonContent(ErrorResponseSchema, AuctionErrorCode.NotFound),
      409: jsonContent(ErrorResponseSchema, `${ConversationErrorCode.ParticipantDeleted}: the Seller deleted their account`),
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/conversations",
    operationId: "getInbox",
    tags: ["Conversations"],
    summary: "Inbox",
    description: "The caller's Conversations that have messages, grouped by Auction, with unread counts.",
    security: bearerSecurity,
    request: { query: InboxQuerySchema },
    responses: { 200: jsonContent(InboxSchema, "The inbox"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/conversations/unread-count",
    operationId: "getUnreadMessageCount",
    tags: ["Conversations"],
    summary: "Unread messages in total",
    security: bearerSecurity,
    responses: { 200: jsonContent(UnreadCountSchema, "Unread messages across every Conversation"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/conversations/{id}",
    operationId: "getConversation",
    tags: ["Conversations"],
    summary: "A Conversation",
    security: bearerSecurity,
    request: { params: ConversationIdParamsSchema },
    responses: { 200: jsonContent(ConversationSchema, "The Conversation"), ...conversationResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/conversations/{id}/messages",
    operationId: "listMessages",
    tags: ["Conversations"],
    summary: "Messages",
    description: "The latest messages (oldest first), or the page before `before`. Reading does not mark them read.",
    security: bearerSecurity,
    request: { params: ConversationIdParamsSchema, query: MessageListQuerySchema },
    responses: {
      200: jsonContent(MessageListSchema, "A page of messages"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...conversationResponses,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/conversations/{id}/messages",
    operationId: "sendMessage",
    tags: ["Conversations"],
    summary: "Send a message",
    description: "Sent as the caller, and pushed live (MESSAGE_SENT) to the Conversation's room.",
    security: bearerSecurity,
    request: {
      params: ConversationIdParamsSchema,
      body: { content: { "application/json": { schema: SendMessageRequestSchema } } },
    },
    responses: {
      201: jsonContent(MessageSchema, "The message"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...conversationResponses,
      409: jsonContent(ErrorResponseSchema, `${ConversationErrorCode.ParticipantDeleted}: the other participant deleted their account`),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/conversations/{id}/read",
    operationId: "markConversationRead",
    tags: ["Conversations"],
    summary: "Mark the Conversation read",
    description: "Marks every message so far read by the caller, and tells the room (CONVERSATION_READ).",
    security: bearerSecurity,
    request: { params: ConversationIdParamsSchema },
    responses: { 200: jsonContent(ConversationSchema, "The Conversation, now read"), ...conversationResponses },
  });
}
