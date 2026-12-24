import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { bidHistory, buyNow, placeBid } from "./support/bids.ts";
import { logInAs, signIn } from "./support/sessions.ts";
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

  it("accepts a later Bid at exactly the Current Bid plus the Minimum Increment (GHS 100)", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    const response = await placeBid(app, auction, esi, 5_010_000);

    expect(response.status).toBe(201);
    expect(response.body.auction).toMatchObject({ currentBid: 5_010_000, bidCount: 2, minimumBid: 5_020_000 });
  });

  it("refuses a first Bid below the Starting Bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });

    const response = await placeBid(app, auction, await signIn(app), 4_999_999);

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({ code: "BID_BELOW_STARTING_BID", details: { minimumBid: 5_000_000 } });
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ currentBid: null, bidCount: 0 });
  });

  it("refuses a later Bid below the Current Bid plus the Minimum Increment", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    for (const amount of [5_000_000, 5_009_999]) {
      const response = await placeBid(app, auction, esi, amount);
      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ code: "BID_BELOW_MINIMUM_INCREMENT", details: { minimumBid: 5_010_000 } });
    }
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ currentBid: 5_000_000, bidCount: 1 });
  });

  it("uses the configured Minimum Increment", async () => {
    const app = createTestApp({ env: { MINIMUM_INCREMENT_PESEWAS: "50000" } });
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    expect((await placeBid(app, auction, esi, 5_040_000)).body.details).toEqual({ minimumBid: 5_050_000 });
    await placeBid(app, auction, esi, 5_050_000).expect(201);
  });

  it("refuses a Bid from the Seller on their own Auction", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);

    const response = await placeBid(app, auction, seller, 5_000_000);

    expect(response.status).toBe(403);
    expect(response.body.code).toBe("SELLER_CANNOT_BID");
  });

  it("refuses a Bid from the Bidder who already holds the Current Bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    const response = await placeBid(app, auction, kofi, 6_000_000);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("ALREADY_HIGHEST_BIDDER");
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body.currentBid).toBe(5_000_000);
  });

  it("lets an outbid Bidder bid again", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);

    await placeBid(app, auction, kofi, 5_200_000).expect(201);
  });

  it("refuses Bids while the Auction is Scheduled, and accepts them from its start time", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { status: "SCHEDULED" });
    const kofi = await signIn(app);

    const early = await placeBid(app, auction, kofi, 5_000_000);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe("AUCTION_NOT_STARTED");

    startAuction(app, auction);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
  });

  it("refuses a late Bid at the end time, even though no close job has run", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    reachEndTime(app, auction);

    const response = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("AUCTION_CLOSED");
    expect(await bidHistory(app, auction)).toEqual([]);
  });

  it("refuses Bids on an Auction the Seller closed", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);

    const response = await placeBid(app, auction, await signIn(app), 5_000_000);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("AUCTION_CLOSED");
  });

  it("only lets Verified Users bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    const unverified = await placeBid(app, auction, await signIn(app, { verified: false }), 5_000_000);
    expect(unverified.status).toBe(403);
    expect(unverified.body.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await placeBid(app, auction, null, 5_000_000)).status).toBe(401);
  });

  it("validates the amount: whole pesewas, above zero, at most GHS 10,000,000", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);

    for (const amount of [5_000_000.5, 0, -100, 1_000_000_001, "5000000", null]) {
      const response = await placeBid(app, auction, kofi, amount);
      expect(response.status, `amount ${amount}`).toBe(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
    }
  });

  it("answers 404 for an unknown Auction", async () => {
    const app = createTestApp();
    const kofi = await signIn(app);

    for (const id of ["0190f5c1-0000-7000-8000-000000000000", "not-a-uuid"]) {
      const response = await placeBid(app, { id }, kofi, 5_000_000);
      expect(response.status).toBe(404);
      expect(response.body.code).toBe("AUCTION_NOT_FOUND");
    }
  });

  it("limits how fast one user can bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app);

    for (let i = 0; i < 20; i++) await placeBid(app, auction, kofi, 100).expect(422);
    const limited = await placeBid(app, auction, kofi, 5_000_000);

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");
    expect(limited.get("Retry-After")).toBeDefined();
    app.clock.advanceBy(60 * 1000);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
  });
});

