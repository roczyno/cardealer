import type { NotificationType } from "@cardealer/contracts";
import { AUCTION_LIMITS, PLAN_NAMES, type PaidPlan } from "../plans/plans.ts";

// What each notification says. Notifications are rendered once, when created (and again when a
// repeat is merged into one), and stored: the notification centre and the email show the same text.

const MINUTE = 60 * 1000;

const ghs = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" });
/** Pesewas as "GH₵51,000.00". */
const money = (pesewas: number) => ghs.format(pesewas / 100);

/** A date as Ghana (UTC) reads it, e.g. "31 January 2026 at 09:00". */
const dateTime = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Accra" }).format(date);

/** An Auction as a notification names it. */
export interface NotifiedAuction {
  id: string;
  title: string;
}

/** A Sale as a notification about it names it, from the recipient's side. */
export interface NotifiedSale {
  id: string;
  auctionTitle: string;
  /** In pesewas. */
  amount: number;
  /** The recipient's side of the Sale. */
  role: "SELLER" | "WINNER";
}

/** What happened to a Sale, for SALE_UPDATE. `by` is the other party's display name. */
export type SaleChange =
  | { kind: "CONFIRMED"; by: string }
  | { kind: "COMPLETED" }
  | { kind: "FELL_THROUGH"; by: string; reason: string }
  | { kind: "REMINDER"; daysUnresolved: number };

/**
 * Everything a user can be notified of: the input of `notificationService(deps).notify(...)`. Each
 * goes to `userId`. Notifying is idempotent where an event can repeat (see `dedupeKey` below).
 */
export type NotificationEvent =
  | { type: "OUTBID"; userId: string; auction: NotifiedAuction; currentBid: number; buyNow: boolean }
  /** #29 Watchlist: an Auction on the user's Watchlist ends in 1 hour. At most once per Auction per user. */
  | { type: "WATCHED_AUCTION_ENDING"; userId: string; auction: NotifiedAuction }
  /** #29 Watchlist: an Auction on the user's Watchlist closed. At most once per Auction per user. */
  | {
      type: "WATCHED_AUCTION_CLOSED";
      userId: string;
      auction: NotifiedAuction;
      outcome: "WINNER" | "UNSOLD";
      /** The final Current Bid in pesewas; null when Unsold. */
      currentBid: number | null;
    }
  | { type: "AUCTION_WON"; userId: string; auction: NotifiedAuction; saleId: string; amount: number }
  | { type: "AUCTION_CLOSED"; userId: string; auction: NotifiedAuction; outcome: "SOLD"; saleId: string; amount: number }
  | { type: "AUCTION_CLOSED"; userId: string; auction: NotifiedAuction; outcome: "UNSOLD" }
  | {
      type: "NEW_MESSAGE";
      userId: string;
      conversationId: string;
      auction: NotifiedAuction;
      /** The sender's display name. */
      from: string;
      body: string;
    }
  | { type: "SALE_UPDATE"; userId: string; sale: NotifiedSale; change: SaleChange }
  /** Someone rated the user (#30, from the Rating hook). At most once per Rating. */
  | {
      type: "RATING_RECEIVED";
      userId: string;
      rating: { id: string; score: number; comment: string | null; saleId: string; auctionTitle: string };
      /** The rater's display name. */
      from: string;
      /** Where it leads; default the Sale page. */
      link?: string;
    }
  /** CarDealer removed an Auction the user sells or bid on (6.1). At most once per Auction per user. */
  | { type: "AUCTION_REMOVED"; userId: string; auction: NotifiedAuction; role: "SELLER" | "BIDDER"; reason: string }
  /**
   * A suspended Bidder's Bids on an Auction the user sells or bid on were voided (6.1). At most once per
   * Auction per suspended Bidder per user.
   */
  | {
      type: "BIDS_VOIDED";
      userId: string;
      auction: NotifiedAuction;
      /** The suspended Bidder, for the dedupe key. */
      voidedBidderId: string;
      /** SELLER, HIGH_BIDDER (the user now holds the Current Bid) or BIDDER. */
      role: "SELLER" | "HIGH_BIDDER" | "BIDDER";
      /** The Current Bid after voiding, in pesewas; null when no valid Bid is left. */
      currentBid: number | null;
    }
  /** #32: the user's paid Plan ends within 3 days. At most once per paid period. */
  | { type: "PLAN_EXPIRING"; userId: string; plan: PaidPlan; endsAt: Date }
  /** #32: the user's paid Plan ended (back on Free). At most once per paid period. */
  | { type: "PLAN_LAPSED"; userId: string; plan: PaidPlan; endedAt: Date };

