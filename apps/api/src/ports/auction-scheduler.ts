/**
 * The Auction lifecycle jobs (ADR-0005). Called after the change has committed; failures are
 * logged, not returned to the user, so the jobs are idempotent and the recovery sweep (startup and
 * every minute) finalises anything a lost job missed.
 */
export interface AuctionScheduler {
  /** A new Auction: Scheduled ones become Active at `startsAt`; every one closes at `endsAt`. */
  auctionCreated(auction: { id: string; status: "SCHEDULED" | "ACTIVE"; startsAt: Date; endsAt: Date }): Promise<void>;
  /** The end time moved (an Extension): the close job must run at `endsAt`, not at the old end time. */
  endTimeChanged(auctionId: string, endsAt: Date): Promise<void>;
  /** The Auction was finalised as Closed (any reason): queue its after-close work (Sale, notifications). */
  auctionClosed(auctionId: string): Promise<void>;
}
