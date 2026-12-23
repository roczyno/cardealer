import { describe, expect, it } from "vitest";
import { auctionInput, createAuction, reachEndTime } from "./support/auctions.ts";
import { uploadPhotos } from "./support/photos.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type Seller = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An instant `ms` after the test clock's current time, as an ISO string. */
const fromNow = (app: App, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();

/** POST /auctions for the Seller; Active now unless `startsAt` is given. */
const create = async (app: App, seller: Seller, timing: { startsAt?: string; endsAt?: string } = {}) =>
  app.http
    .post("/api/v1/auctions")
    .set(seller.auth)
    .send(auctionInput(app, { ...timing, photoIds: await uploadPhotos(app, seller, 1) }));

/** Creates `count` Auctions for the Seller, each of which must succeed. */
async function createMany(app: App, seller: Seller, count: number) {
  for (let i = 0; i < count; i++) await createAuction(app, { seller });
}

describe("Free Plan Auction limit", () => {
  it("lets a Free Seller run one Auction at a time and tells them how to upgrade for a second", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await createAuction(app, { seller: ama });

    const second = await create(app, ama);

    expect(second.status).toBe(403);
    expect(second.body).toEqual({
      code: "PLAN_LIMIT_REACHED",
      message:
        "Your Free Plan allows 1 Scheduled or Active Auction at a time. " +
        "Upgrade to Standard (5 at a time) or Premium (unlimited) on the Billing page to list more.",
      details: {
        plan: "FREE",
        limit: 1,
        inUse: 1,
        upgradeTo: ["STANDARD", "PREMIUM"],
        upgradePath: "/billing",
      },
    });
  });
});

describe("Standard and Premium Plan Auction limits", () => {
  it("lets a Standard Seller run five Auctions at a time, and points to Premium for a sixth", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "STANDARD");
    await createMany(app, ama, 5);

    const sixth = await create(app, ama);

    expect(sixth.status).toBe(403);
    expect(sixth.body.code).toBe("PLAN_LIMIT_REACHED");
    expect(sixth.body.message).toBe(
      "Your Standard Plan allows 5 Scheduled or Active Auctions at a time. " +
        "Upgrade to Premium (unlimited) on the Billing page to list more.",
    );
    expect(sixth.body.details).toEqual({
      plan: "STANDARD",
      limit: 5,
      inUse: 5,
      upgradeTo: ["PREMIUM"],
      upgradePath: "/billing",
    });
  });

  it("puts no limit on a Premium Seller", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM");

    await createMany(app, ama, 8);
    expect((await create(app, ama)).status).toBe(201);
  });

  it("lets only one of two simultaneous creations through when one place is left", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const responses = await Promise.all([create(app, ama), create(app, ama), create(app, ama)]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 403, 403]);
  });

  it("counts each Seller's Auctions separately", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    await createAuction(app, { seller: ama });

    expect((await create(app, kofi)).status).toBe(201);
  });
});

describe("what counts towards the limit", () => {
  it("counts Scheduled Auctions, so scheduling can't get around the limit", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await createAuction(app, { seller: ama, status: "SCHEDULED" });

    const later = await create(app, ama, { startsAt: fromNow(app, 2 * DAY), endsAt: fromNow(app, 3 * DAY) });

    expect(later.status).toBe(403);
    expect(later.body.details).toMatchObject({ plan: "FREE", limit: 1, inUse: 1 });
  });

  it("frees a place once an Auction reaches its end time, even before it is finalised", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);

    reachEndTime(app, auction);
    const ama = await logInAs(app, seller.user);

    expect((await create(app, ama)).status).toBe(201);
  });

  it("frees a place when the Seller closes or deletes an Auction", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const { auction: first } = await createAuction(app, { seller: ama });
    await app.http.post(`/api/v1/auctions/${first.id}/close`).set(ama.auth).expect(200);

    const { auction: second } = await createAuction(app, { seller: ama });
    await app.http.delete(`/api/v1/auctions/${second.id}`).set(ama.auth).expect(204);

    expect((await create(app, ama)).status).toBe(201);
  });
});

