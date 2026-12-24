import { z } from "zod";
import { AuctionCloseReasonSchema, AuctionOutcomeSchema } from "./auctions.ts";
import { PesewasSchema } from "./money.ts";
import { BidSchema } from "./bids.ts";
import { MessageSchema, type Message } from "./conversations.ts";
import { NotificationSchema } from "./notifications.ts";

// Real-time updates (spec 2.5, ADR-0003) over Socket.IO. Clients only receive events: every change
// goes through REST. A client joins rooms with the `join` message and gets every event sent to them,
// only ever after the change behind it has committed.

/** The Socket.IO path on the API's origin (under /api, so a web host proxying /api reaches it). */
export const REALTIME_PATH = "/api/v1/socket.io";

/**
 * Rooms are named `<kind>:<id>`. Auction rooms are public (anonymous sockets may join); later kinds
 * (Conversations, a user's own notifications) need a signed-in socket that may see them.
 */
export const RealtimeRoom = {
  auction: (auctionId: string) => `auction:${auctionId}`,
  /** Private: only the Conversation's two participants may join. */
  conversation: (conversationId: string) => `conversation:${conversationId}`,
  /**
   * Private: only the signed-in user themselves (notifications, unread counts). Their sockets are
   * disconnected when their session is logged out.
   */
  user: (userId: string) => `user:${userId}`,
} as const;

/** What a socket may send. Both take `{ room }` and answer through the acknowledgement callback. */
export const RealtimeClientMessage = {
  join: "join",
  leave: "leave",
} as const;

export const JoinRoomRequestSchema = z.object({ room: z.string().max(200) });
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

/** Why a connection or a join was refused. */
export const RealtimeErrorCode = {
  /** The handshake's access token is malformed, expired or its session has ended: refresh, then reconnect. */
  Unauthenticated: "UNAUTHENTICATED",
  /** The message was not `{ room: "<kind>:<id>" }` of a known kind. */
  InvalidRoom: "INVALID_ROOM",
  /** There is no such Auction (or Conversation, ...). */
  RoomNotFound: "ROOM_NOT_FOUND",
  /** The room exists but this socket (anonymous, or another user) may not join it. */
  Forbidden: "FORBIDDEN",
  /** The socket is already in as many rooms as one connection may be. */
  TooManyRooms: "TOO_MANY_ROOMS",
} as const;
export type RealtimeErrorCode = (typeof RealtimeErrorCode)[keyof typeof RealtimeErrorCode];

/** The acknowledgement of `join` / `leave`. */
export type RoomAck = { ok: true } | { ok: false; code: RealtimeErrorCode; message: string };

/** Event names sent to Auction rooms. */
export const AuctionRealtimeEvent = {
  BidPlaced: "BID_PLACED",
  AuctionStarted: "AUCTION_STARTED",
  AuctionClosed: "AUCTION_CLOSED",
  AuctionRemoved: "AUCTION_REMOVED",
  BidsVoided: "BIDS_VOIDED",
} as const;

/** A Bid was accepted (also the Bid recorded by Buy Now, followed by AUCTION_CLOSED). */
export const BidPlacedMessageSchema = z.object({
  auctionId: z.uuid(),
  bid: BidSchema,
  currentBid: PesewasSchema,
  bidCount: z.number().int().min(1),
  minimumBid: PesewasSchema.meta({ description: "The lowest amount the next Bid may be" }),
  buyNowAvailable: z.boolean(),
  endsAt: z.iso.datetime().meta({ description: "The end time after this Bid: later than before when `extended`" }),
  extended: z.boolean(),
  serverTime: z.iso.datetime(),
});
export type BidPlacedMessage = z.infer<typeof BidPlacedMessageSchema>;

/** A Scheduled Auction reached its start time: status is now ACTIVE. */
export const AuctionStartedMessageSchema = z.object({
  auctionId: z.uuid(),
  status: z.literal("ACTIVE"),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  serverTime: z.iso.datetime(),
});
export type AuctionStartedMessage = z.infer<typeof AuctionStartedMessageSchema>;

/** The Auction was finalised as Closed, with a Winner or Unsold. Sent once per Auction. */
export const AuctionClosedMessageSchema = z.object({
  auctionId: z.uuid(),
  status: z.literal("CLOSED"),
  closeReason: AuctionCloseReasonSchema,
  outcome: AuctionOutcomeSchema,
  /** The Winner's user id (to tell the Winner apart); null when Unsold. */
  winnerId: z.uuid().nullable(),
  currentBid: PesewasSchema.nullable(),
  closedAt: z.iso.datetime(),
  serverTime: z.iso.datetime(),
});
export type AuctionClosedMessage = z.infer<typeof AuctionClosedMessageSchema>;

