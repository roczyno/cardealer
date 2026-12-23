import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { givenSubscription } from "./support/plans.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const HOUR = 60 * 60 * 1000;

/** A Verified User on Premium from now (for 30 days unless `endsAt` says otherwise). */
async function premiumSeller(app: App, options: { endsAt?: Date } = {}) {
  const seller = await signIn(app);
  await givenSubscription(app, seller.user, "PREMIUM", options);
  return seller;
}

/** Reads an Auction the way a visitor would. */
async function view(app: App, id: string) {
  const response = await app.http.get(`/api/v1/auctions/${id}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { featured: boolean };
}

describe("Featured Auctions", () => {
  it("features the Active Auctions of Premium Sellers only", async () => {
    const app = createTestApp();
    const premium = await signIn(app);
    await givenSubscription(app, premium.user, "PREMIUM");
    const standard = await signIn(app);
    await givenSubscription(app, standard.user, "STANDARD");

    const { auction: premiumAuction } = await createAuction(app, { seller: premium });
    const { auction: standardAuction } = await createAuction(app, { seller: standard });
    const { auction: freeAuction } = await createAuction(app);

    expect((await view(app, premiumAuction.id)).featured).toBe(true);
    expect((await view(app, standardAuction.id)).featured).toBe(false);
    expect((await view(app, freeAuction.id)).featured).toBe(false);
  });

  it("features a Premium Seller's Auction only while it is Active", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const { auction } = await createAuction(app, { seller, status: "SCHEDULED" });

    expect((await view(app, auction.id)).featured).toBe(false);
    startAuction(app, auction);
    expect((await view(app, auction.id)).featured).toBe(true);
    reachEndTime(app, auction);
    expect((await view(app, auction.id)).featured).toBe(false);
  });

  it("stops featuring an Auction once its Seller closes it early", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const { auction } = await createAuction(app, { seller });

    const closed = await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth);

    expect(closed.status).toBe(200);
    expect(closed.body.featured).toBe(false);
  });

  it("stops featuring the Seller's Auctions when their Premium lapses", async () => {
    const app = createTestApp();
    const lapsesAt = new Date(app.clock.now().getTime() + 2 * HOUR);
    const seller = await premiumSeller(app, { endsAt: lapsesAt });
    const { auction } = await createAuction(app, { seller });
    expect((await view(app, auction.id)).featured).toBe(true);

    app.clock.set(lapsesAt);

    expect((await view(app, auction.id)).featured).toBe(false);
  });

  it("features the Seller's Auctions again when they renew Premium", async () => {
    const app = createTestApp();
    const lapsesAt = new Date(app.clock.now().getTime() + 2 * HOUR);
    const seller = await premiumSeller(app, { endsAt: lapsesAt });
    const { auction } = await createAuction(app, { seller });
    app.clock.set(lapsesAt);
    expect((await view(app, auction.id)).featured).toBe(false);

    await givenSubscription(app, seller.user, "PREMIUM");

    expect((await view(app, auction.id)).featured).toBe(true);
  });

  it("does not feature a Seller whose Plan is Standard after Premium", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const { auction } = await createAuction(app, { seller });

    await givenSubscription(app, seller.user, "STANDARD");

    expect((await view(app, auction.id)).featured).toBe(false);
  });

  it("marks Featured Auctions with a badge in browse results", async () => {
    const app = createTestApp();
    const premium = await premiumSeller(app);
    await createAuction(app, { seller: premium, input: { title: "Premium listing" } });
    await createAuction(app, { input: { title: "Free listing" } });

    const response = await app.http.get("/api/v1/auctions");

    expect(response.status).toBe(200);
    const badges = Object.fromEntries(
      (response.body.items as Array<{ title: string; featured: boolean }>).map((item) => [item.title, item.featured]),
    );
    expect(badges).toEqual({ "Premium listing": true, "Free listing": false });
  });

});

/** The home-page carousel, as a visitor sees it: titles in order. */
async function carousel(app: App) {
  const response = await app.http.get("/api/v1/auctions/featured");
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.body.serverTime).toBe(app.clock.now().toISOString());
  return (response.body.items as Array<{ title: string; featured: boolean }>).map((item) => item.title);
}

const inHours = (app: App, hours: number) => new Date(app.clock.now().getTime() + hours * HOUR).toISOString();

describe("the Featured carousel", () => {
  it("is empty when no Premium Seller has an Active Auction", async () => {
    const app = createTestApp();
    await createAuction(app);

    expect(await carousel(app)).toEqual([]);
  });

  it("shows only Featured Auctions, ending soonest first", async () => {
    const app = createTestApp();
    const premium = await premiumSeller(app);
    await createAuction(app, { seller: premium, input: { title: "Featured, ends later", endsAt: inHours(app, 48) } });
    await createAuction(app, { seller: premium, input: { title: "Featured, ends sooner", endsAt: inHours(app, 3) } });
    await createAuction(app, { seller: premium, status: "SCHEDULED", input: { title: "Premium, not started" } });
    const { auction: closed } = await createAuction(app, { seller: premium, input: { title: "Premium, closed" } });
    expect((await app.http.post(`/api/v1/auctions/${closed.id}/close`).set(premium.auth)).status).toBe(200);
    const standard = await signIn(app);
    await givenSubscription(app, standard.user, "STANDARD");
    await createAuction(app, { seller: standard, input: { title: "Standard listing" } });
    await createAuction(app, { input: { title: "Free listing" } });

    expect(await carousel(app)).toEqual(["Featured, ends sooner", "Featured, ends later"]);
  });

  it("drops a Seller's Auctions when their Premium lapses", async () => {
    const app = createTestApp();
    const lapsesAt = new Date(app.clock.now().getTime() + 2 * HOUR);
    const lapsing = await premiumSeller(app, { endsAt: lapsesAt });
    await createAuction(app, { seller: lapsing, input: { title: "Lapsing Seller", endsAt: inHours(app, 12) } });
    const renewed = await premiumSeller(app);
    await createAuction(app, { seller: renewed, input: { title: "Running Seller" } });
    expect(await carousel(app)).toEqual(["Lapsing Seller", "Running Seller"]);

    app.clock.set(lapsesAt);

    expect(await carousel(app)).toEqual(["Running Seller"]);
  });

  it("shows at most 12 Auctions", async () => {
    const app = createTestApp();
    const premium = await premiumSeller(app);
    for (let hours = 2; hours <= 14; hours++) {
      await createAuction(app, { seller: premium, input: { title: `Ends in ${hours} hours`, endsAt: inHours(app, hours) } });
    }

    const shown = await carousel(app);

    expect(shown).toHaveLength(12);
    expect(shown.at(-1)).toBe("Ends in 13 hours");
  });
});
