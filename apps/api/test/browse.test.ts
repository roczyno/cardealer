import type { CreateAuctionRequest } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { auctionInput, createAuction, reachEndTime } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type Seller = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** A Seller on Premium, so they can have any number of Auctions open at once. */
async function premiumSeller(app: App) {
  const seller = await signIn(app);
  await givenSubscription(app, seller.user, "PREMIUM");
  return seller;
}

const fromNow = (app: App, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

/** Lists Auctions the way a visitor would, and returns their titles in order. */
async function browse(app: App, query: Record<string, string | number | string[]> = {}) {
  const response = await app.http.get("/api/v1/auctions").query(query);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: Array<{ title: string }>; page: number; pageSize: number; total: number; totalPages: number };
}
const titles = (page: { items: Array<{ title: string }> }) => page.items.map((item) => item.title);

/** Lists a Vehicle with the given title and vehicle fields (the rest from the default input). */
async function list(
  app: App,
  seller: Seller,
  title: string,
  vehicle: Partial<CreateAuctionRequest["vehicle"]> = {},
  input: Partial<CreateAuctionRequest> = {},
) {
  const base = auctionInput(app);
  return createAuction(app, { seller, input: { ...input, title, vehicle: { ...base.vehicle, ...vehicle } } });
}

describe("browsing Auctions", () => {
  it("shows every Auction as a summary card, ending soonest first, without signing in", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Ends in two days", {}, { endsAt: fromNow(app, 48 * HOUR) });
    const { auction } = await list(app, seller, "Ends in two hours", {}, { endsAt: fromNow(app, 2 * HOUR) });

    const page = await browse(app);

    const [cover] = (await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body.photos;
    expect(titles(page)).toEqual(["Ends in two hours", "Ends in two days"]);
    expect(page).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1, serverTime: app.clock.now().toISOString() });
    expect(page.items[0]).toEqual({
      id: auction.id,
      title: "Ends in two hours",
      status: "ACTIVE",
      vehicle: {
        make: "Toyota",
        model: "Corolla",
        year: 2018,
        mileageKm: 84_000,
        transmission: "AUTOMATIC",
        fuelType: "PETROL",
        bodyType: "SEDAN",
      },
      location: { region: "GREATER_ACCRA", city: "Accra" },
      coverPhoto: cover,
      startingBid: 5_000_000,
      buyNowPrice: 9_000_000,
      currentBid: null,
      bidCount: 0,
      featured: true, // Active, by a Premium Seller
      startsAt: app.clock.now().toISOString(),
      endsAt: fromNow(app, 2 * HOUR),
      timeLeft: 2 * HOUR,
      createdAt: app.clock.now().toISOString(),
    });
  });
});

