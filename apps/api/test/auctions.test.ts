import { describe, expect, it } from "vitest";
import { auctionInput, createAuction, reachEndTime, startAuction } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { uploadPhotos } from "./support/photos.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A create-Auction body that tests may break in any way. */
type LooseInput = Record<string, unknown> & { vehicle: Record<string, unknown> };

/** An instant `ms` after the test clock's current time, as an ISO string. */
const fromNow = (app: App, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

describe("creating an Auction", () => {
  it("lets a Verified User list a Vehicle that starts now, and reads it back as Active", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah" });

    const photoIds = await uploadPhotos(app, ama, 1);

    const created = await app.http.post("/api/v1/auctions").set(ama.auth).send(auctionInput(app, { photoIds }));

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
      photos: [{ id: photoIds[0], url: expect.stringMatching(/^\/api\/v1\/__storage__\/photos\/.+\.jpg$/) }],
      startingBid: 5_000_000,
      buyNowPrice: 9_000_000,
      currentBid: null,
      bidCount: 0,
      minimumBid: 5_000_000,
      buyNowAvailable: true,
      seller: {
        id: ama.user.id,
        displayName: "Ama M.",
        // No Sales or Ratings yet (see ratings.test.ts).
        reputation: { averageRating: null, ratingCount: 0, completionRate: null, completedSales: 0, resolvedSales: 0 },
      },
      featured: false, // Ama is on the Free Plan
      startsAt: "2026-01-01T09:00:00.000Z",
      endsAt: "2026-01-02T09:00:00.000Z",
      closedAt: null,
      closeReason: null,
      outcome: null,
      removal: null,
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
      .send(
        auctionInput(app, {
          startsAt: fromNow(app, 2 * HOUR),
          endsAt: fromNow(app, 2 * HOUR + DAY),
          photoIds: await uploadPhotos(app, ama, 1),
        }),
      )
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

describe("who can create an Auction", () => {
  it("refuses anyone not signed in", async () => {
    const app = createTestApp();

    const response = await app.http.post("/api/v1/auctions").send(auctionInput(app));

    expect(response.status).toBe(401);
    expect(response.body.code).toBe("UNAUTHENTICATED");
  });

  it("refuses a user whose email is not verified, and creates nothing", async () => {
    const app = createTestApp();
    const kofi = await signIn(app, { verified: false });

    const response = await app.http.post("/api/v1/auctions").set(kofi.auth).send(auctionInput(app));

    expect(response.status).toBe(403);
    expect(response.body.code).toBe("EMAIL_NOT_VERIFIED");
    expect(await app.deps.db.auction.count()).toBe(0);
  });
});

describe("Auction validation", () => {
  /** Posts an Auction built from the valid input with `change` applied; returns the error details' paths. */
  async function rejectedPaths(app: App, change: (input: LooseInput) => void) {
    const ama = await signIn(app);
    const photoIds = await uploadPhotos(app, ama, 1);
    const input = structuredClone(auctionInput(app, { photoIds })) as unknown as LooseInput;
    change(input);
    const response = await app.http.post("/api/v1/auctions").set(ama.auth).send(input);
    expect(response.status, JSON.stringify(response.body)).toBe(400);
    expect(response.body.code).toBe("VALIDATION_FAILED");
    return (response.body.details as Array<{ path: string }>).map(({ path }) => path);
  }

  it("requires the Vehicle's structured fields", async () => {
    const app = createTestApp();

    const paths = await rejectedPaths(app, (input) => {
      for (const field of ["make", "model", "year", "mileageKm", "colour", "description"]) {
        Reflect.deleteProperty(input.vehicle, field);
      }
    });

    expect(paths).toEqual(
      expect.arrayContaining([
        "vehicle.make",
        "vehicle.model",
        "vehicle.year",
        "vehicle.mileageKm",
        "vehicle.colour",
        "vehicle.description",
      ]),
    );
  });

  it("only accepts transmission, fuel type, body type and condition issues from the fixed lists", async () => {
    const app = createTestApp();

    const paths = await rejectedPaths(app, ({ vehicle }) => {
      vehicle.transmission = "TIPTRONIC";
      vehicle.fuelType = "STEAM";
      vehicle.bodyType = "SPACESHIP";
      vehicle.conditionIssues = ["ACCIDENT_DAMAGE", "HAUNTED"];
    });

    expect(paths).toEqual(
      expect.arrayContaining(["vehicle.transmission", "vehicle.fuelType", "vehicle.bodyType", "vehicle.conditionIssues.1"]),
    );
  });

  it("checks mileage is whole kilometres, the year is not in the future and the VIN is 17 characters", async () => {
    const app = createTestApp();

    expect(await rejectedPaths(app, ({ vehicle }) => (vehicle.mileageKm = 1200.5))).toEqual(["vehicle.mileageKm"]);
    expect(await rejectedPaths(app, ({ vehicle }) => (vehicle.mileageKm = -1))).toEqual(["vehicle.mileageKm"]);
    // The clock reads 2026: next year's models are on sale, the year after's are not.
    expect(await rejectedPaths(app, ({ vehicle }) => (vehicle.year = 2028))).toEqual(["vehicle.year"]);
    expect(await rejectedPaths(app, ({ vehicle }) => (vehicle.vin = "TOO-SHORT"))).toEqual(["vehicle.vin"]);
    expect(await rejectedPaths(app, ({ vehicle }) => (vehicle.vin = "2T1BURHE5JC01234O"))).toEqual(["vehicle.vin"]);
  });

  it("requires the engine size except for electric vehicles", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    expect(await rejectedPaths(app, ({ vehicle }) => delete vehicle.engineSizeCc)).toEqual(["vehicle.engineSizeCc"]);

    const base = auctionInput(app, { photoIds: await uploadPhotos(app, ama, 1) });
    const electric = await app.http
      .post("/api/v1/auctions")
      .set(ama.auth)
      .send({ ...base, vehicle: { ...base.vehicle, fuelType: "ELECTRIC", engineSizeCc: null } });
    expect(electric.status).toBe(201);
    expect(electric.body.vehicle).toMatchObject({ fuelType: "ELECTRIC", engineSizeCc: null });
  });

  it("stores the optional fields normalised: no VIN, no notes, an upper-cased VIN, no duplicate issues", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM"); // lists two Auctions
    const base = auctionInput(app);
    const [first, second] = await uploadPhotos(app, ama, 2);

    const withoutOptional = await app.http
      .post("/api/v1/auctions")
      .set(ama.auth)
      .send({ ...base, photoIds: [first], buyNowPrice: undefined, vehicle: { ...base.vehicle, vin: undefined, conditionNotes: "", conditionIssues: [] } })
      .expect(201);
    expect(withoutOptional.body).toMatchObject({
      buyNowPrice: null,
      vehicle: { vin: null, conditionNotes: null, conditionIssues: [] },
    });

    const normalised = await app.http
      .post("/api/v1/auctions")
      .set(ama.auth)
      .send({ ...base, photoIds: [second], vehicle: { ...base.vehicle, vin: " 2t1burhe5jc012345 ", conditionIssues: ["RUST", "RUST", "TYRES_WORN"] } })
      .expect(201);
    expect(normalised.body.vehicle).toMatchObject({ vin: "2T1BURHE5JC012345", conditionIssues: ["RUST", "TYRES_WORN"] });
  });

  it("takes the Location as one of Ghana's 16 regions plus a city or town in that region", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    expect(await rejectedPaths(app, (input) => (input.location = { region: "LAGOS", city: "Ikeja" }))).toEqual([
      "location.region",
    ]);
    expect(await rejectedPaths(app, (input) => (input.location = { region: "ASHANTI", city: "Accra" }))).toEqual([
      "location.city",
    ]);

    const kumasi = await app.http
      .post("/api/v1/auctions")
      .set(ama.auth)
      .send(auctionInput(app, { location: { region: "ASHANTI", city: "Kumasi" }, photoIds: await uploadPhotos(app, ama, 1) }));
    expect(kumasi.status).toBe(201);
    expect(kumasi.body.location).toEqual({ region: "ASHANTI", city: "Kumasi" });
  });

  it("requires a Starting Bid in whole pesewas and a Buy Now Price above it", async () => {
    const app = createTestApp();

    expect(await rejectedPaths(app, (input) => delete input.startingBid)).toEqual(["startingBid"]);
    expect(await rejectedPaths(app, (input) => (input.startingBid = 0))).toEqual(["startingBid"]);
    expect(await rejectedPaths(app, (input) => (input.startingBid = 50_000.5))).toEqual(["startingBid"]);
    expect(await rejectedPaths(app, (input) => (input.buyNowPrice = input.startingBid))).toEqual(["buyNowPrice"]);
    expect(await rejectedPaths(app, (input) => (input.buyNowPrice = (input.startingBid as number) - 100))).toEqual(["buyNowPrice"]);
  });

  it("refuses a start time in the past", async () => {
    const app = createTestApp();

    const paths = await rejectedPaths(app, (input) => (input.startsAt = fromNow(app, -1)));

    expect(paths).toEqual(["startsAt"]);
  });

  it("requires the end time after the start time", async () => {
    const app = createTestApp();

    expect(await rejectedPaths(app, (input) => (input.endsAt = fromNow(app, 0)))).toEqual(["endsAt"]);
    expect(
      await rejectedPaths(app, (input) => {
        input.startsAt = fromNow(app, 2 * DAY);
        input.endsAt = fromNow(app, DAY);
      }),
    ).toEqual(["endsAt"]);
  });

  it("keeps the duration between 1 hour and 30 days by default", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM"); // lists three Auctions
    const create = async (startsAt: string | undefined, endsAt: string) =>
      app.http
        .post("/api/v1/auctions")
        .set(ama.auth)
        .send(auctionInput(app, { startsAt, endsAt, photoIds: await uploadPhotos(app, ama, 1) }));

    expect(await rejectedPaths(app, (input) => (input.endsAt = fromNow(app, HOUR - 1)))).toEqual(["endsAt"]);
    expect(await rejectedPaths(app, (input) => (input.endsAt = fromNow(app, 30 * DAY + 1)))).toEqual(["endsAt"]);
    // Measured from the start, not from now.
    expect(
      await rejectedPaths(app, (input) => {
        input.startsAt = fromNow(app, DAY);
        input.endsAt = fromNow(app, DAY + 30 * MINUTE);
      }),
    ).toEqual(["endsAt"]);

    expect((await create(undefined, fromNow(app, HOUR))).status).toBe(201);
    expect((await create(undefined, fromNow(app, 30 * DAY))).status).toBe(201);
    expect((await create(fromNow(app, 10 * DAY), fromNow(app, 40 * DAY))).status).toBe(201);
  });

  it("takes the duration limits from config", async () => {
    const app = createTestApp({ env: { AUCTION_MIN_DURATION_MINUTES: "10", AUCTION_MAX_DURATION_DAYS: "2" } });
    const ama = await signIn(app);
    const create = async (endsAt: string) =>
      app.http.post("/api/v1/auctions").set(ama.auth).send(auctionInput(app, { endsAt, photoIds: await uploadPhotos(app, ama, 1) }));

    expect((await create(fromNow(app, 10 * MINUTE))).status).toBe(201);
    const tooLong = await create(fromNow(app, 2 * DAY + 1));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.details).toEqual([
      { path: "endsAt", message: "Run the Auction for at most 2 days", code: "custom" },
    ]);
  });
});

