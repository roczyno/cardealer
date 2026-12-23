import { describe, expect, it } from "vitest";
import { auctionInput, createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An instant `ms` after the test clock's current time, as an ISO string. */
const fromNow = (app: App, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

describe("creating an Auction", () => {
  it("lets a Verified User list a Vehicle that starts now, and reads it back as Active", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah" });

    const created = await app.http.post("/api/v1/auctions").set(ama.auth).send(auctionInput(app));

    expect(created.status).toBe(201);
    expect(created.get("Location")).toBe(`/api/v1/auctions/${created.body.id}`);
    const read = await app.http.get(`/api/v1/auctions/${created.body.id}`);
    expect(read.status).toBe(200);
    expect(read.body).toEqual(created.body);
    expect(read.body).toEqual({
      id: expect.any(String),
      title: "2018 Toyota Corolla LE, one owner",
      status: "ACTIVE",
      vehicle: {
        make: "Toyota",
        model: "Corolla",
        year: 2018,
        mileageKm: 84_000,
        engineSizeCc: 1800,
        colour: "Silver",
        transmission: "AUTOMATIC",
        fuelType: "PETROL",
        bodyType: "SEDAN",
        conditionIssues: ["PAINT_DAMAGE"],
        conditionNotes: "Small scratch on the rear bumper.",
        description: "Well maintained, full service history, new tyres last year.",
        vin: "2T1BURHE5JC012345",
      },
      location: { region: "GREATER_ACCRA", city: "Accra" },
      startingBid: 5_000_000,
      buyNowPrice: 9_000_000,
      currentBid: null,
      bidCount: 0,
      seller: { id: ama.user.id, displayName: "Ama M." },
      startsAt: "2026-01-01T09:00:00.000Z",
      endsAt: "2026-01-02T09:00:00.000Z",
      closedAt: null,
      closeReason: null,
      outcome: null,
      timeLeft: DAY,
      serverTime: "2026-01-01T09:00:00.000Z",
      createdAt: "2026-01-01T09:00:00.000Z",
    });
  });
});

describe("Auction status and time left", () => {
  it("is Scheduled until its start time, then Active, then Closed at its end time", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const read = async (id: string) => (await app.http.get(`/api/v1/auctions/${id}`).expect(200)).body;

    const created = await app.http
      .post("/api/v1/auctions")
      .set(ama.auth)
      .send(auctionInput(app, { startsAt: fromNow(app, 2 * HOUR), endsAt: fromNow(app, 2 * HOUR + DAY) }))
      .expect(201);
    expect(created.body).toMatchObject({ status: "SCHEDULED", startsAt: "2026-01-01T11:00:00.000Z", timeLeft: 2 * HOUR + DAY });

    app.clock.advanceBy(2 * HOUR - 1);
    expect(await read(created.body.id)).toMatchObject({ status: "SCHEDULED", timeLeft: DAY + 1 });

    app.clock.advanceBy(1);
    expect(await read(created.body.id)).toMatchObject({
      status: "ACTIVE",
      timeLeft: DAY,
      serverTime: "2026-01-01T11:00:00.000Z",
    });

    app.clock.advanceBy(DAY - 1);
    expect(await read(created.body.id)).toMatchObject({ status: "ACTIVE", timeLeft: 1 });

    // Past its end time it no longer accepts Bids, whether or not the close job has run yet.
    app.clock.advanceBy(1);
    expect(await read(created.body.id)).toMatchObject({ status: "CLOSED", timeLeft: 0 });
  });

  it("test helpers create Active and Scheduled Auctions and move the clock to their start and end", async () => {
    const app = createTestApp();
    const read = async (id: string) => (await app.http.get(`/api/v1/auctions/${id}`).expect(200)).body;

    const { auction: active } = await createAuction(app);
    const { auction: scheduled, seller } = await createAuction(app, { status: "SCHEDULED" });
    expect(await read(active.id)).toMatchObject({ status: "ACTIVE" });
    expect(await read(scheduled.id)).toMatchObject({ status: "SCHEDULED", seller: { id: seller.user.id } });

    startAuction(app, scheduled);
    expect(await read(scheduled.id)).toMatchObject({ status: "ACTIVE" });
    // The Seller's access token still works after the move.
    await app.http.get("/api/v1/__test__/auth/verified").set(seller.auth).expect(200);

    reachEndTime(app, scheduled);
    expect(await read(scheduled.id)).toMatchObject({ status: "CLOSED", timeLeft: 0 });
  });

  it("answers 404 AUCTION_NOT_FOUND for an unknown id", async () => {
    const app = createTestApp();

    for (const id of ["0190f5c1-0000-7000-8000-000000000000", "not-a-uuid"]) {
      const response = await app.http.get(`/api/v1/auctions/${id}`);
      expect(response.status).toBe(404);
      expect(response.body.code).toBe("AUCTION_NOT_FOUND");
    }
  });
});