export interface RenderedNotification {
  title: string;
  body: string;
  link: string;
  /** At most one notification per user per key: a repeated event creates nothing more. */
  dedupeKey?: string;
  /** Repeats with this key merge into the user's latest unread one while it is younger than `windowMs`. */
  group?: { key: string; windowMs: number };
}

/** Repeated outbids on one Auction within this window become one notification. */
export const OUTBID_MERGE_WINDOW_MS = MINUTE;
/** New messages in one Conversation within this window (while unread) become one notification. */
export const NEW_MESSAGE_MERGE_WINDOW_MS = 10 * MINUTE;

/** The group of a Conversation's "New message" notifications. */
export const newMessageGroupKey = (conversationId: string) => `message:${conversationId}`;

const PREVIEW_LENGTH = 140;
const preview = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH - 1)}…` : flat;
};

/** The notification for `event`, standing for `count` events (more than 1 once repeats were merged). */
export function renderNotification(event: NotificationEvent, count = 1): RenderedNotification {
  switch (event.type) {
    case "OUTBID": {
      const now = event.buyNow
        ? `It was bought with Buy Now for ${money(event.currentBid)}.`
        : `The Current Bid is now ${money(event.currentBid)}.`;
      return {
        title: `You were outbid on ${event.auction.title}`,
        body: count > 1 ? `You were outbid ${count} times. ${now}` : now,
        link: `/auctions/${event.auction.id}`,
        group: { key: `outbid:${event.auction.id}`, windowMs: OUTBID_MERGE_WINDOW_MS },
      };
    }
    case "WATCHED_AUCTION_ENDING":
      return {
        title: `${event.auction.title} ends in 1 hour`,
        body: "An Auction on your Watchlist is about to close. Place your Bid before it ends.",
        link: `/auctions/${event.auction.id}`,
        dedupeKey: `watched-ending:${event.auction.id}`,
      };
    case "WATCHED_AUCTION_CLOSED":
      return {
        title: `${event.auction.title} has closed`,
        body:
          event.outcome === "WINNER" && event.currentBid !== null
            ? `An Auction on your Watchlist sold for ${money(event.currentBid)}.`
            : "An Auction on your Watchlist closed Unsold.",
        link: `/auctions/${event.auction.id}`,
        dedupeKey: `watched-closed:${event.auction.id}`,
      };
    case "AUCTION_WON":
      return {
        title: `You won ${event.auction.title}`,
        body:
          `Your winning Bid was ${money(event.amount)}. Arrange the handover with the Seller, then confirm the Sale ` +
          "once the car and the money have changed hands.",
        link: `/sales/${event.saleId}`,
        dedupeKey: `won:${event.auction.id}`,
      };
    case "AUCTION_CLOSED":
      return event.outcome === "SOLD"
        ? {
            title: `Your ${event.auction.title} sold`,
            body:
              `It sold for ${money(event.amount)}. Arrange the handover with the Winner, then confirm the Sale once ` +
              "the car and the money have changed hands.",
            link: `/sales/${event.saleId}`,
            dedupeKey: `ended:${event.auction.id}`,
          }
        : {
            title: `Your ${event.auction.title} went Unsold`,
            body: "Your Auction closed without a Bid.",
            link: `/auctions/${event.auction.id}`,
            dedupeKey: `ended:${event.auction.id}`,
          };
    case "NEW_MESSAGE":
      return {
        title: count > 1 ? `${count} new messages from ${event.from}` : `New message from ${event.from}`,
        body: `About ${event.auction.title}: ${preview(event.body)}`,
        link: `/conversations/${event.conversationId}`,
        group: { key: newMessageGroupKey(event.conversationId), windowMs: NEW_MESSAGE_MERGE_WINDOW_MS },
      };
    case "SALE_UPDATE":
      return { ...saleUpdate(event.sale, event.change), link: `/sales/${event.sale.id}` };
    case "RATING_RECEIVED":
      return {
        title: `${event.from} rated you ${event.rating.score} out of 5`,
        body: event.rating.comment
          ? `For the Sale of ${event.rating.auctionTitle}: "${preview(event.rating.comment)}"`
          : `For the Sale of ${event.rating.auctionTitle}.`,
        link: event.link ?? `/sales/${event.rating.saleId}`,
        dedupeKey: `rating:${event.rating.id}`,
      };
    case "AUCTION_REMOVED":
      return {
        title:
          event.role === "SELLER"
            ? `CarDealer removed your Auction ${event.auction.title}`
            : `CarDealer removed ${event.auction.title}, an Auction you bid on`,
        body:
          `Reason: ${preview(event.reason)} ` +
          (event.role === "SELLER"
            ? "It no longer accepts Bids and won't have a Winner."
            : "Your Bids no longer count and the Auction won't have a Winner."),
        link: `/auctions/${event.auction.id}`,
        dedupeKey: `removed:${event.auction.id}`,
      };
    case "BIDS_VOIDED": {
      const current =
        event.currentBid === null
          ? "No valid Bid is left, so bidding starts again from the Starting Bid."
          : event.role === "HIGH_BIDDER"
            ? `You now hold the Current Bid of ${money(event.currentBid)}.`
            : `The Current Bid is now ${money(event.currentBid)}.`;
      return {
        title: `Bids on ${event.auction.title} were voided`,
        body: `A Bidder's account was suspended, so their Bids no longer count. ${current} The end time is unchanged.`,
        link: `/auctions/${event.auction.id}`,
        dedupeKey: `voided:${event.auction.id}:${event.voidedBidderId}`,
      };
    }
    case "PLAN_EXPIRING": {
      const limit = AUCTION_LIMITS[event.plan];
      const listing = limit === null ? "as many Auctions as you like" : `up to ${limit} Auctions at a time`;
      return {
        title: `Your ${PLAN_NAMES[event.plan]} Plan ends on ${dateTime(event.endsAt)}`,
        body:
          `Renew it to keep listing ${listing}. Renewing early adds the new days to the current end date, so you ` +
          "lose nothing.",
        link: "/billing",
        dedupeKey: `plan-expiring:${event.endsAt.toISOString()}`,
      };
    }
    case "PLAN_LAPSED":
      return {
        title: `Your ${PLAN_NAMES[event.plan]} Plan has ended`,
        body:
          `You're back on the Free Plan: ${AUCTION_LIMITS.FREE} Scheduled or Active Auction at a time. Auctions ` +
          "already running continue to their end. Buy a Plan again to list more.",
        link: "/billing",
        dedupeKey: `plan-lapsed:${event.endedAt.toISOString()}`,
      };
  }
}

