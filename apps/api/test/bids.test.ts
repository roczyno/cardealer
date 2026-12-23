import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

describe("placing a Bid", () => {
  it("accepts a first Bid at the Starting Bid and makes it the Current Bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });

    const response = await placeBid(app, auction, kofi, 5_000_000);

    expect(response.status).toBe(201);
    expect(response.body.bid).toEqual({
      id: expect.any(String),
      amount: 5_000_000,
      bidder: { id: kofi.user.id, displayName: "Kofi B." },
      buyNow: false,
      placedAt: "2026-01-01T09:00:00.000Z",
    });
    expect(response.body.auction).toMatchObject({ id: auction.id, currentBid: 5_000_000, bidCount: 1, minimumBid: 5_010_000 });
    const read = await app.http.get(`/api/v1/auctions/${auction.id}`);
    expect(read.body).toMatchObject({ currentBid: 5_000_000, bidCount: 1 });
  });
});