describe("filtering Auctions", () => {
  it("by make and model, ignoring case", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Toyota Corolla", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(app, seller, "Toyota Camry", { model: "Camry" }, { endsAt: fromNow(app, 3 * HOUR) });
    await list(app, seller, "Honda Civic", { make: "Honda", model: "Civic" }, { endsAt: fromNow(app, 4 * HOUR) });

    expect(titles(await browse(app, { make: "toyota" }))).toEqual(["Toyota Corolla", "Toyota Camry"]);
    expect(titles(await browse(app, { make: "TOYOTA", model: "camry" }))).toEqual(["Toyota Camry"]);
    expect(titles(await browse(app, { model: "Civic" }))).toEqual(["Honda Civic"]);
  });

  it("by year range, inclusive", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    for (const year of [2012, 2015, 2018, 2021]) {
      await list(app, seller, `Year ${year}`, { year }, { endsAt: fromNow(app, (year - 2000) * HOUR) });
    }

    expect(titles(await browse(app, { yearMin: 2015, yearMax: 2018 }))).toEqual(["Year 2015", "Year 2018"]);
    expect(titles(await browse(app, { yearMin: 2019 }))).toEqual(["Year 2021"]);
    expect(titles(await browse(app, { yearMax: 2012 }))).toEqual(["Year 2012"]);
  });

  it("by price range, using the Current Bid once there is one and the Starting Bid before", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const bidder = await signIn(app);
    await list(app, seller, "Starts at 40k", {}, { startingBid: 4_000_000, buyNowPrice: null });
    const { auction } = await list(app, seller, "Starts at 20k, bid up to 60k", {}, { startingBid: 2_000_000, buyNowPrice: null });
    await placeBid(app, auction, bidder, 6_000_000).expect(201);
    await list(app, seller, "Starts at 80k", {}, { startingBid: 8_000_000, buyNowPrice: null });

    expect(titles(await browse(app, { priceMin: 3_000_000, priceMax: 6_000_000, sort: "PRICE_ASC" }))).toEqual([
      "Starts at 40k",
      "Starts at 20k, bid up to 60k",
    ]);
    expect(titles(await browse(app, { priceMax: 3_000_000 }))).toEqual([]);
    expect(titles(await browse(app, { priceMin: 7_000_000 }))).toEqual(["Starts at 80k"]);
  });

  it("by mileage range", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Low mileage", { mileageKm: 20_000 }, { endsAt: fromNow(app, 2 * HOUR) });
    await list(app, seller, "High mileage", { mileageKm: 220_000 }, { endsAt: fromNow(app, 3 * HOUR) });

    expect(titles(await browse(app, { mileageMax: 100_000 }))).toEqual(["Low mileage"]);
    expect(titles(await browse(app, { mileageMin: 100_000 }))).toEqual(["High mileage"]);
    expect(titles(await browse(app, { mileageMin: 20_000, mileageMax: 220_000 }))).toEqual(["Low mileage", "High mileage"]);
  });

  it("by transmission, fuel type and body type, matching any of several values", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Automatic petrol sedan", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(
      app,
      seller,
      "Manual diesel pickup",
      { transmission: "MANUAL", fuelType: "DIESEL", bodyType: "PICKUP" },
      { endsAt: fromNow(app, 3 * HOUR) },
    );
    await list(
      app,
      seller,
      "CVT hybrid SUV",
      { transmission: "CVT", fuelType: "HYBRID", bodyType: "SUV" },
      { endsAt: fromNow(app, 4 * HOUR) },
    );

    expect(titles(await browse(app, { transmission: "MANUAL" }))).toEqual(["Manual diesel pickup"]);
    expect(titles(await browse(app, { fuelType: ["PETROL", "HYBRID"] }))).toEqual(["Automatic petrol sedan", "CVT hybrid SUV"]);
    expect(titles(await browse(app, { bodyType: "SUV,PICKUP" }))).toEqual(["Manual diesel pickup", "CVT hybrid SUV"]);
    expect(titles(await browse(app, { bodyType: ["SUV", "PICKUP"], transmission: "CVT" }))).toEqual(["CVT hybrid SUV"]);
  });

  it("by region", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "In Accra", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(app, seller, "In Kumasi", {}, { location: { region: "ASHANTI", city: "Kumasi" }, endsAt: fromNow(app, 3 * HOUR) });
    await list(app, seller, "In Tamale", {}, { location: { region: "NORTHERN", city: "Tamale" }, endsAt: fromNow(app, 4 * HOUR) });

    expect(titles(await browse(app, { region: "ASHANTI" }))).toEqual(["In Kumasi"]);
    expect(titles(await browse(app, { region: ["GREATER_ACCRA", "NORTHERN"] }))).toEqual(["In Accra", "In Tamale"]);
  });

  it("by status at the time of the request, even before any lifecycle job has run", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const { auction: endingSoon } = await list(app, seller, "Ends in an hour", {}, { endsAt: fromNow(app, HOUR) });
    await list(app, seller, "Ends tomorrow", {}, { endsAt: fromNow(app, 24 * HOUR) });
    const { auction: closedEarly } = await list(app, seller, "Closed by the Seller", {}, { endsAt: fromNow(app, 25 * HOUR) });
    await app.http.post(`/api/v1/auctions/${closedEarly.id}/close`).set(seller.auth).expect(200);
    await list(app, seller, "Starts in two hours", {}, { startsAt: fromNow(app, 2 * HOUR), endsAt: fromNow(app, 26 * HOUR) });

    expect(titles(await browse(app, { status: "ACTIVE" }))).toEqual(["Ends in an hour", "Ends tomorrow"]);
    expect(titles(await browse(app, { status: "SCHEDULED" }))).toEqual(["Starts in two hours"]);
    expect(titles(await browse(app, { status: "CLOSED" }))).toEqual(["Closed by the Seller"]);

    reachEndTime(app, endingSoon);

    expect(titles(await browse(app, { status: "ACTIVE" }))).toEqual(["Ends tomorrow"]);
    expect(titles(await browse(app, { status: ["CLOSED"] }))).toEqual(["Ends in an hour", "Closed by the Seller"]);
    expect(titles(await browse(app, { status: "ACTIVE,SCHEDULED" }))).toEqual(["Ends tomorrow", "Starts in two hours"]);
  });

  it("by end time range, inclusive", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Ends in two hours", {}, { endsAt: "2026-01-01T11:00:00.000Z" });
    await list(app, seller, "Ends Sunday night", {}, { endsAt: "2026-01-04T23:00:00.000Z" });
    await list(app, seller, "Ends next Monday", {}, { endsAt: "2026-01-05T10:00:00.000Z" });

    expect(titles(await browse(app, { endsBy: "2026-01-04T23:00:00.000Z" }))).toEqual(["Ends in two hours", "Ends Sunday night"]);
    expect(titles(await browse(app, { endsFrom: "2026-01-04T23:00:00Z" }))).toEqual(["Ends Sunday night", "Ends next Monday"]);
    expect(
      titles(await browse(app, { endsFrom: "2026-01-02T00:00:00.000Z", endsBy: "2026-01-04T23:59:59.999Z" })),
    ).toEqual(["Ends Sunday night"]);
    const invalid = await app.http.get("/api/v1/auctions").query({ endsBy: "this week" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.details.map((detail: { path: string }) => detail.path)).toEqual(["endsBy"]);
  });

  it("ignores empty parameters and rejects invalid ones, naming the field", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Toyota Corolla");

    expect(titles(await browse(app, { make: "", yearMin: "", bodyType: "" }))).toEqual(["Toyota Corolla"]);

    const invalid = await app.http.get("/api/v1/auctions").query({ yearMin: "soon", bodyType: "BOAT", sort: "CHEAPEST" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("VALIDATION_FAILED");
    expect(invalid.body.details.map((detail: { path: string }) => detail.path).sort()).toEqual(["bodyType.0", "sort", "yearMin"]);
  });
});

