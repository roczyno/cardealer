import { RealtimeRoom, UserRealtimeEvent, type MessagesUnreadMessage } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { publicUser } from "../auctions/auction-view.ts";
import type { ConversationEvent } from "../conversations/conversation-events.ts";
import { conversationService } from "../conversations/conversations.ts";
import type { RatingEvent } from "../ratings/rating-events.ts";
import type { SaleEvent, SalePartyRole } from "../sales/sale-events.ts";
import { newMessageGroupKey, type SaleChange } from "./notification-content.ts";
import { notificationService } from "./notifications.ts";

// Notifications react to the other modules' post-commit hooks; those modules never call Notifications.
// Each subscriber is listed with its hook: `auctionEventSubscribers` (auctions/auction-event-bus.ts),
// `saleEventSubscribers` (sales/sale-subscribers.ts), `conversationEventSubscribers`
// (conversations/conversation-events.ts).

/**
 * BID_PLACED: "You were outbid" to whoever held the Current Bid before (Bids strictly increase, so it
 * is the bidder of the next highest Bid; nobody when the high bidder used Buy Now themselves).
 * AUCTION_CLOSED with no Winner: "Your Auction went Unsold" to the Seller, unless they closed it
 * themselves. Won and sold are told on SALE_CREATED, which links to the Sale.
 * AUCTION_REMOVED: the Seller and every Bidder, with the reason. BIDS_VOIDED: the Seller and every other
 * Bidder with a valid Bid left, saying the new Current Bid (and telling its holder).
 */
export function notificationAuctionSubscriber(deps: Dependencies) {
  const { db } = deps;
  const notifications = notificationService(deps);

  return async (event: AuctionEvent): Promise<void> => {
    if (event.type === "BID_PLACED") {
      const previous = await db.bid.findFirst({
        where: { auctionId: event.auctionId, amount: { lt: event.currentBid }, voidedAt: null },
        orderBy: { amount: "desc" },
        select: { bidderId: true, auction: { select: { id: true, title: true } } },
      });
      if (!previous || previous.bidderId === event.bid.bidder.id) return;
      await notifications.notify({
        type: "OUTBID",
        userId: previous.bidderId,
        auction: previous.auction,
        currentBid: event.currentBid,
        buyNow: event.bid.buyNow,
      });
      return;
    }
    if (event.type === "AUCTION_CLOSED" && event.winnerId === null && event.closeReason !== "SELLER_CLOSED") {
      const auction = await db.auction.findUniqueOrThrow({
        where: { id: event.auctionId },
        select: { id: true, title: true, sellerId: true },
      });
      await notifications.notify({ type: "AUCTION_CLOSED", userId: auction.sellerId, auction, outcome: "UNSOLD" });
      return;
    }
    if (event.type === "AUCTION_REMOVED") {
      const auction = await db.auction.findUniqueOrThrow({
        where: { id: event.auctionId },
        select: { id: true, title: true, sellerId: true, bids: { select: { bidderId: true }, distinct: ["bidderId"] } },
      });
      const { sellerId, bids, ...named } = auction;
      await notifications.notify({ type: "AUCTION_REMOVED", userId: sellerId, auction: named, role: "SELLER", reason: event.reason });
      for (const { bidderId } of bids) {
        await notifications.notify({ type: "AUCTION_REMOVED", userId: bidderId, auction: named, role: "BIDDER", reason: event.reason });
      }
      return;
    }
    if (event.type === "BIDS_VOIDED") {
      const auction = await db.auction.findUniqueOrThrow({
        where: { id: event.auctionId },
        select: {
          id: true,
          title: true,
          sellerId: true,
          bids: { where: { voidedAt: null }, select: { bidderId: true }, distinct: ["bidderId"] },
        },
      });
      const { sellerId, bids, ...named } = auction;
      const tell = (userId: string, role: "SELLER" | "HIGH_BIDDER" | "BIDDER") =>
        notifications.notify({
          type: "BIDS_VOIDED",
          userId,
          auction: named,
          voidedBidderId: event.voidedBidderId,
          role,
          currentBid: event.currentBid,
        });
      await tell(sellerId, "SELLER");
      for (const { bidderId } of bids) await tell(bidderId, bidderId === event.highBidderId ? "HIGH_BIDDER" : "BIDDER");
    }
  };
}

const otherParty = (role: SalePartyRole): SalePartyRole => (role === "SELLER" ? "WINNER" : "SELLER");

/**
 * SALE_CREATED: "You won" to the Winner and "Your Auction sold" to the Seller. Confirmed, Completed and
 * Fell Through: "Sale changed / needs your action" to the party who did not act. SALE_REMINDER: to both
 * (this is the reminder email, behind the SALE_UPDATE email preference).
 */
