# Moderation never rewinds an Auction

Admins can remove an Auction and suspend a user (spec 6.1). Suspension voids the user's Bids on Active Auctions. We had to decide how far those changes reach back. We chose this: moderation changes only what has not happened yet, and keeps everything else as it was.

- **Removal is final and only for open Auctions.** Removal is one conditional update on a Scheduled or Active Auction (stored status open, end time not yet passed). That makes the Auction Removed: no Winner, no Sale, hidden from every public list, still readable by link so its Seller and Bidders can see why. A Closed Auction (including one past its end time that the close job hasn't finalised yet) can't be removed, because its Sale belongs to its parties.
- **Voiding recomputes the bidding state from the valid Bids that are left.** The Current Bid and high Bidder come from the highest remaining valid Bid, and the Bid count counts only valid Bids. Voided Bids stay in the table (with `voided_at`) for the record. The unique `(auction_id, amount)` index covers only valid Bids, so a voided amount can be bid again.
- **The end time is kept.** If a voided Bid caused an Extension, the extended end time stays. We never move an end time earlier: Bidders may already be planning around it, the close job has already been rescheduled for it, and an earlier end could close an Auction at once, or before anyone could react to the new Current Bid. The cost is at most a few extra minutes of bidding.
- **Unsuspending restores access only.** Removed Auctions and Voided Bids stay as they are.
- **Ordering.** A suspension locks the user's row `FOR UPDATE` before it changes anything. Bids, Buy Now, Auction creation and sign-in take the same row `FOR SHARE` (`lockUnlessSuspended`). So a Bid either commits before the suspension, which then voids it, or it sees the suspension and is refused. Voiding locks each Auction row as a Bid does (ADR-0004).

## Consequences

- An Auction that is past its end time but not yet finalised runs its normal course even when its Seller is suspended: its Sale still opens.
- Never "restore" a Removed Auction or un-void a Bid. Any such feature would have to answer who wins and what happens to Bids placed since, which this decision avoids.
