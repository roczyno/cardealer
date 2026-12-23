import { RealtimeRoom } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { connect, join, leave, listen, record } from "./support/realtime.ts";
import { logInAs, signIn } from "./support/sessions.ts";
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

describe("Auction rooms hear about", () => {
  it("an Extension: the Bid placed carries the new end time", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app);
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(auction.id));
    app.clock.set(new Date(new Date(auction.endsAt).getTime() - 60 * 1000));

    await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000).expect(201);

    expect(await events.next()).toMatchObject({
      event: "BID_PLACED",
      message: { extended: true, endsAt: new Date(new Date(auction.endsAt).getTime() + 2 * 60 * 1000).toISOString() },
    });
  });

  it("a Scheduled Auction becoming Active", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction } = await createAuction(app, { status: "SCHEDULED" });
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(auction.id));

    startAuction(app, auction);
    await app.jobs.runDue();

    expect(await events.next()).toEqual({
      event: "AUCTION_STARTED",
      message: { auctionId: auction.id, status: "ACTIVE", startsAt: auction.startsAt, endsAt: auction.endsAt, serverTime: auction.startsAt },
    });
  });

  it("closing with a Winner at the end time", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(auction.id));

    reachEndTime(app, auction);
    await app.jobs.runDue();

    expect(await events.next()).toEqual({
      event: "AUCTION_CLOSED",
      message: {
        auctionId: auction.id,
        status: "CLOSED",
        closeReason: "ENDED",
        outcome: "WINNER",
        winnerId: kofi.user.id,
        currentBid: 5_000_000,
        closedAt: auction.endsAt,
        serverTime: auction.endsAt,
      },
    });
  });

  it("closing Unsold, when the Seller closes it", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction, seller } = await createAuction(app);
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(auction.id));

    await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);

    expect(await events.next()).toMatchObject({
      event: "AUCTION_CLOSED",
      message: { closeReason: "SELLER_CLOSED", outcome: "UNSOLD", winnerId: null, currentBid: null },
    });
  });

  it("Buy Now: the Bid, then the close", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const esi = await signIn(app);
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(auction.id));

    await buyNow(app, auction, esi).expect(200);

    expect(await events.next()).toMatchObject({
      event: "BID_PLACED",
      message: { currentBid: 9_000_000, bid: { buyNow: true }, buyNowAvailable: false },
    });
    expect(await events.next()).toMatchObject({
      event: "AUCTION_CLOSED",
      message: { closeReason: "BUY_NOW", outcome: "WINNER", winnerId: esi.user.id, currentBid: 9_000_000 },
    });
  });
});

describe("connections", () => {
  it("accept a signed-in user's access token", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);

    const socket = await connect(origin, { token: ama.accessToken });

    expect(socket.connected).toBe(true);
  });

  it("refuse a malformed, expired or logged-out token, so the client refreshes and reconnects", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);
    const kofi = await signIn(app);
    await app.http.post("/api/v1/auth/logout").set(kofi.auth).expect(204);

    const refusals = await Promise.all(
      ["not-a-jwt", kofi.accessToken].map((token) => connect(origin, { token }).then(() => null, (error: unknown) => error)),
    );
    app.clock.advanceBy(16 * 60 * 1000);
    refusals.push(await connect(origin, { token: ama.accessToken }).then(() => null, (error: unknown) => error));

    for (const refusal of refusals) {
      expect(refusal).toMatchObject({ message: "Your session has ended. Log in again.", data: { code: "UNAUTHENTICATED" } });
    }
  });
});

describe("joining rooms", () => {
  it("refuses unknown Auctions and room kinds", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const socket = await connect(origin);

    expect(await join(socket, RealtimeRoom.auction("7f1d2c3b-0000-4000-8000-000000000000"))).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
    expect(await join(socket, "auction:not-a-uuid")).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
    expect(await join(socket, "lobby:everyone")).toMatchObject({ ok: false, code: "INVALID_ROOM" });
    expect(await join(socket, "auction")).toMatchObject({ ok: false, code: "INVALID_ROOM" });
  });

  it("sends a socket only the events of the rooms it is in", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction: followed } = await createAuction(app);
    const { auction: other } = await createAuction(app);
    const socket = await connect(origin);
    const events = record(socket);
    await join(socket, RealtimeRoom.auction(followed.id));

    await placeBid(app, other, await signIn(app), 5_000_000).expect(201);
    await placeBid(app, followed, await signIn(app), 6_000_000).expect(201);

    expect(await events.next()).toMatchObject({ event: "BID_PLACED", message: { auctionId: followed.id, currentBid: 6_000_000 } });

    expect(await leave(socket, RealtimeRoom.auction(followed.id))).toEqual({ ok: true });
    await join(socket, RealtimeRoom.auction(other.id));
    await placeBid(app, followed, await signIn(app), 7_000_000).expect(201);
    await placeBid(app, other, await signIn(app), 5_500_000).expect(201);

    expect(await events.next()).toMatchObject({ event: "BID_PLACED", message: { auctionId: other.id, currentBid: 5_500_000 } });
    expect(events.received).toHaveLength(2);
  });
});
