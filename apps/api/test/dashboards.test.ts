import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** The Auction page opening, as a visitor (identified by browser) or as a signed-in user. */
function view(app: TestApp, auction: { id: string }, viewer: { userAgent: string } | Party) {
  const request = app.http.post(`/api/v1/auctions/${auction.id}/views`);
  if ("auth" in viewer) request.set(viewer.auth);
  else request.set("User-Agent", viewer.userAgent);
  return request.expect(204);
}

const bidderDashboard = async (app: TestApp, bidder: Party) =>
  (await app.http.get("/api/v1/me/dashboard/bidder").set(bidder.auth).expect(200)).body;

const sellerDashboard = async (app: TestApp, seller: Party) =>
  (await app.http.get("/api/v1/me/dashboard/seller").set(seller.auth).expect(200)).body;

describe("Auction views", () => {
  it("counts each viewer once per day, visitors included, and not the Seller", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    const firefox = { userAgent: "Firefox" };
    const safari = { userAgent: "Safari" };

    await view(app, auction, firefox);
    await view(app, auction, firefox);
    await view(app, auction, safari);
    await view(app, auction, kofi);
    await view(app, auction, kofi);
    await view(app, auction, seller);

    const [today] = (await sellerDashboard(app, seller)).auctions;
    expect(today).toMatchObject({ views: 3, daily: [{ day: "2026-01-01", views: 3, bids: 0 }] });

    app.clock.advanceBy(DAY);
    await view(app, auction, firefox);
    await view(app, auction, await logInAs(app, kofi.user));

    const [tomorrow] = (await sellerDashboard(app, await logInAs(app, seller.user))).auctions;
    expect(tomorrow).toMatchObject({
      views: 5,
      daily: [
        { day: "2026-01-01", views: 3, bids: 0 },
        { day: "2026-01-02", views: 2, bids: 0 },
      ],
    });
  });

  it("keeps no IP address, browser or user id with a view", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await view(app, auction, { userAgent: "Firefox" });
    await view(app, auction, kofi);

    const stored = JSON.stringify(await app.deps.db.auctionView.findMany());
    expect(stored).not.toContain("127.0.0.1");
    expect(stored).not.toContain("Firefox");
    expect(stored).not.toContain(kofi.user.id);
  });

  it("forgets each day's salt once the day is over, so old view keys can't be traced or linked", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    await view(app, auction, { userAgent: "Firefox" });
    expect(await app.deps.db.auctionViewSalt.count()).toBe(1);

    app.clock.advanceBy(DAY);
    await app.jobs.runScheduled();

    expect(await app.deps.db.auctionViewSalt.count()).toBe(0);
  });

  it("does not count reading the Auction through the API, only the page view", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200);

    const [item] = (await sellerDashboard(app, seller)).auctions;
    expect(item.views).toBe(0);
  });

  it("counts a view with an invalid access token as a visitor's instead of refusing it", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await view(app, auction, await signIn(app));
    await app.http.post(`/api/v1/auctions/${auction.id}/views`).set("Authorization", "Bearer not-a-token").expect(204);

    const [item] = (await sellerDashboard(app, seller)).auctions;
    expect(item.views).toBe(2);
  });

  it("limits how fast one IP address can record views, well above normal browsing", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const record = () => app.http.post(`/api/v1/auctions/${auction.id}/views`).set("User-Agent", "Firefox");

    for (let i = 0; i < 120; i++) await record().expect(204);
    const limited = await record();

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");
    expect(limited.get("Retry-After")).toBeDefined();
    app.clock.advanceBy(60 * 1000);
    await record().expect(204);
  });

  it("is 404 for an unknown Auction", async () => {
    const app = createTestApp();
    await app.http.post("/api/v1/auctions/0190f0a0-0000-7000-8000-000000000000/views").expect(404);
    await app.http.post("/api/v1/auctions/not-an-id/views").expect(404);
  });
});

const saleOf = async (app: TestApp, party: Party, auction: { id: string }) => {
  const { items } = (await app.http.get("/api/v1/sales").set(party.auth).expect(200)).body as {
    items: Array<{ id: string; auction: { id: string } }>;
  };
  const sale = items.find((item) => item.auction.id === auction.id);
  if (!sale) throw new Error("no Sale for that Auction");
  return sale;
};
const confirm = (app: TestApp, party: Party, sale: { id: string }) =>
  app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(party.auth).expect(200);

