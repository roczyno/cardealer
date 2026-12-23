# Deleting an Auction never erases other users' records

The spec lets a Seller close (as Unsold) or delete their Auction only before its first Bid. Deleting erases the Auction row, and other rows hang off it: Conversations (with other users' messages) and Reports (waiting in the Admin queue). We chose: **a Seller can delete an Auction only while nothing of other users depends on it.** Besides no Bids and no Winner, that means no Conversation about it and no Report still Open. Otherwise the delete is refused with 409 `AUCTION_NOT_DELETABLE`, and the Seller can close it instead, which keeps everything.

- Deleting with a Conversation would erase the other user's messages; deleting with an Open Report would let a Seller clear a complaint before an Admin reads it. Neither is the Seller's to throw away.
- A dismissed Report no longer needs an Admin; it goes with the Auction (the Audit log keeps its own copy by id and label).
- The check is part of the one conditional delete. A Conversation started in the same instant still holds the Auction by a `RESTRICT` foreign key, and that violation is reported as the same 409, never a 500.

## Consequences

- One message from a curious user is enough to make an Auction closable only. Closing gives the Seller what they need (the Auction stops accepting Bids and is listed as Unsold).
- Watchlist entries and Views are the Auction's own data and still go with it.
