import type { AuctionEvent, AuctionEvents } from "../../ports/auction-events.ts";

/** Keeps every published event in memory, for tests, and passes it on (e.g. to the Socket.IO rooms). */
export class RecordingAuctionEvents implements AuctionEvents {
  readonly published: AuctionEvent[] = [];
  readonly #forwardTo: AuctionEvents | undefined;

  constructor(forwardTo?: AuctionEvents) {
    this.#forwardTo = forwardTo;
  }

  async publish(event: AuctionEvent): Promise<void> {
    this.published.push(event);
    await this.#forwardTo?.publish(event);
  }
}