/**
 * The known data both dashboards are checked against. On 2026-01-01 at 09:00 Ama lists five Auctions:
 * - corolla (24 h): Kofi bids 50,000, Esi 51,000, and on day 2 Kofi 52,000; Kofi wins; Sale Completed.
 * - civic: Esi uses Buy Now at 90,000 on day 1; Ama confirms the Sale, Esi has not yet.
 * - demio (24 h): Yaw's single Bid of 50,000 wins; nobody has confirmed the Sale.
 * - fit (24 h): no Bids, Unsold. jazz: closed by Ama before any Bid.
 * - rav4 (72 h, still Active): watched by Yaw and Esi; Yaw bids 60,000, Esi outbids him at 61,000.
 * Views: two visitors on the corolla on day 1, one on day 2. Read on day 2 at 10:00.
 */
async function seededMarketplace(app: TestApp) {
  const ama = await signIn(app, { firstName: "Ama" });
  await givenSubscription(app, ama.user, "PREMIUM");
  const [kofi, esi, yaw] = [await signIn(app), await signIn(app), await signIn(app)];
  const list = async (title: string, hours: number, buyNowPrice?: number) =>
    (
      await createAuction(app, {
        seller: ama,
        input: {
          title,
          startingBid: 5_000_000,
          buyNowPrice: buyNowPrice ?? 9_000_000,
          endsAt: new Date(app.clock.now().getTime() + hours * HOUR).toISOString(),
        },
      })
    ).auction;
  const corolla = await list("Toyota Corolla", 24);
  const civic = await list("Honda Civic", 24);
  const fit = await list("Honda Fit", 24);
  const jazz = await list("Honda Jazz", 24);
  const rav4 = await list("Toyota RAV4", 72);
  const demio = await list("Mazda Demio", 24);

  await view(app, corolla, { userAgent: "Firefox" });
  await view(app, corolla, { userAgent: "Safari" });
  await placeBid(app, corolla, kofi, 5_000_000).expect(201);
  await placeBid(app, corolla, esi, 5_100_000).expect(201);
  await buyNow(app, civic, esi).expect(200);
  await app.http.post(`/api/v1/auctions/${jazz.id}/close`).set(ama.auth).expect(200);
  for (const watcher of [yaw, esi]) await app.http.put(`/api/v1/auctions/${rav4.id}/watch`).set(watcher.auth).expect(200);
  await placeBid(app, rav4, yaw, 6_000_000).expect(201);
  await placeBid(app, rav4, esi, 6_100_000).expect(201);
  await placeBid(app, demio, yaw, 5_000_000).expect(201);
  await app.jobs.runDue();

  app.clock.advanceBy(23 * HOUR); // day 2, 08:00
  const kofiAgain = await logInAs(app, kofi.user);
  await placeBid(app, corolla, kofiAgain, 5_200_000).expect(201);
  await view(app, corolla, { userAgent: "Firefox" });
  reachEndTime(app, corolla); // 09:00: corolla, fit and demio end
  await app.jobs.runDue();
  app.clock.advanceBy(HOUR);

  const parties = {
    ama: await logInAs(app, ama.user),
    kofi: await logInAs(app, kofi.user),
    esi: await logInAs(app, esi.user),
    yaw: await logInAs(app, yaw.user),
  };
  await confirm(app, parties.kofi, await saleOf(app, parties.kofi, corolla));
  await confirm(app, parties.ama, await saleOf(app, parties.ama, corolla));
  await confirm(app, parties.ama, await saleOf(app, parties.ama, civic));
  return { ...parties, auctions: { corolla, civic, fit, jazz, rav4, demio } };
}

