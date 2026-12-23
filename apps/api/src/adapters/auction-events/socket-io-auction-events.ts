import {
  AuctionRealtimeEvent,
  RealtimeRoom,
  type AuctionClosedMessage,
  type AuctionRemovedMessage,
  type AuctionStartedMessage,
  type BidPlacedMessage,
  type BidsVoidedMessage,
} from "@cardealer/contracts";
import type { AuctionEvent, AuctionEvents } from "../../ports/auction-events.ts";
import type { Clock } from "../../ports/clock.ts";
import type { RealtimeServer } from "../../realtime/realtime-server.ts";

/** Announces Auction changes to the Auction's Socket.IO room (`auction:<id>`), in the contract's wire format. */
export class SocketIoAuctionEvents implements AuctionEvents {
  readonly #realtime: Pick<RealtimeServer, "emit">;
  readonly #clock: Clock;

  constructor({ realtime, clock }: { realtime: Pick<RealtimeServer, "emit">; clock: Clock }) {
    this.#realtime = realtime;
    this.#clock = clock;
  }

  publish(event: AuctionEvent): void {
    const room = RealtimeRoom.auction(event.auctionId);
    const serverTime = this.#clock.now().toISOString();
    switch (event.type) {
      case "BID_PLACED":
        this.#realtime.emit(room, AuctionRealtimeEvent.BidPlaced, {
          auctionId: event.auctionId,
          bid: event.bid,
          currentBid: event.currentBid,
          bidCount: event.bidCount,
          minimumBid: event.minimumBid,
          buyNowAvailable: event.buyNowAvailable,
          endsAt: event.endsAt.toISOString(),
          extended: event.extended,
          serverTime,
        } satisfies BidPlacedMessage);
        return;
      case "AUCTION_STARTED":
        this.#realtime.emit(room, AuctionRealtimeEvent.AuctionStarted, {
          auctionId: event.auctionId,
          status: "ACTIVE",
          startsAt: event.startsAt.toISOString(),
          endsAt: event.endsAt.toISOString(),
          serverTime,
        } satisfies AuctionStartedMessage);
        return;
      case "AUCTION_CLOSED":
        this.#realtime.emit(room, AuctionRealtimeEvent.AuctionClosed, {
          auctionId: event.auctionId,
          status: "CLOSED",
          closeReason: event.closeReason,
          outcome: event.winnerId ? "WINNER" : "UNSOLD",
          winnerId: event.winnerId,
          currentBid: event.currentBid,
          closedAt: event.closedAt.toISOString(),
          serverTime,
        } satisfies AuctionClosedMessage);
        return;
      case "AUCTION_REMOVED":
        this.#realtime.emit(room, AuctionRealtimeEvent.AuctionRemoved, {
          auctionId: event.auctionId,
          status: "REMOVED",
          reason: event.reason,
          removedAt: event.removedAt.toISOString(),
          serverTime,
        } satisfies AuctionRemovedMessage);
        return;
      case "BIDS_VOIDED":
        this.#realtime.emit(room, AuctionRealtimeEvent.BidsVoided, {
          auctionId: event.auctionId,
          currentBid: event.currentBid,
          bidCount: event.bidCount,
          minimumBid: event.minimumBid,
          buyNowAvailable: event.buyNowAvailable,
          endsAt: event.endsAt.toISOString(),
          serverTime,
        } satisfies BidsVoidedMessage);
        return;
    }
  }
}
