# CarDealer

An online marketplace where people sell cars to the highest bidder through timed auctions.

## Auctions

**Auction**:
A timed sale of exactly one Vehicle by a Seller, open for Bids between its start and end time.
_Avoid_: Listing, product, item, lot

**Vehicle**:
The car being sold in an Auction, described by its make, model, year, mileage, transmission, fuel type, body type, engine size, colour, condition and photos.
_Avoid_: Car (in code), product, item

**Seller**:
The user who created an Auction. A role relative to one Auction, not a kind of account.
_Avoid_: Owner, auctioneer, vendor

**Scheduled**:
The state of an Auction whose start time has not yet arrived: visible, but not accepting Bids.

**Active**:
The state of an Auction between its start and end time, while it accepts Bids.
_Avoid_: Open, live

**Closed**:
The state of an Auction that no longer accepts Bids, because its end time passed, it was bought with Buy Now, or the Seller closed it before any Bid.
_Avoid_: Ended, finished, expired

**Removed**:
The state of an Auction taken down by an Admin, or because its Seller was Suspended; it has no Winner and no Sale, whatever Bids it had, and is hidden from every public list.
_Avoid_: Deleted, banned

**Location**:
Where a Vehicle can be inspected, given as one of Ghana's regions plus a city or town.

**Cover Photo**:
The first of an Auction's 1 to 20 photos, shown wherever the Auction appears in a list. The Seller chooses it by ordering the photos.
_Avoid_: Thumbnail, main image

**Unsold**:
A Closed Auction that received no Bids and therefore has no Winner.

## Bidding

**Bid**:
A binding offer by a Bidder to buy the Vehicle at a stated amount.
_Avoid_: Offer

**Bidder**:
A user who has placed at least one Bid on an Auction. A Seller can never be a Bidder on their own Auction.
_Avoid_: Buyer (until they win)

**Starting Bid**:
The lowest amount the first Bid on an Auction may be.
_Avoid_: Minimum price, reserve

**Current Bid**:
The amount of the highest Bid on an Auction so far.
_Avoid_: Highest price, current price

**Minimum Increment**:
The platform-wide amount by which every Bid after the first must exceed the Current Bid.

**Buy Now Price**:
An optional fixed price at which a user can end an Auction immediately and become its Winner, available only while the Current Bid is below it.

**Buy Now**:
The act of purchasing a Vehicle at its Buy Now Price, which closes the Auction at once.
_Avoid_: Instant buy

**Voided Bid**:
A Bid cancelled because its Bidder was suspended; it no longer counts toward the Current Bid. Bids cannot otherwise be withdrawn.
_Avoid_: Retracted bid, cancelled bid

**Winner**:
The Bidder holding the highest Bid when an Auction closes, or the user who used Buy Now.
_Avoid_: Buyer, highest bidder

**Extension**:
A push-back of an Auction's end time, triggered when a Bid arrives in its final minutes, so that last-second Bids can be answered.
_Avoid_: Overtime, sniping protection

## After the Auction

**Sale**:
The agreement between a Winner and a Seller to complete the purchase of a Vehicle at the winning amount, settled off-platform.
_Avoid_: Order, transaction, deal

**Completed**:
The state of a Sale that both parties confirm went through.

**Fell Through**:
The state of a Sale that did not go through after the Auction closed.
_Avoid_: Cancelled, failed

**Rating**:
A 1–5 score with a comment that the Winner and Seller of a Completed Sale give each other.
_Avoid_: Review, feedback

**Reputation**:
A user's standing as shown to others: their average Rating and their Completion Rate.

**Completion Rate**:
The share of a user's Sales that reached Completed rather than Fell Through.

**Sell-through Rate**:
The share of a Seller's Closed Auctions that ended with a Winner (Unsold ones count against it; Removed ones not at all).

**View**:
One viewer opening an Auction's page, counted at most once per viewer per day. The Seller's own visits are not Views.
_Avoid_: Hit, impression

## Selling Plans

**Plan**:
The tier a Seller is on, setting how many of their Auctions may be Scheduled or Active at once: Free (1), Standard (5) or Premium (unlimited), and their daily AI Quota. A Seller without a running Subscription is on Free.
_Avoid_: Subscription tier, package

**Subscription**:
A Seller's paid period on a Plan other than Free, starting from a verified payment. It **lapses** when the period ends: the Seller is back on Free, their existing Auctions run to their end, and only new ones are held to the Free limit.

**Payment**:
One purchase of a paid Plan through Paystack, for the price set on the server. It is **Pending** until Paystack's signed webhook (or the server's own verify call) settles it as **Paid** or **Failed**; only a Paid one creates, renews or upgrades the Subscription, once. A Failed Payment the payer retries on the same checkout still becomes Paid when Paystack confirms the charge (unless the account was deleted). A Paid Payment is also its receipt.
_Avoid_: Order, transaction (Paystack's word for its side of it)

**Renewal**:
Buying the Plan you are already on while it runs: the new days are added to the current end. Buying a higher Plan is an **upgrade**: a new period starts at once, with no proration.

**Featured**:
An Active Auction by a Premium Seller, eligible for prominent placement on the home page.
_Avoid_: Promoted, sponsored

## Users and Trust

**Verified User**:
A user whose email address has been confirmed; only Verified Users can bid or sell.

**Sign-in Method**:
A way a user can log in to their account: email and password, or Google. An account has at least one, and may have both.
_Avoid_: Provider, login type

**Deleted user**:
What everyone sees in place of a user who deleted their account. The account is anonymised, not erased, so the Bids, Sales, Ratings and messages it took part in stay as they were.
_Avoid_: Removed user, former user, anonymous

**Conversation**:
A private message thread about one Auction between its Seller and one other user.
_Avoid_: Chat, thread, DM

**Enquirer**:
The user other than the Seller in a Conversation: whoever asked the Seller about the Auction, or its Winner once a Sale opens the Conversation.
_Avoid_: Buyer, customer

**Watchlist**:
The set of Auctions a user has chosen to follow, so they are notified as each one nears its end and closes.
_Avoid_: Favourites, saved

**Report**:
A user's complaint that an Auction breaks the rules, waiting for an Admin to review it.
_Avoid_: Flag, complaint

**Admin**:
A platform operator who can suspend users and remove Auctions.
_Avoid_: Moderator, staff

**Suspended**:
The state of a user an Admin has locked out: they can't log in, their Scheduled and Active Auctions are Removed and their Bids on Active Auctions are Voided Bids. Unsuspending restores access only.
_Avoid_: Banned, blocked

**Audit log**:
The permanent record of every admin action (dismissing a Report, removing an Auction, suspending or unsuspending a user), with who did it, why and what followed.
_Avoid_: Activity log, history

**Suggestion**:
AI-generated content (Vehicle details, description, prices, search filters) shown to a user, which takes effect only once that user accepts it.
_Avoid_: Auto-fill, prediction

**AI Quota**:
How many AI requests (all AI features together) a user may make per day, set by their Plan: Free 10, Standard 50, Premium 200. It resets at midnight Ghana time (UTC); requests that fail because AI is unavailable don't count.
_Avoid_: Credits, tokens

## Money

**Platform Currency**:
The single currency in which all prices, Bids and payments on the platform are expressed.
