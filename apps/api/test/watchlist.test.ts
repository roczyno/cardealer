import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const watch = (app: TestApp, auction: { id: string }, user: Party) =>
  app.http.put(`/api/v1/auctions/${auction.id}/watch`).set(user.auth);
const unwatch = (app: TestApp, auction: { id: string }, user: Party) =>
  app.http.delete(`/api/v1/auctions/${auction.id}/watch`).set(user.auth);
const watchStatus = async (app: TestApp, auction: { id: string }, user: Party) =>
  (await app.http.get(`/api/v1/auctions/${auction.id}/watch`).set(user.auth).expect(200)).body as {
    watching: boolean;
    watcherCount: number | null;
  };
const watchlistOf = async (app: TestApp, user: Party, query = "") =>
  (await app.http.get(`/api/v1/me/watchlist${query}`).set(user.auth).expect(200)).body as {
    items: Array<{
      auction: { id: string; title: string; status: string };
      watchedAt: string;
    }>;
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    serverTime: string;
  };

describe("watching an Auction", () => {
  it("adds the Auction to the user's Watchlist", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const ama = await signIn(app);

    expect((await watch(app, auction, ama).expect(200)).body).toEqual({
      watching: true,
      watcherCount: null,
    });

    expect(await watchStatus(app, auction, ama)).toEqual({
      watching: true,
      watcherCount: null,
    });
    expect(await watchlistOf(app, ama)).toEqual({
      items: [
        {
          auction: expect.objectContaining({
            id: auction.id,
            title: "2018 Toyota Corolla LE, one owner",
            status: "ACTIVE",
          }),
          watchedAt: app.clock.now().toISOString(),
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
      serverTime: app.clock.now().toISOString(),
    });
  });

  it("is idempotent: watching twice keeps one entry", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const ama = await signIn(app);

    await watch(app, auction, ama).expect(200);
    await watch(app, auction, ama).expect(200);

    expect((await watchlistOf(app, ama)).total).toBe(1);
  });

  it("removes the Auction from the Watchlist on unwatch (and unwatching again is fine)", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const ama = await signIn(app);
    await watch(app, auction, ama).expect(200);

    expect((await unwatch(app, auction, ama).expect(200)).body).toEqual({
      watching: false,
      watcherCount: null,
    });
    await unwatch(app, auction, ama).expect(200);

    expect(await watchStatus(app, auction, ama)).toEqual({
      watching: false,
      watcherCount: null,
    });
    expect((await watchlistOf(app, ama)).items).toEqual([]);
  });

  it("requires signing in", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    await app.http.put(`/api/v1/auctions/${auction.id}/watch`).expect(401);
    await app.http.get(`/api/v1/auctions/${auction.id}/watch`).expect(401);
    await app.http.get("/api/v1/me/watchlist").expect(401);
  });

  it("refuses unknown Auctions", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const unknown = await watch(app, { id: "0190f0f0-0000-7000-8000-000000000000" }, ama).expect(404);
    expect(unknown.body.code).toBe("AUCTION_NOT_FOUND");
    await watch(app, { id: "not-a-uuid" }, ama).expect(404);
  });
});

describe("watcher count", () => {
  it("is shown to the Seller only", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const ama = await signIn(app);
    const kofi = await signIn(app);
    expect(await watchStatus(app, auction, seller)).toEqual({
      watching: false,
      watcherCount: 0,
    });

    await watch(app, auction, ama).expect(200);
    await watch(app, auction, kofi).expect(200);

    expect(await watchStatus(app, auction, seller)).toEqual({
      watching: false,
      watcherCount: 2,
    });
    expect(await watchStatus(app, auction, ama)).toEqual({
      watching: true,
      watcherCount: null,
    });
    await unwatch(app, auction, kofi).expect(200);
    expect(await watchStatus(app, auction, seller)).toEqual({
      watching: false,
      watcherCount: 1,
    });
  });

  it("appears on the Seller's My Auctions", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await watch(app, auction, await signIn(app)).expect(200);

    const mine = (await app.http.get("/api/v1/me/auctions").set(seller.auth).expect(200)).body;

    expect(mine.items).toEqual([expect.objectContaining({ id: auction.id, watcherCount: 1 })]);
  });
});