describe("Seller dashboard", () => {
  it("adds up views, Bids, watchers, sell-through and revenue from the Seller's Auctions", async () => {
    const app = createTestApp();
    const { ama, auctions } = await seededMarketplace(app);

    const dashboard = await sellerDashboard(app, ama);

    expect(dashboard.totals).toEqual({
      auctions: 6,
      views: 3,
      bids: 7,
      watchers: 2,
      closed: 5,
      sold: 3,
      sellThroughRate: 0.6,
      completedSales: 1,
      revenue: 5_200_000,
    });
    expect(dashboard.auctions.map((item: { auction: { title: string } }) => item.auction.title)).toEqual([
      "Mazda Demio",
      "Toyota RAV4",
      "Honda Jazz",
      "Honda Fit",
      "Honda Civic",
      "Toyota Corolla",
    ]);
    const corolla = dashboard.auctions.find((item: { auction: { id: string } }) => item.auction.id === auctions.corolla.id);
    expect(corolla).toMatchObject({
      views: 3,
      bids: 3,
      watchers: 2,
      daily: [
        { day: "2026-01-01", views: 2, bids: 2 },
        { day: "2026-01-02", views: 1, bids: 1 },
      ],
    });
    const rav4 = dashboard.auctions.find((item: { auction: { id: string } }) => item.auction.id === auctions.rav4.id);
    expect(rav4).toMatchObject({
      views: 0,
      bids: 2,
      watchers: 2,
      daily: [
        { day: "2026-01-01", views: 0, bids: 2 },
        { day: "2026-01-02", views: 0, bids: 0 },
      ],
    });
  });

  it("lists the Sales the Seller still has to confirm", async () => {
    const app = createTestApp();
    const { ama, auctions } = await seededMarketplace(app);

    const { salesAwaitingAction } = await sellerDashboard(app, ama);

    expect(salesAwaitingAction).toEqual([
      {
        id: (await saleOf(app, ama, auctions.demio)).id,
        auction: expect.objectContaining({ id: auctions.demio.id, title: "Mazda Demio" }),
        amount: 5_000_000,
        role: "SELLER",
        otherPartyConfirmed: false,
        createdAt: "2026-01-02T09:00:00.000Z",
      },
    ]);
  });

  it("is empty for a user who never sold", async () => {
    const app = createTestApp();
    const kofi = await signIn(app);

    expect(await sellerDashboard(app, kofi)).toMatchObject({
      totals: { auctions: 0, views: 0, bids: 0, watchers: 0, closed: 0, sold: 0, sellThroughRate: null, revenue: 0 },
      auctions: [],
      salesAwaitingAction: [],
    });
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();
    await app.http.get("/api/v1/me/dashboard/seller").expect(401);
  });
});

describe("Bidder dashboard", () => {
  it("shows a Bidder winning an open Auction, the Auction they won and the Sale they must confirm", async () => {
    const app = createTestApp();
    const { esi, auctions } = await seededMarketplace(app);

    const dashboard = await bidderDashboard(app, esi);

    expect(dashboard.totals).toEqual({ winning: 1, outbid: 0, won: 1, salesAwaitingAction: 1 });
    expect(dashboard.activeBids).toEqual([
      { auction: expect.objectContaining({ id: auctions.rav4.id, status: "ACTIVE" }), myHighestBid: 6_100_000, standing: "WINNING" },
    ]);
    expect(dashboard.won).toEqual([
      {
        auction: expect.objectContaining({ id: auctions.civic.id, status: "CLOSED" }),
        amount: 9_000_000,
        sale: { id: expect.any(String), status: "PENDING" },
      },
    ]);
    expect(dashboard.salesAwaitingAction).toEqual([
      expect.objectContaining({ auction: expect.objectContaining({ id: auctions.civic.id }), role: "WINNER", otherPartyConfirmed: true }),
    ]);
  });

  it("shows a Bidder who was outbid, and one whose won Sale is Completed", async () => {
    const app = createTestApp();
    const { yaw, kofi, auctions } = await seededMarketplace(app);

    const forYaw = await bidderDashboard(app, yaw);
    expect(forYaw.totals).toEqual({ winning: 0, outbid: 1, won: 1, salesAwaitingAction: 1 });
    expect(forYaw.activeBids).toEqual([
      { auction: expect.objectContaining({ id: auctions.rav4.id }), myHighestBid: 6_000_000, standing: "OUTBID" },
    ]);
    expect(forYaw.salesAwaitingAction).toEqual([
      expect.objectContaining({ auction: expect.objectContaining({ id: auctions.demio.id }), amount: 5_000_000, otherPartyConfirmed: false }),
    ]);

    const forKofi = await bidderDashboard(app, kofi);
    expect(forKofi.totals).toEqual({ winning: 0, outbid: 0, won: 1, salesAwaitingAction: 0 });
    expect(forKofi.activeBids).toEqual([]);
    expect(forKofi.won).toEqual([
      { auction: expect.objectContaining({ id: auctions.corolla.id }), amount: 5_200_000, sale: { id: expect.any(String), status: "COMPLETED" } },
    ]);
  });

  it("orders open Auctions ending soonest first and counts a win before the close job has run", async () => {
    const app = createTestApp();
    const kofi = await signIn(app);
    const { auction: later } = await createAuction(app, { input: { endsAt: new Date(app.clock.now().getTime() + 48 * HOUR).toISOString() } });
    const { auction: sooner } = await createAuction(app, { input: { endsAt: new Date(app.clock.now().getTime() + 2 * HOUR).toISOString() } });
    await placeBid(app, later, kofi, 5_000_000).expect(201);
    await placeBid(app, sooner, kofi, 5_000_000).expect(201);

    const before = await bidderDashboard(app, kofi);
    expect(before.activeBids.map((bid: { auction: { id: string } }) => bid.auction.id)).toEqual([sooner.id, later.id]);

    reachEndTime(app, sooner);
    const after = await bidderDashboard(app, await logInAs(app, kofi.user));
    expect(after.totals).toEqual({ winning: 1, outbid: 0, won: 1, salesAwaitingAction: 0 });
    expect(after.won).toEqual([{ auction: expect.objectContaining({ id: sooner.id }), amount: 5_000_000, sale: null }]);
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();
    await app.http.get("/api/v1/me/dashboard/bidder").expect(401);
  });
});

