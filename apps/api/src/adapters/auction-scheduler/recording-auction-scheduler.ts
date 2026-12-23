import type { AuctionScheduler } from "../../ports/auction-scheduler.ts";

/** Records every request to (re)schedule an Auction's jobs, for tests. */
export class RecordingAuctionScheduler implements AuctionScheduler {
  readonly endTimeChanges: Array<{ auctionId: string; endsAt: Date }> = [];

  async endTimeChanged(auctionId: string, endsAt: Date): Promise<void> {
    this.endTimeChanges.push({ auctionId, endsAt });
  }
}
