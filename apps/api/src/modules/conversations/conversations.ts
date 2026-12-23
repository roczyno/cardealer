import {
  AuctionErrorCode,
  ConversationErrorCode,
  ConversationRealtimeEvent,
  RealtimeRoom,
  type Conversation,
  type ConversationReadMessage,
  type ConversationRole,
  type Inbox,
  type InboxGroup,
  type MessageList,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { Prisma } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { realtimeTransaction } from "../../realtime/realtime-transaction.ts";
import { publicUser } from "../auctions/auction-view.ts";
import type { SaleSnapshot } from "../sales/sale-events.ts";
import {
  conversationViewInclude,
  messageViewInclude,
  roleIn,
  toConversationView,
  toMessageView,
  type ConversationWithDetails,
  type MessageWithSender,
} from "./conversation-view.ts";

const conversationNotFound = () => new AppError(404, ConversationErrorCode.NotFound, "There is no such Conversation.");
const participantDeleted = () =>
  new AppError(409, ConversationErrorCode.ParticipantDeleted, "This user has deleted their account and can't receive messages.");

const ghs = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" });

/** The summary posted to the Winner's Conversation when a Sale is created. */
export function saleSummaryMessage({ winner, auctionTitle, amount }: { winner: string; auctionTitle: string; amount: number }) {
  return (
    `${winner} won "${auctionTitle}" for ${ghs.format(amount / 100)}. A Sale is now open between you two: use this ` +
    "Conversation to arrange inspection, payment and handover, then both confirm the outcome on the Sale page."
  );
}

interface LockedConversation {
  id: string;
  auctionId: string;
  sellerId: string;
  enquirerId: string;
}

/** Conversations (spec 3.2): private messages about one Auction between its Seller and one other user. */
export function conversationService(deps: Dependencies) {
  const { db, clock, storage, logger, conversationEvents } = deps;

  /** Unread messages for `userId`, per Conversation (only those with any), optionally just one Conversation. */
  async function unreadCounts(userId: string, conversationId?: string): Promise<Map<string, number>> {
    const rows = await db.$queryRaw<Array<{ conversationId: string; unread: number }>>`
      SELECT m.conversation_id AS "conversationId", count(*)::int AS unread
      FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE ((c.seller_id = ${userId}::uuid AND m.seq > c.seller_last_read_seq)
          OR (c.enquirer_id = ${userId}::uuid AND m.seq > c.enquirer_last_read_seq))
        AND (m.sender_id IS NULL OR m.sender_id <> ${userId}::uuid)
        ${conversationId ? Prisma.sql`AND c.id = ${conversationId}::uuid` : Prisma.empty}
      GROUP BY m.conversation_id`;
    return new Map(rows.map((row) => [row.conversationId, row.unread]));
  }

  async function viewFor(row: ConversationWithDetails, userId: string): Promise<Conversation> {
    const role = roleIn(row, userId);
    if (!role) throw conversationNotFound();
    const unread = (await unreadCounts(userId, row.id)).get(row.id) ?? 0;
    return toConversationView(row, role, unread, storage);
  }

  /** The Conversation as `userId` sees it; 404 unless they are one of its two participants. */
  async function getFor(conversationId: string, userId: string): Promise<Conversation> {
    const row = await db.conversation.findUnique({ where: { id: conversationId }, include: conversationViewInclude });
    if (!row) throw conversationNotFound();
    return viewFor(row, userId);
  }

  /**
   * "Ask the Seller": opens `userId`'s Conversation with the Seller of the Auction, or finds the one
   * they already have (one per Auction per user). 404 for an unknown Auction, 403 for its own Seller,
   * 409 AUCTION_REMOVED for a Removed one, 409 PARTICIPANT_DELETED when the Seller deleted their account.
   */
  async function start(auctionId: string, userId: string): Promise<{ conversation: Conversation; created: boolean }> {
    const auction = await db.auction.findUnique({
      where: { id: auctionId },
      select: { sellerId: true, status: true, seller: { select: { deletedAt: true } } },
    });
    if (!auction) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
    if (auction.sellerId === userId) {
      throw new AppError(403, ConversationErrorCode.OwnAuction, "You can't start a Conversation about your own Auction.");
    }
    // Removed Auctions take no new questions; Conversations already started carry on.
    if (auction.status === "REMOVED") {
      throw new AppError(409, AuctionErrorCode.Removed, "CarDealer removed this Auction, so the Seller can't be asked about it.");
    }
    if (auction.seller.deletedAt) throw participantDeleted();
    const { row, created } = await openBetween(auctionId, auction.sellerId, userId);
    return { conversation: await viewFor(row, userId), created };
  }

  /** Creates the Conversation of `enquirerId` about the Auction unless it exists (safe to race), and loads it. */
  async function openBetween(auctionId: string, sellerId: string, enquirerId: string) {
    const now = clock.now();
    const inserted = await db.conversation.createMany({
      data: [{ auctionId, sellerId, enquirerId, createdAt: now, updatedAt: now }],
      skipDuplicates: true,
    });
    const row = await db.conversation.findUniqueOrThrow({
      where: { auctionId_enquirerId: { auctionId, enquirerId } },
      include: conversationViewInclude,
    });
    return { row, created: inserted.count > 0 };
  }

  /**
   * Locks the Conversation's row for the rest of the transaction, so its messages get their `seq` in
   * commit order and read marks never skip a message still being written. Null if it doesn't exist.
   */
  async function lock(tx: Prisma.TransactionClient, conversationId: string): Promise<LockedConversation | null> {
    const [row] = await tx.$queryRaw<LockedConversation[]>`
      SELECT id, auction_id AS "auctionId", seller_id AS "sellerId", enquirer_id AS "enquirerId"
      FROM conversations WHERE id = ${conversationId}::uuid FOR UPDATE`;
    return row ?? null;
  }

  const readStateFor = (role: ConversationRole, seq: number, at: Date) =>
    role === "SELLER" ? { sellerLastReadSeq: seq, sellerLastReadAt: at } : { enquirerLastReadSeq: seq, enquirerLastReadAt: at };

  /**
   * Sends `body` as `userId` (never anyone else) and pushes it to the Conversation's room after commit.
   * Sending also marks everything before it read by the sender. 404 unless `userId` is a participant.
   */
  async function send(conversationId: string, userId: string, body: string) {
    const now = clock.now();
    const { conversation, message, role } = await realtimeTransaction(deps, async (tx, emit) => {
      const conversation = await lock(tx, conversationId);
      const role = conversation && roleIn(conversation, userId);
      if (!conversation || !role) throw conversationNotFound();
      const recipient = await tx.user.findUniqueOrThrow({
        where: { id: role === "SELLER" ? conversation.enquirerId : conversation.sellerId },
        select: { deletedAt: true },
      });
      if (recipient.deletedAt) throw participantDeleted();
      const row = await tx.message.create({
        data: { conversationId, kind: "USER", senderId: userId, body, createdAt: now },
        include: messageViewInclude,
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: now, ...readStateFor(role, row.seq, now), updatedAt: now },
      });
      const message = toMessageView(row);
      emit(RealtimeRoom.conversation(conversationId), ConversationRealtimeEvent.MessageSent, message);
      return { conversation, message, role };
    });
    await conversationEvents.publish({
      type: "MESSAGE_SENT",
      conversation,
      message,
      recipientIds: [role === "SELLER" ? conversation.enquirerId : conversation.sellerId],
    });
    return message;
  }

  /** Marks every message so far read by `userId` and tells the room. 404 unless they are a participant. */
  async function markRead(conversationId: string, userId: string): Promise<Conversation> {
    const now = clock.now();
    const conversation = await realtimeTransaction(deps, async (tx, emit) => {
      const conversation = await lock(tx, conversationId);
      const role = conversation && roleIn(conversation, userId);
      if (!conversation || !role) throw conversationNotFound();
      const { _max } = await tx.message.aggregate({ where: { conversationId }, _max: { seq: true } });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { ...readStateFor(role, _max.seq ?? 0, now), updatedAt: now },
      });
      emit(RealtimeRoom.conversation(conversationId), ConversationRealtimeEvent.ConversationRead, {
        conversationId,
        userId,
        lastReadAt: now.toISOString(),
      } satisfies ConversationReadMessage);
      return conversation;
    });
    await conversationEvents.publish({ type: "CONVERSATION_READ", conversation, userId });
    return getFor(conversationId, userId);
  }

  /** A page of messages, oldest first: the latest `limit`, or the `limit` before message `before`. */
  async function messages(conversationId: string, userId: string, page: { before?: string; limit: number }): Promise<MessageList> {
    const conversation = await db.conversation.findUnique({
      where: { id: conversationId },
      select: { sellerId: true, enquirerId: true },
    });
    if (!conversation || !roleIn(conversation, userId)) throw conversationNotFound();
    let beforeSeq: number | undefined;
    if (page.before) {
      const anchor = await db.message.findFirst({ where: { id: page.before, conversationId }, select: { seq: true } });
      if (!anchor) return { items: [], hasMore: false };
      beforeSeq = anchor.seq;
    }
    const rows: MessageWithSender[] = await db.message.findMany({
      where: { conversationId, ...(beforeSeq === undefined ? {} : { seq: { lt: beforeSeq } }) },
      include: messageViewInclude,
      orderBy: { seq: "desc" },
      take: page.limit + 1,
    });
    const hasMore = rows.length > page.limit;
    return { items: rows.slice(0, page.limit).reverse().map(toMessageView), hasMore };
  }

  /** `userId`'s Conversations that have messages, grouped by Auction; latest activity first. */
  async function inbox(userId: string, filter: { auctionId?: string } = {}): Promise<Inbox> {
    const [rows, unread] = await Promise.all([
      db.conversation.findMany({
        where: {
          OR: [{ sellerId: userId }, { enquirerId: userId }],
          lastMessageAt: { not: null },
          ...(filter.auctionId ? { auctionId: filter.auctionId } : {}),
        },
        include: conversationViewInclude,
        orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
      }),
      unreadCounts(userId),
    ]);
    const groups = new Map<string, InboxGroup>();
    let unreadTotal = 0;
    for (const row of rows) {
      const role = roleIn(row, userId) as ConversationRole;
      const count = unread.get(row.id) ?? 0;
      const view = toConversationView(row, role, count, storage);
      let group = groups.get(row.auctionId);
      if (!group) {
        group = { auction: view.auction, unreadCount: 0, conversations: [] };
        groups.set(row.auctionId, group);
      }
      group.conversations.push(view);
      group.unreadCount += count;
      unreadTotal += count;
    }
    return { groups: [...groups.values()], unreadTotal };
  }

  /** Unread messages across all of `userId`'s Conversations. */
  async function unreadTotal(userId: string): Promise<number> {
    let total = 0;
    for (const count of (await unreadCounts(userId)).values()) total += count;
    return total;
  }

  /**
   * On SALE_CREATED: opens the Winner's Conversation with the Seller (or reuses the one they already
   * have) and posts the Sale summary as a SYSTEM message. Idempotent: a Sale's summary is posted at
   * most once (unique `sale_id`), so a duplicate event or a sweep posts nothing more.
   */
  async function openForSale(sale: SaleSnapshot): Promise<boolean> {
    const { row } = await openBetween(sale.auctionId, sale.sellerId, sale.winnerId);
    const winner = await db.user.findUniqueOrThrow({
      where: { id: sale.winnerId },
      select: { id: true, firstName: true, lastName: true },
    });
    const now = clock.now();
    const posted = await realtimeTransaction(deps, async (tx, emit) => {
      const conversation = await lock(tx, row.id);
      if (!conversation) return null;
      const [created] = await tx.message.createManyAndReturn({
        data: [
          {
            conversationId: row.id,
            kind: "SYSTEM",
            saleId: sale.id,
            body: saleSummaryMessage({
              winner: publicUser(winner).displayName,
              auctionTitle: row.auction.title,
              amount: sale.amount,
            }),
            createdAt: now,
          },
        ],
        skipDuplicates: true,
      });
      if (!created) return null;
      await tx.conversation.update({ where: { id: row.id }, data: { lastMessageAt: now, updatedAt: now } });
      const message = toMessageView({ ...created, sender: null });
      emit(RealtimeRoom.conversation(row.id), ConversationRealtimeEvent.MessageSent, message);
      return { conversation, message };
    });
    if (!posted) return false;
    logger.info({ conversationId: row.id, saleId: sale.id }, "Sale summary posted to the Winner's Conversation");
    await conversationEvents.publish({
      type: "MESSAGE_SENT",
      conversation: posted.conversation,
      message: posted.message,
      recipientIds: [posted.conversation.sellerId, posted.conversation.enquirerId],
    });
    return true;
  }

  return { start, getFor, send, markRead, messages, inbox, unreadTotal, openForSale };
}
