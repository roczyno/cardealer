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
 * The Auction was finalised as Closed: by the close job at its end time (ENDED, with the highest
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

export type AuctionEvent = AuctionStartedEvent | BidPlacedEvent | AuctionClosedEvent;

/**
 * Where changes to an Auction are announced, e.g. to Socket.IO rooms (2.5). Only ever called after
 * the change's transaction has committed (ADR-0003). Must not throw back into the request: callers
 * log and swallow failures, because the change itself has already happened.
 */
export interface AuctionEvents {
  publish(event: AuctionEvent): void | Promise<void>;
}