export function notificationSaleSubscriber(deps: Dependencies) {
  const { db } = deps;
  const notifications = notificationService(deps);

  return async (event: SaleEvent): Promise<void> => {
    const sale = await db.sale.findUniqueOrThrow({
      where: { id: event.sale.id },
      select: {
        id: true,
        amount: true,
        auction: { select: { id: true, title: true } },
        seller: { select: { id: true, firstName: true, lastName: true } },
        winner: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    const party = (role: SalePartyRole) => (role === "SELLER" ? sale.seller : sale.winner);
    const tell = (role: SalePartyRole, change: SaleChange) =>
      notifications.notify({
        type: "SALE_UPDATE",
        userId: party(role).id,
        sale: { id: sale.id, auctionTitle: sale.auction.title, amount: sale.amount, role },
        change,
      });

    switch (event.type) {
      case "SALE_CREATED":
        await notifications.notify({
          type: "AUCTION_WON",
          userId: sale.winner.id,
          auction: sale.auction,
          saleId: sale.id,
          amount: sale.amount,
        });
        await notifications.notify({
          type: "AUCTION_CLOSED",
          userId: sale.seller.id,
          auction: sale.auction,
          outcome: "SOLD",
          saleId: sale.id,
          amount: sale.amount,
        });
        return;
      case "SALE_CONFIRMED":
        await tell(otherParty(event.by), { kind: "CONFIRMED", by: publicUser(party(event.by)).displayName });
        return;
      case "SALE_COMPLETED":
        await tell(otherParty(event.by), { kind: "COMPLETED" });
        return;
      case "SALE_FELL_THROUGH":
        await tell(otherParty(event.by), {
          kind: "FELL_THROUGH",
          by: publicUser(party(event.by)).displayName,
          reason: event.reason,
        });
        return;
      case "SALE_REMINDER":
        await tell("SELLER", { kind: "REMINDER", daysUnresolved: event.daysUnresolved });
        await tell("WINNER", { kind: "REMINDER", daysUnresolved: event.daysUnresolved });
        return;
    }
  };
}

/**
 * MESSAGE_SENT: "New message" to the recipient of a USER message (repeats in one Conversation merge);
 * SYSTEM messages (the Sale summary) need none, "You won" / "Your Auction sold" already tell. Every
 * recipient's header badge gets their new unread message total (MESSAGES_UNREAD).
 * CONVERSATION_READ: the reader's badge total, and their "New message" notifications for it are read.
 */
export function notificationConversationSubscriber(deps: Dependencies) {
  const { db, realtime } = deps;
  const notifications = notificationService(deps);
  const conversations = conversationService(deps);

  const pushUnreadTotal = async (userId: string) => {
    realtime.emit(RealtimeRoom.user(userId), UserRealtimeEvent.MessagesUnread, {
      unreadTotal: await conversations.unreadTotal(userId),
    } satisfies MessagesUnreadMessage);
  };

  return async (event: ConversationEvent): Promise<void> => {
    if (event.type === "CONVERSATION_READ") {
      await pushUnreadTotal(event.userId);
      await notifications.markGroupRead(event.userId, newMessageGroupKey(event.conversation.id));
      return;
    }
    for (const userId of event.recipientIds) await pushUnreadTotal(userId);
    const { message } = event;
    if (message.kind !== "USER" || !message.sender) return;
    const auction = await db.auction.findUniqueOrThrow({
      where: { id: event.conversation.auctionId },
      select: { id: true, title: true },
    });
    for (const userId of event.recipientIds) {
      await notifications.notify({
        type: "NEW_MESSAGE",
        userId,
        conversationId: event.conversation.id,
        auction,
        from: message.sender.displayName,
        body: message.body,
      });
    }
  };
}

/** RATING_GIVEN: "A Rating was received" to the rated party. Edits (within 24 hours) tell nobody. */
export function notificationRatingSubscriber(deps: Dependencies) {
  const { db } = deps;
  const notifications = notificationService(deps);

  return async (event: RatingEvent): Promise<void> => {
    if (event.type !== "RATING_GIVEN") return;
    const { rating } = event;
    const [rater, auction] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: rating.raterId }, select: { id: true, firstName: true, lastName: true } }),
      db.auction.findUniqueOrThrow({ where: { id: rating.auctionId }, select: { title: true } }),
    ]);
    await notifications.notify({
      type: "RATING_RECEIVED",
      userId: rating.rateeId,
      rating: { id: rating.id, score: rating.score, comment: rating.comment, saleId: rating.saleId, auctionTitle: auction.title },
      from: publicUser(rater).displayName,
    });
  };
}
