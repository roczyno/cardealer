import type { AuctionEvent, AuctionEvents } from "../../ports/auction-events.ts";

/** Keeps every published event in memory, for tests. */
export class RecordingAuctionEvents implements AuctionEvents {
  readonly published: AuctionEvent[] = [];

  publish(event: AuctionEvent): void {
    this.published.push(event);
  }
}