describe("Bid history", () => {
  it("lists every Bid newest first, with the Bidder's display name only", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    const esi = await signIn(app, { firstName: "Esi", lastName: "Owusu" });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    app.clock.advanceBy(60 * 1000);
    await placeBid(app, auction, esi, 5_500_000).expect(201);
    app.clock.advanceBy(60 * 1000);
    await placeBid(app, auction, kofi, 6_000_000).expect(201);

    const response = await app.http.get(`/api/v1/auctions/${auction.id}/bids`);

    expect(response.status).toBe(200);
    const kofiB = { id: kofi.user.id, displayName: "Kofi B." };
    const esiO = { id: esi.user.id, displayName: "Esi O." };
    expect(response.body.items).toEqual([
      { id: expect.any(String), amount: 6_000_000, bidder: kofiB, buyNow: false, placedAt: "2026-01-01T09:02:00.000Z" },
      { id: expect.any(String), amount: 5_500_000, bidder: esiO, buyNow: false, placedAt: "2026-01-01T09:01:00.000Z" },
      { id: expect.any(String), amount: 5_000_000, bidder: kofiB, buyNow: false, placedAt: "2026-01-01T09:00:00.000Z" },
    ]);
    expect(JSON.stringify(response.body)).not.toContain(kofi.user.email);
    expect(JSON.stringify(response.body)).not.toContain("Boateng");
  });

  it("returns only the newest Bids when given a limit", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    await placeBid(app, auction, kofi, 5_200_000).expect(201);

    const response = await app.http.get(`/api/v1/auctions/${auction.id}/bids?limit=2`).expect(200);

    expect(response.body.items.map((bid: { amount: number }) => bid.amount)).toEqual([5_200_000, 5_100_000]);
    await app.http.get(`/api/v1/auctions/${auction.id}/bids?limit=0`).expect(400);
  });

  it("answers 404 for an unknown Auction", async () => {
    const app = createTestApp();
    const response = await app.http.get("/api/v1/auctions/0190f5c1-0000-7000-8000-000000000000/bids");
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("AUCTION_NOT_FOUND");
  });
});

describe("Extension", () => {
  const MINUTE = 60 * 1000;

  it("pushes the end time back 2 minutes when a Bid lands in the final 2 minutes, and reschedules the close job", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const endsAt = new Date(auction.endsAt).getTime();
    const kofi = await signIn(app);
    app.clock.set(new Date(endsAt - 2 * MINUTE));

    const response = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000);

    expect(response.status).toBe(201);
    const extendedTo = new Date(endsAt + 2 * MINUTE).toISOString();
    expect(response.body).toMatchObject({ extended: true, auction: { endsAt: extendedTo, timeLeft: 4 * MINUTE } });
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body.endsAt).toBe(extendedTo);
    expect(app.jobs.pending).toContainEqual({ name: "auction-close", data: { auctionId: auction.id }, runAt: new Date(extendedTo) });
    expect(app.auctionEvents.published).toContainEqual(
      expect.objectContaining({ type: "BID_PLACED", auctionId: auction.id, extended: true, endsAt: new Date(extendedTo) }),
    );
  });

  it("lets Bids keep coming after the original end time while the Extension runs", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const endsAt = new Date(auction.endsAt).getTime();
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    app.clock.set(new Date(endsAt - 30 * 1000));
    await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000).expect(201);

    app.clock.set(new Date(endsAt + MINUTE));
    const late = await placeBid(app, auction, await logInAs(app, esi.user), 5_100_000);

    expect(late.status).toBe(201);
    expect(late.body.auction.endsAt).toBe(new Date(endsAt + 4 * MINUTE).toISOString());
  });

  it("leaves the end time alone for a Bid before the final 2 minutes", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app);
    app.clock.set(new Date(new Date(auction.endsAt).getTime() - 2 * MINUTE - 1));

    const response = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000);

    expect(response.body).toMatchObject({ extended: false, auction: { endsAt: auction.endsAt } });
    expect(app.jobs.pending.filter((job) => job.name === "auction-close").map((job) => job.runAt)).toEqual([new Date(auction.endsAt)]);
  });

  it("uses the configured Extension window and length", async () => {
    const app = createTestApp({ env: { AUCTION_EXTENSION_WINDOW_MINUTES: "5", AUCTION_EXTENSION_MINUTES: "10" } });
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const endsAt = new Date(auction.endsAt).getTime();
    const kofi = await signIn(app);
    app.clock.set(new Date(endsAt - 5 * MINUTE));

    const response = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000);

    expect(response.body.auction.endsAt).toBe(new Date(endsAt + 10 * MINUTE).toISOString());
  });
});

