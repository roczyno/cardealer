# Account deletion anonymises the user instead of erasing them

A user can delete their own account. We keep the user row and anonymise it to "Deleted user" (placeholder email at the reserved `deleted.invalid` domain; no password, phone, Google identity or Admin role) instead of deleting it. Bids, Sales, Ratings, Messages and paid Payments point at the user, and they are other people's history too: a Seller's Completion Rate, a Winner's Ratings, a Bid history and a Conversation must read the same after the other party leaves. Erasing the row would either cascade into that history or leave it pointing at nobody.

Deleting is refused while the user still has obligations others depend on: an Auction they sell that is not Closed, a Current Bid they hold on an Active Auction (Bids are binding), or a Pending Sale (including a Closed Auction whose Sale is about to open). They settle those first (close before the first Bid, wait for the end, confirm or mark Fell Through), so deletion never removes an Auction, voids a Bid or abandons a Sale.

## Consequences

- Everything personal goes: names, email, phone, sign-in methods, sessions (and their live connections), notifications, email settings and the Watchlist. A checkout left open is marked failed so a late payment buys no Plan (a charge that still goes through is refunded by hand).
- Conversations with a Deleted user stay readable to the other participant but take no new messages, and nobody can start one with a Deleted user (409 `PARTICIPANT_DELETED`). Notifications are never sent to a Deleted user.
- The other party may still rate a Deleted user within the usual window; a Deleted user's public profile shows "Deleted user" with their Reputation.
- The email is freed, so the same person can sign up again (or sign in with the same Google account) as a new, unrelated account.
- A request already past authentication when the deletion commits (e.g. a Bid in flight) can still complete; the window is a single request.