describe("the Seller closing or deleting an Auction before its first Bid", () => {
  const close = (app: App, id: string, auth?: Record<string, string>) =>
    app.http.post(`/api/v1/auctions/${id}/close`).set(auth ?? {});
  const remove = (app: App, id: string, auth?: Record<string, string>) =>
    app.http.delete(`/api/v1/auctions/${id}`).set(auth ?? {});

  it("closes an Active Auction with no Bids as Unsold", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    app.clock.advanceBy(10 * MINUTE);

    const response = await close(app, auction.id, seller.auth);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: "CLOSED",
      closedAt: "2026-01-01T09:10:00.000Z",
      closeReason: "SELLER_CLOSED",
      outcome: "UNSOLD",
      timeLeft: 0,
      endsAt: auction.endsAt,
    });
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toEqual(response.body);
  });

  it("announces the close after it commits, and nothing when the close is refused", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);

    await close(app, auction.id, kofi.auth).expect(403);
    expect(app.auctionEvents.published).toEqual([]);
    await close(app, auction.id, seller.auth).expect(200);

    expect(app.auctionEvents.published).toEqual([
      {
        type: "AUCTION_CLOSED",
        auctionId: auction.id,
        closeReason: "SELLER_CLOSED",
        winnerId: null,
        currentBid: null,
        closedAt: new Date("2026-01-01T09:00:00.000Z"),
      },
    ]);
  });

  it("closes a Scheduled Auction, which then never becomes Active", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { status: "SCHEDULED" });

    await close(app, auction.id, seller.auth).expect(200);

    startAuction(app, auction);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "CLOSED", outcome: "UNSOLD" });
  });

  it("deletes an Auction with no Bids", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);

    const response = await remove(app, auction.id, seller.auth);

    expect(response.status).toBe(204);
    await app.http.get(`/api/v1/auctions/${auction.id}`).expect(404);
  });

  it("deletes an Auction the Seller already closed as Unsold", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await close(app, auction.id, seller.auth).expect(200);

    await remove(app, auction.id, seller.auth).expect(204);
  });

  it("refuses to delete an Auction someone asked the Seller about, keeping their messages; closing still works", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    const { body: conversation } = await app.http
      .post(`/api/v1/auctions/${auction.id}/conversation`)
      .set(kofi.auth)
      .expect(201);
    await app.http
      .post(`/api/v1/conversations/${conversation.id}/messages`)
      .set(kofi.auth)
      .send({ body: "Is the price negotiable?" })
      .expect(201);

    const response = await remove(app, auction.id, seller.auth);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("AUCTION_NOT_DELETABLE");
    const messages = await app.http.get(`/api/v1/conversations/${conversation.id}/messages`).set(kofi.auth).expect(200);
    expect(messages.body.items).toEqual([expect.objectContaining({ body: "Is the price negotiable?" })]);
    await close(app, auction.id, seller.auth).expect(200);
  });

  it("refuses to delete an Auction with an open Report, so it stays in the Admin queue", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    const admin = await signIn(app, { role: "ADMIN" });
    await app.http
      .post(`/api/v1/auctions/${auction.id}/reports`)
      .set(kofi.auth)
      .send({ category: "MISLEADING_DESCRIPTION", details: "The mileage in the photos is much higher." })
      .expect(201);

    const response = await remove(app, auction.id, seller.auth);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("AUCTION_NOT_DELETABLE");
    const queue = await app.http.get("/api/v1/admin/reports").set(admin.auth).expect(200);
    expect(queue.body.items).toEqual([expect.objectContaining({ auction: expect.objectContaining({ id: auction.id }) })]);
  });

  it("deletes an Auction whose only Report an Admin dismissed", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    const admin = await signIn(app, { role: "ADMIN" });
    const { body: filed } = await app.http
      .post(`/api/v1/auctions/${auction.id}/reports`)
      .set(kofi.auth)
      .send({ category: "MISLEADING_DESCRIPTION", details: "The mileage in the photos is much higher." })
      .expect(201);
    await app.http.post(`/api/v1/admin/reports/${filed.id}/dismiss`).set(admin.auth).send({}).expect(200);

    await remove(app, auction.id, seller.auth).expect(204);
  });

  it("refuses to close or delete once the Auction has a Bid: it runs to its end time", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    for (const response of [await close(app, auction.id, seller.auth), await remove(app, auction.id, seller.auth)]) {
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("AUCTION_HAS_BIDS");
    }
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body).toMatchObject({ status: "ACTIVE", bidCount: 1 });
  });

  it("refuses to close an Auction that is already Closed, including one past its end time", async () => {
    const app = createTestApp();
    const seller = await signIn(app);
    await givenSubscription(app, seller.user, "STANDARD"); // lists two Auctions
    const { auction } = await createAuction(app, { seller });
    const { auction: closed } = await createAuction(app, { seller });
    await close(app, closed.id, seller.auth).expect(200);

    const twice = await close(app, closed.id, seller.auth);
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe("AUCTION_CLOSED");

    reachEndTime(app, auction);
    const pastEnd = await close(app, auction.id, (await logInAs(app, seller.user)).auth);
    expect(pastEnd.status).toBe(409);
    expect(pastEnd.body.code).toBe("AUCTION_CLOSED");
  });

  it("only lets the Seller close or delete", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);

    for (const response of [await close(app, auction.id, kofi.auth), await remove(app, auction.id, kofi.auth)]) {
      expect(response.status).toBe(403);
      expect(response.body.code).toBe("NOT_SELLER");
    }
    for (const response of [await close(app, auction.id), await remove(app, auction.id)]) {
      expect(response.status).toBe(401);
    }
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`)).body.status).toBe("ACTIVE");
  });

  it("answers 404 for an unknown Auction", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const unknown = "0190f5c1-0000-7000-8000-000000000000";

    expect((await close(app, unknown, ama.auth)).body.code).toBe("AUCTION_NOT_FOUND");
    expect((await remove(app, unknown, ama.auth)).status).toBe(404);
  });
});
