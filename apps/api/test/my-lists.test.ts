import { describe, expect, it } from "vitest";
import { auctionInput, createAuction, reachEndTime } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type User = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const fromNow = (app: App, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

async function myAuctions(app: App, user: User, query: Record<string, string | number> = {}) {
  const response = await app.http.get("/api/v1/me/auctions").set(user.auth).query(query);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as {
    items: Array<{ id: string; title: string; status: string; outcome: string | null; closeReason: string | null; currentBid: number | null }>;
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    serverTime: string;
  };
}

async function myBids(app: App, user: User, query: Record<string, string | number> = {}) {
  const response = await app.http.get("/api/v1/me/bids").set(user.auth).query(query);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as {
    items: Array<{
      auction: { id: string; title: string; status: string; currentBid: number | null };
      myHighestBid: number;
      myBidCount: number;
      lastBidAt: string;
      standing: string;
    }>;
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    serverTime: string;
  };
}

describe("My Auctions", () => {
  it("lists the Seller's own Auctions in every status, newest first, and nobody else's", async () => {
    const app = createTestApp();
    const seller = await signIn(app);
    await givenSubscription(app, seller.user, "PREMIUM");
    const { auction: older } = await createAuction(app, { seller, input: { title: "Older Corolla listing" } });
    app.clock.advanceBy(MINUTE);
    const { auction: scheduled } = await createAuction(app, {
      seller,
      input: { title: "Scheduled Hilux listing", startsAt: fromNow(app, HOUR), endsAt: fromNow(app, 25 * HOUR) },
    });
    await createAuction(app, { input: { title: "Someone else's car" } });

    const page = await myAuctions(app, seller);

    expect(page.items.map((item) => item.title)).toEqual(["Scheduled Hilux listing", "Older Corolla listing"]);
    expect(page).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1, serverTime: app.clock.now().toISOString() });
    expect(page.items[0]).toMatchObject({ id: scheduled.id, status: "SCHEDULED", outcome: null, closeReason: null });
    expect(page.items[1]).toMatchObject({ id: older.id, status: "ACTIVE" });
  });

  it("shows how each closed Auction ended: sold through Buy Now, or Unsold", async () => {
    const app = createTestApp();
    const seller = await signIn(app);
    await givenSubscription(app, seller.user, "PREMIUM");
    const buyer = await signIn(app);
    const { auction: sold } = await createAuction(app, { seller, input: { title: "Sold car" } });
    const { auction: unsold } = await createAuction(app, { seller, input: { title: "Closed early car" } });
    await buyNow(app, sold, buyer).expect(200);
    await app.http.post(`/api/v1/auctions/${unsold.id}/close`).set(seller.auth).expect(200);

    const page = await myAuctions(app, seller);

    const byTitle = Object.fromEntries(page.items.map((item) => [item.title, item]));
    expect(byTitle["Sold car"]).toMatchObject({ status: "CLOSED", outcome: "WINNER", closeReason: "BUY_NOW", currentBid: 9_000_000 });
    expect(byTitle["Closed early car"]).toMatchObject({ status: "CLOSED", outcome: "UNSOLD", closeReason: "SELLER_CLOSED" });
  });

  it("pages through the Seller's Auctions", async () => {
    const app = createTestApp();
    const seller = await signIn(app);
    await givenSubscription(app, seller.user, "PREMIUM");
    for (const title of ["First car", "Second car", "Third car"]) {
      await createAuction(app, { seller, input: { title } });
      app.clock.advanceBy(MINUTE);
    }
    const auth = await logInAs(app, seller.user);
    const me = { ...seller, auth: auth.auth };

    const second = await myAuctions(app, me, { page: 2, pageSize: 2 });

    expect(second.items.map((item) => item.title)).toEqual(["First car"]);
    expect(second).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();
    await app.http.get("/api/v1/me/auctions").expect(401);
  });
});

describe("My Bids", () => {
  it("lists each Auction the user bid on once, with their highest Bid and whether it is winning or outbid", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    const { auction: winning } = await createAuction(app, { input: { title: "Ama is winning" } });
    const { auction: outbid } = await createAuction(app, { input: { title: "Ama was outbid" } });
    await placeBid(app, outbid, ama, 5_000_000).expect(201);
    await placeBid(app, outbid, kofi, 5_100_000).expect(201);
    app.clock.advanceBy(MINUTE);
    await placeBid(app, winning, kofi, 5_000_000).expect(201);
    await placeBid(app, winning, ama, 5_100_000).expect(201);
    await placeBid(app, winning, kofi, 5_200_000).expect(201);
    await placeBid(app, winning, ama, 5_300_000).expect(201);

    const page = await myBids(app, ama);

    expect(page).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1, serverTime: app.clock.now().toISOString() });
    expect(page.items).toEqual([
      {
        auction: expect.objectContaining({ id: winning.id, title: "Ama is winning", status: "ACTIVE", currentBid: 5_300_000 }),
        myHighestBid: 5_300_000,
        myBidCount: 2,
        lastBidAt: app.clock.now().toISOString(),
        standing: "WINNING",
      },
      expect.objectContaining({
        auction: expect.objectContaining({ id: outbid.id, currentBid: 5_100_000 }),
        myHighestBid: 5_000_000,
        myBidCount: 1,
        standing: "OUTBID",
      }),
    ]);
  });

  it("says WON or LOST once the Auction has closed, even before the close job runs", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    const { auction: ended } = await createAuction(app, { input: { title: "Ended with Ama on top", endsAt: fromNow(app, 2 * HOUR) } });
    const { auction: bought } = await createAuction(app, { input: { title: "Kofi used Buy Now", endsAt: fromNow(app, 3 * HOUR) } });
    await placeBid(app, ended, ama, 5_000_000).expect(201);
    await placeBid(app, bought, ama, 5_000_000).expect(201);
    await buyNow(app, bought, kofi).expect(200);
    reachEndTime(app, ended);
    const again = await logInAs(app, ama.user);

    const page = await myBids(app, { ...ama, auth: again.auth });

    const byTitle = Object.fromEntries(page.items.map((item) => [item.auction.title, item]));
    expect(byTitle["Ended with Ama on top"]).toMatchObject({ standing: "WON", auction: { status: "CLOSED" } });
    expect(byTitle["Kofi used Buy Now"]).toMatchObject({ standing: "LOST", myHighestBid: 5_000_000 });
  });

  it("is empty for a user who never bid, and pages like the other lists", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    expect((await myBids(app, ama)).items).toEqual([]);

    const { auction } = await createAuction(app);
    await placeBid(app, auction, ama, auctionInput(app).startingBid).expect(201);
    const second = await myBids(app, ama, { page: 2, pageSize: 1 });
    expect(second).toMatchObject({ items: [], page: 2, pageSize: 1, total: 1, totalPages: 1 });
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();
    await app.http.get("/api/v1/me/bids").expect(401);
  });
});
