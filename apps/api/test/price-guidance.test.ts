import type { CreateAuctionRequest } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { auctionInput, createAuction } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type User = Awaited<ReturnType<typeof signIn>>;
type VehicleOverrides = Partial<CreateAuctionRequest["vehicle"]>;

// The test clock starts on Thursday 1 January 2026, 09:00 UTC (Ghana time).
const MINUTE = 60 * 1000;
const GHS = 100;

/** The Vehicle the Seller is pricing in most tests: a 2018 Toyota Corolla with 84,000 km. */
const corolla = {
  make: "Toyota",
  model: "Corolla",
  year: 2018,
  mileageKm: 84_000,
  transmission: "AUTOMATIC",
  fuelType: "PETROL",
  bodyType: "SEDAN",
  conditionIssues: ["PAINT_DAMAGE"],
  conditionNotes: "Small scratch on the rear bumper.",
};

const askForGuidance = (app: App, user: User, vehicle: Record<string, unknown> = corolla) =>
  app.http.post("/api/v1/auctions/price-guidance").set(user.auth).send({ vehicle });

/** A model reply: its own estimate of the likely winning price, in whole cedis. */
const estimate = (estimatedPrice: number, reasoning = "Comparable Corollas sold for about this.") => ({
  estimatedPrice,
  reasoning,
});

/**
 * Marketplace history, made through the API: Auctions that a Buyer won with Buy Now (closed with a
 * Winner), one minute apart on the clock. `phase()` moves the clock and logs everyone in again.
 */
async function market(app: App) {
  let seller = await signIn(app);
  let buyer = await signIn(app);
  await givenSubscription(app, seller.user, "PREMIUM");

  const list = (title: string, vehicle: VehicleOverrides, price: number) =>
    createAuction(app, {
      seller,
      input: {
        title,
        startingBid: Math.round(price / 2),
        buyNowPrice: price,
        vehicle: { ...auctionInput(app).vehicle, ...vehicle },
      },
    });

  return {
    /** Sells a Vehicle for `price` (pesewas) with Buy Now; returns the Auction's id. */
    async sell(title: string, vehicle: VehicleOverrides, price: number) {
      const { auction } = await list(title, vehicle, price);
      await buyNow(app, auction, buyer).expect(200);
      app.clock.set(new Date(app.clock.now().getTime() + MINUTE));
      return auction.id;
    },
    /** Lists a Vehicle that doesn't sell: still Active with a Bid, or closed by the Seller without one. */
    async listUnsold(title: string, vehicle: VehicleOverrides, how: "ACTIVE_WITH_BID" | "SELLER_CLOSED") {
      const { auction } = await list(title, vehicle, 9_000_000);
      if (how === "ACTIVE_WITH_BID") await placeBid(app, auction, buyer, 4_500_000).expect(201);
      else await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);
    },
    async phase(at: string) {
      app.clock.set(new Date(at));
      seller = await logInAs(app, seller.user);
      buyer = await logInAs(app, buyer.user);
      await givenSubscription(app, seller.user, "PREMIUM");
    },
  };
}

describe("price guidance: comparables", () => {
  it("uses Closed Auctions with a Winner, same make and model, year ±2, similar mileage, from the last 12 months", async () => {
    const app = createTestApp();
    const history = await market(app);
    await history.sell("Sold 13 months ago", {}, 7_000_000);
    await history.phase("2026-03-01T09:00:00.000Z");
    const elevenMonthsAgo = await history.sell("Sold 11 months ago", {}, 7_100_000);
    await history.phase("2027-02-01T09:00:00.000Z");
    const older = await history.sell("2016, lower case make and model", { make: "toyota", model: "corolla", year: 2016 }, 7_200_000);
    const newer = await history.sell("2020 with 105,000 km", { year: 2020, mileageKm: 105_000 }, 7_300_000);
    const lowMileage = await history.sell("63,000 km", { mileageKm: 63_000 }, 7_400_000);
    await history.sell("2015: 3 years older", { year: 2015 }, 1_000_000);
    await history.sell("2021: 3 years newer", { year: 2021 }, 1_000_000);
    await history.sell("120,000 km", { mileageKm: 120_000 }, 1_000_000);
    await history.sell("50,000 km", { mileageKm: 50_000 }, 1_000_000);
    await history.sell("A Camry", { model: "Camry" }, 1_000_000);
    await history.sell("A Honda", { make: "Honda", model: "Corolla" }, 1_000_000);
    await history.listUnsold("Still Active with a Bid", {}, "ACTIVE_WITH_BID");
    await history.listUnsold("Closed by the Seller, no Winner", {}, "SELLER_CLOSED");
    const ama = await signIn(app);
    app.ai.replyWith(estimate(72_000));

    const response = await askForGuidance(app, ama);

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.comparables.map((c: { auctionId: string }) => c.auctionId)).toEqual([
      lowMileage,
      newer,
      older,
      elevenMonthsAgo,
    ]);
    expect(response.body.comparables[0]).toEqual({
      auctionId: lowMileage,
      title: "63,000 km",
      year: 2018,
      mileageKm: 63_000,
      price: 7_400_000,
      closedAt: expect.any(String),
    });
    expect(response.body.criteria).toEqual({
      make: "Toyota",
      model: "Corolla",
      yearMin: 2016,
      yearMax: 2020,
      mileageMinKm: 63_000,
      mileageMaxKm: 105_000,
      closedFrom: "2026-02-01T09:09:00.000Z",
      closedTo: "2027-02-01T09:09:00.000Z",
    });
  });
});