describe("Buy Now", () => {
  it("buys at exactly the Buy Now Price, closes the Auction and makes the buyer the Winner", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app, { firstName: "Esi", lastName: "Owusu" })];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    const response = await buyNow(app, auction, esi);

    expect(response.status).toBe(200);
    expect(response.body.bid).toMatchObject({ amount: 9_000_000, buyNow: true, bidder: { id: esi.user.id, displayName: "Esi O." } });
    const read = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;
    expect(read).toMatchObject({
      status: "CLOSED",
      closeReason: "BUY_NOW",
      closedAt: "2026-01-01T09:00:00.000Z",
      outcome: "WINNER",
      currentBid: 9_000_000,
      bidCount: 2,
      buyNowAvailable: false,
      timeLeft: 0,
    });
    expect(response.body.auction).toEqual({ ...read, serverTime: response.body.auction.serverTime });
    expect((await bidHistory(app, auction)).map((bid) => [bid.amount, bid.buyNow])).toEqual([
      [9_000_000, true],
      [5_000_000, false],
    ]);
    expect(app.auctionEvents.published.map((event) => event.type)).toEqual(["BID_PLACED", "BID_PLACED", "AUCTION_CLOSED"]);
    expect(app.auctionEvents.published.at(-1)).toMatchObject({ closeReason: "BUY_NOW", winnerId: esi.user.id, currentBid: 9_000_000 });
  });

  it("is available before any Bid, and to the Bidder holding the Current Bid", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const { auction: other } = await createAuction(app);
    const kofi = await signIn(app);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body.buyNowAvailable).toBe(true);

    await buyNow(app, auction, kofi).expect(200);
    await placeBid(app, other, kofi, 5_000_000).expect(201);
    await buyNow(app, other, kofi).expect(200);
  });

  it("is unavailable once the Current Bid reaches the Buy Now Price", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 9_000_000).expect(201);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "ACTIVE", buyNowAvailable: false });

    const response = await buyNow(app, auction, esi);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("BUY_NOW_UNAVAILABLE");
  });

  it("is unavailable on an Auction without a Buy Now Price", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { buyNowPrice: null } });

    const response = await buyNow(app, auction, await signIn(app));

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("BUY_NOW_UNAVAILABLE");
  });

  it("is refused to the Seller, before the start, after the end and once bought", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { status: "SCHEDULED" });
    const [kofi, esi] = [await signIn(app), await signIn(app)];

    expect((await buyNow(app, auction, kofi)).body.code).toBe("AUCTION_NOT_STARTED");
    startAuction(app, auction);
    expect((await buyNow(app, auction, seller)).body.code).toBe("SELLER_CANNOT_BID");
    await buyNow(app, auction, kofi).expect(200);
    const again = await buyNow(app, auction, esi);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("AUCTION_CLOSED");
    expect((await placeBid(app, auction, esi, 9_500_000)).body.code).toBe("AUCTION_CLOSED");

    const { auction: ended } = await createAuction(app, { seller: await logInAs(app, seller.user) });
    reachEndTime(app, ended);
    expect((await buyNow(app, ended, await logInAs(app, esi.user))).body.code).toBe("AUCTION_CLOSED");
  });

  it("keeps the Seller from closing or deleting a bought Auction", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await buyNow(app, auction, await signIn(app)).expect(200);

    expect((await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth)).body.code).toBe("AUCTION_HAS_BIDS");
    expect((await app.http.delete(`/api/v1/auctions/${auction.id}`).set(seller.auth)).body.code).toBe("AUCTION_HAS_BIDS");
  });

  it("only lets Verified Users use it", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    expect((await buyNow(app, auction, await signIn(app, { verified: false }))).body.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await buyNow(app, auction, null)).status).toBe(401);
    expect((await buyNow(app, { id: "0190f5c1-0000-7000-8000-000000000000" }, await signIn(app))).status).toBe(404);
  });
});