describe("what can be watched", () => {
  it("refuses the Seller's own Auction", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);

    const refused = await watch(app, auction, seller).expect(403);

    expect(refused.body.code).toBe("SELLER_CANNOT_WATCH");
  });

  it("refuses a Closed Auction, but it can still be removed", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const ama = await signIn(app);
    await watch(app, auction, ama).expect(200);
    reachEndTime(app, auction);
    const fresh = await logInAs(app, ama.user);

    const refused = await watch(app, auction, fresh).expect(409);

    expect(refused.body.code).toBe("AUCTION_CLOSED");
    await unwatch(app, auction, fresh).expect(200);
    expect((await watchlistOf(app, fresh)).items).toEqual([]);
  });

  it("allows a Scheduled Auction", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app, { status: "SCHEDULED" });

    await watch(app, auction, await signIn(app)).expect(200);
  });
});

describe("the Watchlist", () => {
  it("lists open Auctions ending soonest first, then Closed ones", async () => {
    const app = createTestApp();
    const hour = 60 * 60 * 1000;
    const endingIn = (hours: number) => new Date(app.clock.now().getTime() + hours * hour).toISOString();
    const { auction: later } = await createAuction(app, {
      input: { title: "Ends in 30 hours", endsAt: endingIn(30) },
    });
    const { auction: closed } = await createAuction(app, {
      input: { title: "Closes first", endsAt: endingIn(2) },
    });
    const { auction: sooner } = await createAuction(app, {
      input: { title: "Ends in 10 hours", endsAt: endingIn(10) },
    });
    const ama = await signIn(app);
    for (const auction of [later, closed, sooner]) await watch(app, auction, ama).expect(200);
    reachEndTime(app, closed);
    await app.jobs.runDue();
    const fresh = await logInAs(app, ama.user);

    const { items } = await watchlistOf(app, fresh);

    expect(items.map((item) => [item.auction.title, item.auction.status])).toEqual([
      ["Ends in 10 hours", "ACTIVE"],
      ["Ends in 30 hours", "ACTIVE"],
      ["Closes first", "CLOSED"],
    ]);
  });

  it("pages", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    for (let i = 0; i < 3; i++) await watch(app, (await createAuction(app)).auction, ama).expect(200);

    const second = await watchlistOf(app, ama, "?page=2&pageSize=2");

    expect(second).toEqual(
      expect.objectContaining({
        page: 2,
        pageSize: 2,
        total: 3,
        totalPages: 2,
      }),
    );
    expect(second.items).toHaveLength(1);
  });

  it("only holds the user's own entries", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    await watch(app, auction, await signIn(app)).expect(200);

    expect((await watchlistOf(app, await signIn(app))).items).toEqual([]);
  });
});

describe("bidding", () => {
  it("adds the Auction to the Bidder's Watchlist", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);

    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    expect(await watchStatus(app, auction, kofi)).toEqual({
      watching: true,
      watcherCount: null,
    });
    expect((await watchlistOf(app, kofi)).items.map((item) => item.auction.id)).toEqual([auction.id]);
  });

  it("keeps the existing entry when the Bidder already watches it", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await watch(app, auction, kofi).expect(200);
    const watchedAt = app.clock.now().toISOString();
    app.clock.advanceBy(60 * 1000);

    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    expect((await watchlistOf(app, kofi)).items).toEqual([expect.objectContaining({ watchedAt })]);
  });

  it("does not add an Auction bought with Buy Now (it is already Closed)", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);

    await buyNow(app, auction, kofi).expect(200);

    expect((await watchlistOf(app, kofi)).items).toEqual([]);
  });
});
