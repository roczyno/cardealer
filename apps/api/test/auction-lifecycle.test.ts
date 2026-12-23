import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { AuctionJob } from "../src/modules/auctions/auction-jobs.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

const MINUTE = 60 * 1000;

type TestApp = ReturnType<typeof createTestApp>;
const eventTypes = (app: TestApp) => app.auctionEvents.published.map((event) => event.type);

describe("start job", () => {
  it("makes a Scheduled Auction Active at its start time and announces it", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { status: "SCHEDULED" });

    await app.jobs.runDue();
    expect(app.auctionEvents.published).toEqual([]);

    startAuction(app, auction);
    await app.jobs.runDue();

    expect(app.auctionEvents.published).toEqual([
      { type: "AUCTION_STARTED", auctionId: auction.id, startsAt: new Date(auction.startsAt), endsAt: new Date(auction.endsAt) },
    ]);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "ACTIVE" });
  });
});

describe("close job", () => {
  it("at the end time, records the holder of the Current Bid as Winner and announces the close", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);

    reachEndTime(app, auction);
    await app.jobs.runDue();

    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({
      status: "CLOSED",
      closeReason: "ENDED",
      closedAt: auction.endsAt,
      outcome: "WINNER",
      currentBid: 5_100_000,
    });
    expect(app.auctionEvents.published.at(-1)).toEqual({
      type: "AUCTION_CLOSED",
      auctionId: auction.id,
      closeReason: "ENDED",
      winnerId: esi.user.id,
      currentBid: 5_100_000,
      closedAt: new Date(auction.endsAt),
    });
  });

  it("marks an Auction with no Bids Unsold", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    reachEndTime(app, auction);
    await app.jobs.runDue();

    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({
      status: "CLOSED",
      closeReason: "ENDED",
      outcome: "UNSOLD",
      currentBid: null,
    });
    expect(app.auctionEvents.published).toEqual([
      expect.objectContaining({ type: "AUCTION_CLOSED", auctionId: auction.id, winnerId: null, currentBid: null }),
    ]);
  });

  it("does nothing before the end time", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    app.clock.set(new Date(new Date(auction.endsAt).getTime() - 1));
    await app.jobs.run(AuctionJob.close, { auctionId: auction.id });

    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "ACTIVE", outcome: null });
    expect(eventTypes(app)).toEqual(["BID_PLACED"]);
  });

  it("changes nothing when it runs again (a retry or a duplicate)", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    reachEndTime(app, auction);
    await app.jobs.runDue();
    const closed = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;

    app.clock.advanceBy(5 * MINUTE);
    await app.jobs.run(AuctionJob.close, { auctionId: auction.id });
    await app.jobs.run(AuctionJob.close, { auctionId: auction.id });

    const again = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;
    expect({ ...again, serverTime: undefined }).toEqual({ ...closed, serverTime: undefined });
    expect(eventTypes(app)).toEqual(["BID_PLACED", "AUCTION_CLOSED"]);
  });

  it("rejects a late Bid before the job has run, and the Winner stays the earlier Bidder", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    reachEndTime(app, auction);
    const late = await placeBid(app, auction, await logInAs(app, esi.user), 5_100_000);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("AUCTION_CLOSED");
    await app.jobs.runDue();

    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ outcome: "WINNER", currentBid: 5_000_000 });
    expect(app.auctionEvents.published.at(-1)).toMatchObject({ type: "AUCTION_CLOSED", winnerId: kofi.user.id });
  });

  it("follows an Extension: the job for the old end time does nothing, the Auction closes at the new one", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const endsAt = new Date(auction.endsAt).getTime();
    const kofi = await signIn(app);
    app.clock.set(new Date(endsAt - MINUTE));
    const bid = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000).expect(201);
    expect(bid.body.extended).toBe(true);

    app.clock.set(new Date(endsAt));
    await app.jobs.runDue();
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "ACTIVE", outcome: null });

    app.clock.set(new Date(endsAt + 2 * MINUTE));
    await app.jobs.runDue();
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({
      status: "CLOSED",
      outcome: "WINNER",
      closedAt: new Date(endsAt + 2 * MINUTE).toISOString(),
    });
  });

  it("leaves Auctions already closed by Buy Now or by the Seller as they are", async () => {
    const app = createTestApp();
    const { auction: bought } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const { auction: withdrawn, seller } = await createAuction(app);
    const kofi = await signIn(app);
    await buyNow(app, bought, kofi).expect(200);
    await app.http.post(`/api/v1/auctions/${withdrawn.id}/close`).set(seller.auth).expect(200);

    reachEndTime(app, bought);
    await app.jobs.runDue();

    expect((await app.http.get(`/api/v1/auctions/${bought.id}`)).body).toMatchObject({ closeReason: "BUY_NOW", outcome: "WINNER" });
    expect((await app.http.get(`/api/v1/auctions/${withdrawn.id}`)).body).toMatchObject({ closeReason: "SELLER_CLOSED", outcome: "UNSOLD" });
    expect(eventTypes(app).filter((type) => type === "AUCTION_CLOSED")).toHaveLength(2);
  });
});
