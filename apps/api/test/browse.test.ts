import type { CreateAuctionRequest } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { auctionInput, createAuction } from "./support/auctions.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type Seller = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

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
    const seller = await signIn(app);
    await list(app, seller, "Ends in two days", {}, { endsAt: fromNow(app, 48 * HOUR) });
    const { auction } = await list(app, seller, "Ends in two hours", {}, { endsAt: fromNow(app, 2 * HOUR) });

    const page = await browse(app);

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
      startingBid: 5_000_000,
      buyNowPrice: 9_000_000,
      currentBid: null,
      bidCount: 0,
      startsAt: app.clock.now().toISOString(),
      endsAt: fromNow(app, 2 * HOUR),
      timeLeft: 2 * HOUR,
      createdAt: app.clock.now().toISOString(),
    });
  });
});