describe("when a Subscription lapses", () => {
  it("keeps the Seller's existing Auctions running to their end, and blocks new ones until under the Free limit", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "STANDARD", { endsAt: new Date(fromNow(app, 10 * MINUTE)) });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const response = await create(app, ama, { endsAt: fromNow(app, (i + 1) * DAY) });
      expect(response.status).toBe(201);
      ids.push(response.body.id);
    }

    app.clock.advanceBy(10 * MINUTE);
    const lapsed = await logInAs(app, ama.user);

    for (const id of ids) {
      expect((await app.http.get(`/api/v1/auctions/${id}`)).body.status).toBe("ACTIVE");
    }
    const blocked = await create(app, lapsed);
    expect(blocked.status).toBe(403);
    expect(blocked.body.details).toMatchObject({ plan: "FREE", limit: 1, inUse: 3 });

    // Two of the three end: still at the Free limit.
    app.clock.set(new Date("2026-01-03T09:10:00.000Z"));
    const atLimit = await create(app, await logInAs(app, ama.user));
    expect(atLimit.status).toBe(403);
    expect(atLimit.body.details).toMatchObject({ inUse: 1 });

    // The last one ends: under the limit again.
    app.clock.set(new Date("2026-01-04T09:00:00.000Z"));
    expect((await create(app, await logInAs(app, ama.user))).status).toBe(201);
  });

  it("applies the Plan only from the start of its paid period up to its end", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "STANDARD", {
      startsAt: new Date(fromNow(app, HOUR)),
      endsAt: new Date(fromNow(app, 2 * HOUR)),
    });
    await createAuction(app, { seller: ama });

    expect((await create(app, ama)).body.details).toMatchObject({ plan: "FREE" });
    app.clock.advanceBy(HOUR);
    const during = await logInAs(app, ama.user);
    expect((await create(app, during)).status).toBe(201);
    app.clock.advanceBy(HOUR);
    expect((await create(app, await logInAs(app, ama.user))).body.details).toMatchObject({ plan: "FREE", inUse: 2 });
  });
});

describe("the Plan catalogue", () => {
  it("lists each Plan with its Auction limit, and the paid Plans' prices and durations set on the server", async () => {
    const app = createTestApp();

    const response = await app.http.get("/api/v1/plans");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      plans: [
        { plan: "FREE", auctionLimit: 1, price: null, durationDays: null },
        { plan: "STANDARD", auctionLimit: 5, price: 15_000, durationDays: 30 },
        { plan: "PREMIUM", auctionLimit: null, price: 40_000, durationDays: 30 },
      ],
    });
  });

  it("takes prices and the duration from config", async () => {
    const app = createTestApp({
      env: { PLAN_STANDARD_PRICE_PESEWAS: "20000", PLAN_PREMIUM_PRICE_PESEWAS: "55000", PLAN_DURATION_DAYS: "31" },
    });

    const { body } = await app.http.get("/api/v1/plans").expect(200);

    expect(body.plans.slice(1)).toEqual([
      { plan: "STANDARD", auctionLimit: 5, price: 20_000, durationDays: 31 },
      { plan: "PREMIUM", auctionLimit: null, price: 55_000, durationDays: 31 },
    ]);
  });
});

describe("the Seller's current Plan", () => {
  it("shows a Free Seller their Plan and how many Auctions they are running against the limit", async () => {
    const app = createTestApp();
    const { seller } = await createAuction(app, { status: "SCHEDULED" });

    const response = await app.http.get("/api/v1/me/plan").set(seller.auth);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ plan: "FREE", endsAt: null, auctionLimit: 1, auctionsInUse: 1 });
  });

  it("shows the paid Plan until its period ends, then Free again", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM", { endsAt: new Date("2026-01-01T09:10:00.000Z") });
    await createMany(app, ama, 2);

    expect((await app.http.get("/api/v1/me/plan").set(ama.auth)).body).toEqual({
      plan: "PREMIUM",
      endsAt: "2026-01-01T09:10:00.000Z",
      auctionLimit: null,
      auctionsInUse: 2,
    });

    app.clock.advanceBy(10 * MINUTE);
    const lapsed = await logInAs(app, ama.user);
    expect((await app.http.get("/api/v1/me/plan").set(lapsed.auth)).body).toEqual({
      plan: "FREE",
      endsAt: null,
      auctionLimit: 1,
      auctionsInUse: 2,
    });
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();

    expect((await app.http.get("/api/v1/me/plan")).status).toBe(401);
  });
});
