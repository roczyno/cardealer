import type { AuctionScheduler } from "../../ports/auction-scheduler.ts";

/** Schedules nothing. Stand-in until the pg-boss lifecycle jobs (#22). */
export class NoOpAuctionScheduler implements AuctionScheduler {
  async endTimeChanged(): Promise<void> {}
}
