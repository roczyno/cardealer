import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
interface Bidder {
  auth: Record<string, string>;
}

/**
 * Places a Bid through POST /auctions/:id/bids and returns the raw response:
 *
 *     await placeBid(app, auction, kofi, 5_000_000).expect(201);
 */
export function placeBid(app: TestApp, auction: { id: string }, bidder: Bidder | null, amount: unknown) {
  const request = app.http.post(`/api/v1/auctions/${auction.id}/bids`);
  if (bidder) request.set(bidder.auth);
  return request.send({ amount });
}

/** Uses Buy Now through POST /auctions/:id/buy-now and returns the raw response. */
export function buyNow(app: TestApp, auction: { id: string }, bidder: Bidder | null) {
  const request = app.http.post(`/api/v1/auctions/${auction.id}/buy-now`);
  if (bidder) request.set(bidder.auth);
  return request.send();
}

/** The Auction's Bid history through GET /auctions/:id/bids (newest first). */
export async function bidHistory(app: TestApp, auction: { id: string }) {
  const response = await app.http.get(`/api/v1/auctions/${auction.id}/bids`).expect(200);
  return response.body.items as Array<{ id: string; amount: number; bidder: { id: string; displayName: string }; buyNow: boolean }>;
}