describe("searching Auctions", () => {
  it("finds words in the make, model, title and description, including other forms of a word", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Family car, one owner", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(
      app,
      seller,
      "Pickup for the farm",
      { make: "Nissan", model: "Navara", bodyType: "PICKUP", description: "Strong engine, recently serviced, ready for work." },
      { endsAt: fromNow(app, 3 * HOUR) },
    );
    await list(
      app,
      seller,
      "Clean hatchback",
      { make: "Kia", model: "Picanto", colour: "Navara blue", description: "Economical city car with leather seats and a sunroof." },
      { endsAt: fromNow(app, 4 * HOUR) },
    );

    expect(titles(await browse(app, { q: "navara" }))).toEqual(["Pickup for the farm"]);
    expect(titles(await browse(app, { q: "Corolla" }))).toEqual(["Family car, one owner"]);
    expect(titles(await browse(app, { q: "owners" }))).toEqual(["Family car, one owner"]);
    expect(titles(await browse(app, { q: "leather sunroof" }))).toEqual(["Clean hatchback"]);
    expect(titles(await browse(app, { q: "strong" }))).toEqual(["Pickup for the farm"]);
    expect(titles(await browse(app, { q: "spaceship" }))).toEqual([]);
  });

  it("combines search with filters", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Toyota in Accra", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(app, seller, "Toyota in Kumasi", {}, { location: { region: "ASHANTI", city: "Kumasi" }, endsAt: fromNow(app, 3 * HOUR) });

    expect(titles(await browse(app, { q: "toyota", region: "ASHANTI" }))).toEqual(["Toyota in Kumasi"]);
  });
});

