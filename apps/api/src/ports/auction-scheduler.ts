/**
 * The Auction lifecycle jobs (ADR-0005, #22). Called after the change has committed; failures are
 * logged, not returned to the user, so implementations must be idempotent and the recovery sweep
 * must catch anything missed.
 */
export interface AuctionScheduler {
  /** The end time moved (an Extension): the close job must run at `endsAt`, not at the old end time. */
  endTimeChanged(auctionId: string, endsAt: Date): Promise<void>;
}