describe("concurrency (ADR-0004)", () => {
  const BIDDERS = 10;

  it("accepts exactly one of many parallel Bids at the same amount", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const bidders = await Promise.all(Array.from({ length: BIDDERS }, () => signIn(app)));

    const responses = await Promise.all(bidders.map((bidder) => placeBid(app, auction, bidder, 5_000_000)));

    const accepted = responses.filter((response) => response.status === 201);
    expect(accepted).toHaveLength(1);
    for (const refused of responses.filter((response) => response.status !== 201)) {
      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe("BID_BELOW_MINIMUM_INCREMENT");
    }
    const winner = accepted[0]?.body.bid.bidder.id;
    expect(await bidHistory(app, auction)).toEqual([
      expect.objectContaining({ amount: 5_000_000, bidder: expect.objectContaining({ id: winner }) }),
    ]);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ currentBid: 5_000_000, bidCount: 1 });
  });

  it("keeps the Current Bid equal to the highest accepted Bid through rounds of parallel Bids", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: null } });
    const bidders = await Promise.all(Array.from({ length: BIDDERS }, () => signIn(app)));

    for (let round = 0; round < 3; round++) {
      // Every bidder bids at once, at amounts that overlap within and across rounds.
      await Promise.all(bidders.map((bidder, i) => placeBid(app, auction, bidder, 5_000_000 + (round * 5 + (i % 5)) * 10_000)));
    }

    const history = await bidHistory(app, auction);
    const amounts = history.map((bid) => bid.amount);
    const read = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;
    expect(read.currentBid).toBe(Math.max(...amounts));
    expect(read.bidCount).toBe(history.length);
    expect(read.currentBid).toBe(amounts[0]);
    // Oldest to newest, each accepted Bid beat the one before by at least the Minimum Increment, from a new Bidder.
    let previous: (typeof history)[number] | undefined;
    for (const bid of history.toReversed()) {
      if (previous) {
        expect(bid.amount - previous.amount).toBeGreaterThanOrEqual(10_000);
        expect(bid.bidder.id).not.toBe(previous.bidder.id);
      }
      previous = bid;
    }
  });

  it("lets one of Buy Now and a Bid at the Buy Now Price win when they race", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];

    const [bid, bought] = await Promise.all([placeBid(app, auction, kofi, 9_000_000), buyNow(app, auction, esi)]);

    expect([bid.status === 201, bought.status === 200].filter(Boolean)).toHaveLength(1);
    const read = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;
    if (bought.status === 200) {
      expect(bid.body.code).toBe("AUCTION_CLOSED");
      expect(read).toMatchObject({ status: "CLOSED", closeReason: "BUY_NOW", outcome: "WINNER", currentBid: 9_000_000, bidCount: 1 });
    } else {
      expect(bought.body.code).toBe("BUY_NOW_UNAVAILABLE");
      expect(read).toMatchObject({ status: "ACTIVE", currentBid: 9_000_000, bidCount: 1, buyNowAvailable: false });
    }
  });

  it("always ends with the Buy Now buyer as Winner when Buy Now races a Bid below the price", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];

    const [bid, bought] = await Promise.all([placeBid(app, auction, kofi, 6_000_000), buyNow(app, auction, esi)]);

    expect(bought.status).toBe(200);
    expect([201, 409]).toContain(bid.status);
    const read = (await app.http.get(`/api/v1/auctions/${auction.id}`)).body;
    expect(read).toMatchObject({ status: "CLOSED", closeReason: "BUY_NOW", currentBid: 9_000_000, bidCount: bid.status === 201 ? 2 : 1 });
    expect((await bidHistory(app, auction))[0]).toMatchObject({ amount: 9_000_000, buyNow: true, bidder: { id: esi.user.id } });
  });

  it("lets exactly one of many parallel Buy Nows win", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const buyers = await Promise.all(Array.from({ length: BIDDERS }, () => signIn(app)));

    const responses = await Promise.all(buyers.map((buyer) => buyNow(app, auction, buyer)));

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 409 && response.body.code === "AUCTION_CLOSED")).toHaveLength(BIDDERS - 1);
  });
});

describe("after a Bid commits", () => {
  it("announces the Bid placed with the new Current Bid and Bid count", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const kofi = await signIn(app);
    await placeBid(app, auction, await signIn(app), 100).expect(422);
    expect(app.auctionEvents.published).toEqual([]);

    const response = await placeBid(app, auction, kofi, 5_000_000).expect(201);

    expect(app.auctionEvents.published).toEqual([
      {
        type: "BID_PLACED",
        auctionId: auction.id,
        bid: response.body.bid,
        currentBid: 5_000_000,
        bidCount: 1,
        minimumBid: 5_010_000,
        buyNowAvailable: true,
        endsAt: new Date(auction.endsAt),
        extended: false,
      },
    ]);
  });

  it("still accepts the Bid when announcing it or rescheduling the close job fails, and logs the failure", async () => {
    const failing = async () => {
      throw new Error("socket server down");
    };
    const app = createTestApp({ deps: { auctionEvents: { publish: failing }, auctionScheduler: { auctionCreated: failing, endTimeChanged: failing, auctionClosed: failing } } });
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app);
    app.clock.set(new Date(new Date(auction.endsAt).getTime() - 1000));

    const response = await placeBid(app, auction, await logInAs(app, kofi.user), 5_000_000);

    expect(response.status).toBe(201);
    expect(response.body.extended).toBe(true);
    expect(app.logs.raw).toContain("Could not reschedule the Auction's close job");
    expect(app.logs.raw).toContain("Could not publish an Auction event");
  });
});
