import type { AuctionCloseReason, Bid } from "@cardealer/contracts";

/** A Bid was accepted (an ordinary Bid, or the Bid recorded by Buy Now). */
export interface BidPlacedEvent {
  type: "BID_PLACED";
  auctionId: string;
  bid: Bid;
  currentBid: number;
  bidCount: number;
  minimumBid: number;
  buyNowAvailable: boolean;
  /** The end time after this Bid; later than before when `extended`. */
  endsAt: Date;
  extended: boolean;
}

/** A Scheduled Auction reached its start time and now accepts Bids (the start job). */
export interface AuctionStartedEvent {
  type: "AUCTION_STARTED";
  auctionId: string;
  startsAt: Date;
  endsAt: Date;
}

/**
 * The Auction was finalised as Closed: by the close job at its end time (END_TIME_PASSED, with the highest
 * Bidder as Winner, or Unsold), by Buy Now, or by the Seller (Unsold). Published once per Auction.
 */
export interface AuctionClosedEvent {
  type: "AUCTION_CLOSED";
  auctionId: string;
  closeReason: AuctionCloseReason;
  /** Null when Unsold. */
  winnerId: string | null;
  currentBid: number | null;
  closedAt: Date;
}

/**
 * CarDealer removed the Auction (6.1): by an Admin, or because its Seller was suspended. Final: no
 * Winner, no Sale. Published once per Auction.
 */
export interface AuctionRemovedEvent {
  type: "AUCTION_REMOVED";
  auctionId: string;
  /** What the Seller and Bidders are told. */
  reason: string;
  removedAt: Date;
}

/**
 * A suspended Bidder's Bids on an Active Auction were voided (6.1) and its Current Bid fell back to the
 * highest remaining valid Bid. The end time is unchanged.
 */
export interface BidsVoidedEvent {
  type: "BIDS_VOIDED";
  auctionId: string;
  /** The suspended Bidder whose Bids were voided. */
  voidedBidderId: string;
  /** Null when no valid Bid is left. */
  currentBid: number | null;
  highBidderId: string | null;
  bidCount: number;
  minimumBid: number;
  buyNowAvailable: boolean;
  endsAt: Date;
}

export type AuctionEvent = AuctionStartedEvent | BidPlacedEvent | AuctionClosedEvent | AuctionRemovedEvent | BidsVoidedEvent;

/**
 * Where changes to an Auction are announced, e.g. to Socket.IO rooms (2.5). Only ever called after
 * the change's transaction has committed (ADR-0003). Must not throw back into the request: callers
 * log and swallow failures, because the change itself has already happened.
 */
export interface AuctionEvents {
  publish(event: AuctionEvent): void | Promise<void>;
}