/** CarDealer removed the Auction (6.1): final, no Winner. Refetch it to show why. */
export const AuctionRemovedMessageSchema = z.object({
  auctionId: z.uuid(),
  status: z.literal("REMOVED"),
  reason: z.string(),
  removedAt: z.iso.datetime(),
  serverTime: z.iso.datetime(),
});
export type AuctionRemovedMessage = z.infer<typeof AuctionRemovedMessageSchema>;

/**
 * A suspended Bidder's Bids were voided (6.1): the Current Bid fell back to the highest remaining valid
 * Bid (null when none is left). The end time is unchanged. Refetch the Bid history.
 */
export const BidsVoidedMessageSchema = z.object({
  auctionId: z.uuid(),
  currentBid: PesewasSchema.nullable(),
  bidCount: z.number().int().min(0),
  minimumBid: PesewasSchema,
  buyNowAvailable: z.boolean(),
  endsAt: z.iso.datetime(),
  serverTime: z.iso.datetime(),
});
export type BidsVoidedMessage = z.infer<typeof BidsVoidedMessageSchema>;

/** Every event an Auction room receives, by name: type a Socket.IO client with it. */
export interface AuctionRoomEvents {
  BID_PLACED: (message: BidPlacedMessage) => void;
  AUCTION_STARTED: (message: AuctionStartedMessage) => void;
  AUCTION_CLOSED: (message: AuctionClosedMessage) => void;
  AUCTION_REMOVED: (message: AuctionRemovedMessage) => void;
  BIDS_VOIDED: (message: BidsVoidedMessage) => void;
}

/** Event names sent to Conversation rooms. */
export const ConversationRealtimeEvent = {
  MessageSent: "MESSAGE_SENT",
  ConversationRead: "CONVERSATION_READ",
} as const;

/** A message was posted (by a participant, or a SYSTEM message). Same shape as the REST `Message`. */
export const MessageSentMessageSchema = MessageSchema;
export type MessageSentMessage = Message;

/** A participant marked the Conversation read (read receipts). */
export const ConversationReadMessageSchema = z.object({
  conversationId: z.uuid(),
  userId: z.uuid(),
  lastReadAt: z.iso.datetime(),
});
export type ConversationReadMessage = z.infer<typeof ConversationReadMessageSchema>;

/** Every event a Conversation room receives, by name. */
export interface ConversationRoomEvents {
  MESSAGE_SENT: (message: MessageSentMessage) => void;
  CONVERSATION_READ: (message: ConversationReadMessage) => void;
}

/** Event names sent to a user's own room (`user:<id>`). */
export const UserRealtimeEvent = {
  Notification: "NOTIFICATION",
  NotificationsRead: "NOTIFICATIONS_READ",
  MessagesUnread: "MESSAGES_UNREAD",
} as const;

/** A notification was created, or a repeat was merged into it (same id: replace it). */
export const NotificationMessageSchema = z.object({
  notification: NotificationSchema,
  unreadCount: z.number().int().min(0).meta({ description: "Unread notifications after this one" }),
});
export type NotificationMessage = z.infer<typeof NotificationMessageSchema>;

/** Notifications were marked read (in any tab or device). */
export const NotificationsReadMessageSchema = z.object({
  /** The ones marked read; null when every notification up to `readAt` was ("mark all read"). */
  ids: z.array(z.uuid()).nullable(),
  readAt: z.iso.datetime(),
  unreadCount: z.number().int().min(0),
});
export type NotificationsReadMessage = z.infer<typeof NotificationsReadMessageSchema>;

/** The user's unread message total changed (a message arrived, or they read a Conversation). */
export const MessagesUnreadMessageSchema = z.object({ unreadTotal: z.number().int().min(0) });
export type MessagesUnreadMessage = z.infer<typeof MessagesUnreadMessageSchema>;

/** Every event a user's room receives, by name. */
export interface UserRoomEvents {
  NOTIFICATION: (message: NotificationMessage) => void;
  NOTIFICATIONS_READ: (message: NotificationsReadMessage) => void;
  MESSAGES_UNREAD: (message: MessagesUnreadMessage) => void;
}
