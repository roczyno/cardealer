import type { Conversation, ConversationAuction, ConversationRole, Message } from "@cardealer/contracts";
import type { Auction, Conversation as ConversationRow, Message as MessageRow, User } from "../../generated/prisma/client.ts";
import type { ObjectStorage } from "../../ports/object-storage.ts";
import { publicUser } from "../auctions/auction-view.ts";

const userSelect = { id: true, firstName: true, lastName: true } as const;

/** Include this when loading a message for `toMessageView`. */
export const messageViewInclude = { sender: { select: userSelect } } as const;

export type MessageWithSender = MessageRow & { sender: Pick<User, "id" | "firstName" | "lastName"> | null };

/** Include this when loading a Conversation for `toConversationView`. */
export const conversationViewInclude = {
  seller: { select: userSelect },
  enquirer: { select: userSelect },
  auction: {
    select: {
      id: true,
      title: true,
      make: true,
      model: true,
      year: true,
      mileageKm: true,
      transmission: true,
      fuelType: true,
      bodyType: true,
      photos: { select: { id: true, key: true }, orderBy: { position: "asc" }, take: 1 },
    },
  },
  messages: { include: messageViewInclude, orderBy: { seq: "desc" }, take: 1 },
} as const;

type AuctionCard = Pick<
  Auction,
  "id" | "title" | "make" | "model" | "year" | "mileageKm" | "transmission" | "fuelType" | "bodyType"
> & { photos: Array<{ id: string; key: string }> };

export type ConversationWithDetails = ConversationRow & {
  seller: Pick<User, "id" | "firstName" | "lastName">;
  enquirer: Pick<User, "id" | "firstName" | "lastName">;
  auction: AuctionCard;
  /** The latest message only. */
  messages: MessageWithSender[];
};

type Storage = Pick<ObjectStorage, "publicUrl">;

/** Which side of the Conversation `userId` is on, or null when they are not in it. */
export function roleIn(conversation: Pick<ConversationRow, "sellerId" | "enquirerId">, userId: string): ConversationRole | null {
  if (conversation.sellerId === userId) return "SELLER";
  if (conversation.enquirerId === userId) return "ENQUIRER";
  return null;
}

export function toMessageView(row: MessageWithSender): Message {
  return {
    id: row.id,
    conversationId: row.conversationId,
    kind: row.kind,
    sender: row.kind === "USER" && row.sender ? publicUser(row.sender) : null,
    body: row.body,
    saleId: row.saleId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toConversationAuction(auction: AuctionCard, storage: Storage): ConversationAuction {
  const cover = auction.photos[0];
  return {
    id: auction.id,
    title: auction.title,
    vehicle: {
      make: auction.make,
      model: auction.model,
      year: auction.year,
      mileageKm: auction.mileageKm,
      transmission: auction.transmission,
      fuelType: auction.fuelType,
      bodyType: auction.bodyType,
    },
    coverPhoto: cover ? { id: cover.id, url: storage.publicUrl(cover.key) } : null,
  };
}

/** The Conversation as one of its participants (`role`) sees it, with their unread count. */
export function toConversationView(
  row: ConversationWithDetails,
  role: ConversationRole,
  unreadCount: number,
  storage: Storage,
): Conversation {
  const last = row.messages[0];
  return {
    id: row.id,
    auction: toConversationAuction(row.auction, storage),
    role,
    seller: { ...publicUser(row.seller), role: "SELLER", lastReadAt: row.sellerLastReadAt?.toISOString() ?? null },
    enquirer: { ...publicUser(row.enquirer), role: "ENQUIRER", lastReadAt: row.enquirerLastReadAt?.toISOString() ?? null },
    otherParty: publicUser(role === "SELLER" ? row.enquirer : row.seller),
    unreadCount,
    lastMessage: last ? toMessageView(last) : null,
    createdAt: row.createdAt.toISOString(),
  };
}