describe("Removed Auctions and Voided Bids", () => {
  it("leaves a Removed Auction out of both dashboards and stops counting its views", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM");
    const kofi = await signIn(app);
    const admin = await signIn(app, { role: "ADMIN" });
    const { auction: removed } = await createAuction(app, { seller: ama, input: { title: "Removed Opel Astra" } });
    const { auction: kept } = await createAuction(app, { seller: ama, input: { title: "Kept Toyota Yaris" } });
    await view(app, removed, { userAgent: "Firefox" });
    await placeBid(app, removed, kofi, 5_000_000).expect(201);
    await app.http.post(`/api/v1/admin/auctions/${removed.id}/remove`).set(admin.auth).send({ reason: "Fake." }).expect(200);
    await view(app, removed, { userAgent: "Safari" });

    const seller = await sellerDashboard(app, ama);
    expect(seller.totals).toMatchObject({ auctions: 1, views: 0, bids: 0, closed: 0, sold: 0, sellThroughRate: null });
    expect(seller.auctions.map((item: { auction: { id: string } }) => item.auction.id)).toEqual([kept.id]);

    const bidder = await bidderDashboard(app, kofi);
    expect(bidder.totals).toEqual({ winning: 0, outbid: 0, won: 0, salesAwaitingAction: 0 });
    expect(bidder.activeBids).toEqual([]);
  });

  it("does not count Voided Bids: a suspended Bidder's Bids drop out and the next Bidder is winning again", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const [yaw, kofi] = [await signIn(app), await signIn(app)];
    const admin = await signIn(app, { role: "ADMIN" });
    await placeBid(app, auction, yaw, 5_000_000).expect(201);
    await placeBid(app, auction, kofi, 5_100_000).expect(201);
    await app.http.post(`/api/v1/admin/users/${kofi.user.id}/suspend`).set(admin.auth).send({ reason: "Shill bidding." }).expect(200);

    const [item] = (await sellerDashboard(app, seller)).auctions;
    expect(item).toMatchObject({ bids: 1, daily: [{ day: "2026-01-01", views: 0, bids: 1 }] });
    expect((await sellerDashboard(app, seller)).totals.bids).toBe(1);

    const forYaw = await bidderDashboard(app, yaw);
    expect(forYaw.activeBids).toEqual([{ auction: expect.objectContaining({ id: auction.id }), myHighestBid: 5_000_000, standing: "WINNING" }]);
  });
});
