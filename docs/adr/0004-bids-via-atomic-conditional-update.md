# Bids are placed with an atomic conditional update, not row locks

Two Bids arriving at the same moment must never both succeed against the same Current Bid. Inside one transaction, a Bid runs a single conditional UPDATE on the Auction: only if it is Active, before its end time, and the new amount meets the Starting Bid or Minimum Increment rule does it set the new Current Bid. The Bid row is inserted, and any Extension applied, only if exactly one row was updated. Postgres row-level locking on the UPDATE serialises competing Bids. We get that guarantee in plain Prisma, with no `SELECT … FOR UPDATE` via raw SQL and no serializable-isolation retry loops. A dedicated concurrency test fires parallel Bids and asserts that exactly one wins at each amount.

## Considered Options

- **`SELECT … FOR UPDATE` in an interactive transaction**: correct, but needs `$queryRaw` and holds the lock across application code.
- **Serializable isolation with retries**: correct, but adds retry logic and gives poor behaviour under contention at the end of an Auction.