function saleUpdate(sale: NotifiedSale, change: SaleChange): Omit<RenderedNotification, "link"> {
  switch (change.kind) {
    case "CONFIRMED":
      return {
        title: `${change.by} confirmed the Sale of ${sale.auctionTitle}`,
        body: "Confirm it too once the car and the money have changed hands, or mark it Fell Through if it didn't go ahead.",
        dedupeKey: `sale-confirmed:${sale.id}`,
      };
    case "COMPLETED":
      return {
        title: `The Sale of ${sale.auctionTitle} is Completed`,
        body: `You both confirmed the Sale for ${money(sale.amount)}.`,
        dedupeKey: `sale-completed:${sale.id}`,
      };
    case "FELL_THROUGH":
      return {
        title: `The Sale of ${sale.auctionTitle} fell through`,
        body: `${change.by} marked it Fell Through: "${preview(change.reason)}"`,
        dedupeKey: `sale-fell-through:${sale.id}`,
      };
    case "REMINDER": {
      const deal =
        sale.role === "SELLER"
          ? `the sale of your ${sale.auctionTitle} for ${money(sale.amount)}`
          : `your purchase of the ${sale.auctionTitle} for ${money(sale.amount)}`;
      return {
        title: `Your Sale of ${sale.auctionTitle} is still open`,
        body:
          `It's been ${change.daysUnresolved} days since the Auction closed, and ${deal} hasn't been settled on ` +
          "CarDealer yet. Once the car and the money have changed hands, confirm it. If it didn't go ahead, mark it " +
          "Fell Through and say why. The Sale page shows the other party's phone number.",
        dedupeKey: `sale-reminder:${sale.id}:${change.daysUnresolved}`,
      };
    }
  }
}

/** The email's button label, per type. */
export const emailActionLabel: Record<NotificationType, string> = {
  OUTBID: "Bid again",
  WATCHED_AUCTION_ENDING: "View the Auction",
  WATCHED_AUCTION_CLOSED: "View the Auction",
  AUCTION_WON: "Open the Sale",
  AUCTION_CLOSED: "Open in CarDealer",
  NEW_MESSAGE: "Read and reply",
  SALE_UPDATE: "Open the Sale",
  RATING_RECEIVED: "Open in CarDealer",
  AUCTION_REMOVED: "View the Auction",
  BIDS_VOIDED: "View the Auction",
  PLAN_EXPIRING: "Renew your Plan",
  PLAN_LAPSED: "See Plans",
};