describe("sorting and paging Auctions", () => {
  it("sorts by newest and by price either way", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const bidder = await signIn(app);
    await list(app, seller, "Oldest, 50k", {}, { startingBid: 5_000_000, buyNowPrice: null });
    app.clock.advanceBy(MINUTE);
    const { auction } = await list(app, seller, "Middle, 30k bid to 70k", {}, { startingBid: 3_000_000, buyNowPrice: null });
    await placeBid(app, auction, bidder, 7_000_000).expect(201);
    app.clock.advanceBy(MINUTE);
    await list(app, seller, "Newest, 60k", {}, { startingBid: 6_000_000, buyNowPrice: null });

    expect(titles(await browse(app, { sort: "NEWEST" }))).toEqual(["Newest, 60k", "Middle, 30k bid to 70k", "Oldest, 50k"]);
    expect(titles(await browse(app, { sort: "PRICE_ASC" }))).toEqual(["Oldest, 50k", "Newest, 60k", "Middle, 30k bid to 70k"]);
    expect(titles(await browse(app, { sort: "PRICE_DESC" }))).toEqual(["Middle, 30k bid to 70k", "Newest, 60k", "Oldest, 50k"]);
  });

  it("sorts ending soonest: open Auctions by end time, then Closed ones, most recently closed first", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    await list(app, seller, "Ends in 1h", {}, { endsAt: fromNow(app, HOUR) });
    const { auction } = await list(app, seller, "Ends in 2h", {}, { endsAt: fromNow(app, 2 * HOUR) });
    await list(app, seller, "Ends in 5h", {}, { endsAt: fromNow(app, 5 * HOUR) });
    await list(app, seller, "Ends in 3h", {}, { endsAt: fromNow(app, 3 * HOUR) });

    expect(titles(await browse(app, { sort: "ENDING_SOONEST" }))).toEqual(["Ends in 1h", "Ends in 2h", "Ends in 3h", "Ends in 5h"]);

    reachEndTime(app, auction);

    expect(titles(await browse(app))).toEqual(["Ends in 3h", "Ends in 5h", "Ends in 2h", "Ends in 1h"]);
  });

  it("pages through the results", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    for (let hour = 1; hour <= 5; hour++) {
      await list(app, seller, `Ends in ${hour}h`, {}, { endsAt: fromNow(app, hour * HOUR) });
    }

    const first = await browse(app, { pageSize: 2 });
    expect(titles(first)).toEqual(["Ends in 1h", "Ends in 2h"]);
    expect(first).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
    expect(titles(await browse(app, { pageSize: 2, page: 2 }))).toEqual(["Ends in 3h", "Ends in 4h"]);
    const last = await browse(app, { pageSize: 2, page: 3 });
    expect(titles(last)).toEqual(["Ends in 5h"]);
    expect(last).toMatchObject({ page: 3, total: 5, totalPages: 3 });
    expect(await browse(app, { pageSize: 2, page: 4 })).toMatchObject({ items: [], page: 4, total: 5, totalPages: 3 });
  });

  it("refuses pages below 1 and page sizes above 48", async () => {
    const app = createTestApp();

    const response = await app.http.get("/api/v1/auctions").query({ page: 0, pageSize: 49 });

    expect(response.status).toBe(400);
    expect(response.body.details.map((detail: { path: string }) => detail.path).sort()).toEqual(["page", "pageSize"]);
  });
});

describe("Similar Auctions", () => {
  it("are open Auctions of the same make and model, year within 2 and price within 30%, closest price first", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const bidder = await signIn(app);
    const corolla = (title: string, vehicle: Partial<CreateAuctionRequest["vehicle"]>, startingBid: number) =>
      list(app, seller, title, vehicle, { startingBid, buyNowPrice: null });
    const { auction } = await corolla("This one: 2018, 50k", {}, 5_000_000);
    await corolla("2016, 60k", { year: 2016 }, 6_000_000);
    await corolla("2020, 52k, lower case", { year: 2020, make: "toyota", model: "COROLLA" }, 5_200_000);
    await corolla("2018, 37k", {}, 3_700_000);
    const { auction: bidUp } = await corolla("2018, 30k bid to 64k", {}, 3_000_000);
    await placeBid(app, bidUp, bidder, 6_400_000).expect(201);
    await corolla("Too old: 2015", { year: 2015 }, 5_000_000);
    await corolla("Too new: 2021", { year: 2021 }, 5_000_000);
    await corolla("Too cheap: 34k", {}, 3_400_000);
    await corolla("Too dear: 66k", {}, 6_600_000);
    await corolla("Other model", { model: "Camry" }, 5_000_000);
    await corolla("Other make", { make: "Honda" }, 5_000_000);
    const { auction: closed } = await corolla("Closed", {}, 5_000_000);
    await app.http.post(`/api/v1/auctions/${closed.id}/close`).set(seller.auth).expect(200);

    const response = await app.http.get(`/api/v1/auctions/${auction.id}/similar`);

    expect(response.status).toBe(200);
    expect(titles(response.body)).toEqual(["2020, 52k, lower case", "2016, 60k", "2018, 37k", "2018, 30k bid to 64k"]);
    expect(response.body.serverTime).toBe(app.clock.now().toISOString());
    expect(response.body.items[0]).toMatchObject({ status: "ACTIVE", vehicle: { make: "toyota", model: "COROLLA", year: 2020 } });
  });

  it("are at most 6", async () => {
    const app = createTestApp();
    const seller = await premiumSeller(app);
    const { auction } = await list(app, seller, "This one");
    for (let n = 1; n <= 7; n++) await list(app, seller, `Similar ${n}`);

    const response = await app.http.get(`/api/v1/auctions/${auction.id}/similar`);

    expect(response.body.items).toHaveLength(6);
  });

  it("answer 404 for an Auction that does not exist", async () => {
    const app = createTestApp();

    const unknown = await app.http.get("/api/v1/auctions/0193f2a4-0000-7000-8000-000000000000/similar");
    const notAnId = await app.http.get("/api/v1/auctions/not-an-id/similar");

    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe("AUCTION_NOT_FOUND");
    expect(notAnId.status).toBe(404);
  });
});
