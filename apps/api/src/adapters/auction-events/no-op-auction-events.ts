import type { AuctionEvents } from "../../ports/auction-events.ts";

/** Announces nothing. Stand-in until the Socket.IO adapter (2.5). */
export class NoOpAuctionEvents implements AuctionEvents {
  publish(): void {}
}
