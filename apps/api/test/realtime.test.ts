import { RealtimeRoom } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { connect, join, listen, record } from "./support/realtime.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

describe("Auction rooms", () => {
  it("let an anonymous socket follow an Auction's Bids as they are placed", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const socket = await connect(origin);
    const events = record(socket);
    expect(await join(socket, RealtimeRoom.auction(auction.id))).toEqual({ ok: true });

    const response = await placeBid(app, auction, await signIn(app), 5_000_000).expect(201);

    expect(await events.next()).toEqual({
      event: "BID_PLACED",
      message: {
        auctionId: auction.id,
        bid: response.body.bid,
        currentBid: 5_000_000,
        bidCount: 1,
        minimumBid: 5_010_000,
        buyNowAvailable: true,
        endsAt: auction.endsAt,
        extended: false,
        serverTime: app.clock.now().toISOString(),
      },
    });
  });
});
