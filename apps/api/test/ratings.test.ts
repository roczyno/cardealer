import { describe, expect, it } from "vitest";
import type { ProfileRating } from "@cardealer/contracts";
import { createAuction } from "./support/auctions.ts";
import { buyNow } from "./support/bids.ts";
import { addFailingSubscriber } from "./support/event-faults.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A Sale between `seller` and `winner` (new users by default), won with Buy Now. `outcome` COMPLETED
 * (default) has both parties confirm; FELL_THROUGH has the Seller mark it; PENDING leaves it open.
 * Sessions come back fresh.
 */
async function givenSale(
  app: TestApp,
  options: { seller?: Party; winner?: Party; outcome?: "COMPLETED" | "FELL_THROUGH" | "PENDING"; title?: string } = {},
) {
  const seller = options.seller ? await logInAs(app, options.seller.user) : await signIn(app, { firstName: "Kwame", lastName: "Asante" });
  const winner = options.winner ? await logInAs(app, options.winner.user) : await signIn(app, { firstName: "Esi", lastName: "Owusu" });
  const { auction } = await createAuction(app, {
    seller,
    input: { startingBid: 5_000_000, buyNowPrice: 9_000_000, ...(options.title ? { title: options.title } : {}) },
  });
  await buyNow(app, auction, winner).expect(200);
  await app.jobs.runDue();
  const [sale] = (await app.http.get("/api/v1/sales").set(winner.auth).expect(200)).body.items as Array<{ id: string }>;
  if (!sale) throw new Error("No Sale was created");
  const outcome = options.outcome ?? "COMPLETED";
  if (outcome === "COMPLETED") {
    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(seller.auth).expect(200);
    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(winner.auth).expect(200);
  }
  if (outcome === "FELL_THROUGH") {
    await app.http.post(`/api/v1/sales/${sale.id}/fell-through`).set(seller.auth).send({ reason: "No show" }).expect(200);
  }
  return { sale, auction, seller, winner };
}

/**
 * PUT /sales/:id/rating as `party`, expecting `status`. Sessions last 15 minutes and these tests move
 * the clock by days, so each call logs the party in again.
 */
async function rate(app: TestApp, sale: { id: string }, party: Party, body: object, status: number) {
  const { auth } = await logInAs(app, party.user);
  return app.http.put(`/api/v1/sales/${sale.id}/rating`).set(auth).send(body).expect(status);
}

const getSale = async (app: TestApp, sale: { id: string }, party: Party) =>
  (await app.http.get(`/api/v1/sales/${sale.id}`).set((await logInAs(app, party.user)).auth).expect(200)).body;

describe("rating a Completed Sale", () => {
  it("lets the Winner rate the Seller, and both parties see the Rating on the Sale", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);
    const completedAt = app.clock.now();
    app.clock.advanceBy(HOUR);

    const response = await rate(app, sale, winner, { score: 4, comment: "  Honest seller, car as described.  " }, 201);

    const rating = {
      id: expect.any(String),
      score: 4,
      comment: "Honest seller, car as described.",
      rater: { id: winner.user.id, displayName: "Esi O." },
      raterRole: "WINNER",
      createdAt: app.clock.now().toISOString(),
      editableUntil: new Date(app.clock.now().getTime() + DAY).toISOString(),
    };
    expect(response.body).toMatchObject({
      id: sale.id,
      role: "WINNER",
      ratings: {
        mine: rating,
        theirs: null,
        closesAt: new Date(completedAt.getTime() + 30 * DAY).toISOString(),
        canRate: true,
      },
    });
    expect((await getSale(app, sale, seller)).ratings).toMatchObject({ mine: null, theirs: rating, canRate: true });
  });
});

describe("one Rating per party", () => {
  it("lets the Seller rate the Winner too, each party seeing their own and the other's", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);
    await rate(app, sale, winner, { score: 5, comment: "Great seller" }, 201);

    const response = await rate(app, sale, seller, { score: 3, comment: "Paid late" }, 201);

    expect(response.body.ratings).toMatchObject({
      mine: { score: 3, comment: "Paid late", raterRole: "SELLER", rater: { id: seller.user.id } },
      theirs: { score: 5, comment: "Great seller", raterRole: "WINNER", rater: { id: winner.user.id } },
    });
    expect((await getSale(app, sale, winner)).ratings).toMatchObject({ mine: { score: 5 }, theirs: { score: 3 } });
  });

  it("edits the party's Rating when they rate again within 24 hours", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    const first = await rate(app, sale, winner, { score: 2, comment: "Slow to reply" }, 201);

    app.clock.advanceBy(23 * HOUR);
    const edited = await rate(app, sale, winner, { score: 4, comment: "Slow to reply, but fair" }, 200);

    expect(edited.body.ratings.mine).toEqual({
      ...first.body.ratings.mine,
      score: 4,
      comment: "Slow to reply, but fair",
    });
    expect(edited.body.ratings.canRate).toBe(true);
    expect(app.ratingEvents.map((event) => [event.type, event.rating.score])).toEqual([
      ["RATING_GIVEN", 2],
      ["RATING_EDITED", 4],
    ]);
  });

  it("can't be edited after 24 hours", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    await rate(app, sale, winner, { score: 2, comment: "Slow to reply" }, 201);

    app.clock.advanceBy(24 * HOUR + MINUTE);
    const response = await rate(app, sale, winner, { score: 5, comment: "Changed my mind" }, 409);

    expect(response.body.code).toBe("RATING_LOCKED");
    expect((await getSale(app, sale, winner)).ratings).toMatchObject({
      mine: { score: 2, comment: "Slow to reply" },
      canRate: false,
    });
    expect(app.ratingEvents.map((event) => event.type)).toEqual(["RATING_GIVEN"]);
  });

  it("is given only once when the same party submits twice at the same moment", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    const { auth } = await logInAs(app, winner.user);

    const statuses = await Promise.all(
      [1, 2].map(async (score) =>
        (await app.http.put(`/api/v1/sales/${sale.id}/rating`).set(auth).send({ score, comment: "Fine" })).status,
      ),
    );

    expect(statuses.sort()).toEqual([200, 201]);
    // The two requests publish concurrently (after their subscribers, e.g. Notifications), in either order.
    expect(app.ratingEvents.map((event) => event.type).sort()).toEqual(["RATING_EDITED", "RATING_GIVEN"]);
  });
});

describe("who can rate, and when", () => {
  it("is refused until the Sale is Completed, and when it Fell Through", async () => {
    const app = createTestApp();
    const pending = await givenSale(app, { outcome: "PENDING" });
    const fellThrough = await givenSale(app, { outcome: "FELL_THROUGH" });

    for (const { sale, winner, seller } of [pending, fellThrough]) {
      expect((await rate(app, sale, winner, { score: 1, comment: "Never showed" }, 409)).body.code).toBe("SALE_NOT_COMPLETED");
      expect((await getSale(app, sale, seller)).ratings).toEqual({ mine: null, theirs: null, closesAt: null, canRate: false });
    }
    expect(app.ratingEvents).toEqual([]);
  });

  it("is open to the Sale's two parties only", async () => {
    const app = createTestApp();
    const { sale } = await givenSale(app);
    const stranger = await signIn(app);

    expect((await rate(app, sale, stranger, { score: 5, comment: "Hi" }, 404)).body.code).toBe("SALE_NOT_FOUND");
    await app.http.put(`/api/v1/sales/not-a-uuid/rating`).set(stranger.auth).send({ score: 5, comment: "Hi" }).expect(404);
    await app.http.put(`/api/v1/sales/${sale.id}/rating`).send({ score: 5, comment: "Hi" }).expect(401);
  });

  it("is open for 30 days after the Sale was Completed", async () => {
    const app = createTestApp();
    const late = await givenSale(app);
    const inTime = await givenSale(app);

    app.clock.advanceBy(30 * DAY - MINUTE);
    await rate(app, inTime.sale, inTime.winner, { score: 5, comment: "Smooth" }, 201);
    app.clock.advanceBy(2 * MINUTE);
    const refused = await rate(app, late.sale, late.winner, { score: 5, comment: "Smooth" }, 409);

    expect(refused.body.code).toBe("RATING_WINDOW_CLOSED");
    expect((await getSale(app, late.sale, late.winner)).ratings).toMatchObject({ mine: null, canRate: false });
  });

  it("still lets a Rating given near the end of the 30 days be edited for its 24 hours", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    app.clock.advanceBy(30 * DAY - HOUR);
    await rate(app, sale, winner, { score: 3, comment: "OK" }, 201);

    app.clock.advanceBy(2 * HOUR);
    const edited = await rate(app, sale, winner, { score: 4, comment: "Good, in the end" }, 200);

    expect(edited.body.ratings).toMatchObject({ mine: { score: 4 }, canRate: true });
  });

  it.each([
    ["a score below 1", { score: 0, comment: "Bad" }],
    ["a score above 5", { score: 6, comment: "Great" }],
    ["a fractional score", { score: 4.5, comment: "Great" }],
    ["no comment", { score: 4 }],
    ["a blank comment", { score: 4, comment: "   " }],
    ["a comment over 1000 characters", { score: 4, comment: "a".repeat(1001) }],
    ["an unknown field", { score: 4, comment: "Fine", raterId: "someone-else" }],
  ])("is refused with %s", async (_case, body) => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);

    expect((await rate(app, sale, winner, body, 400)).body.code).toBe("VALIDATION_FAILED");
    expect((await getSale(app, sale, winner)).ratings.mine).toBeNull();
  });
});

describe("the Rating hook", () => {
  it("announces each new Rating once, for the party who received it", async () => {
    const app = createTestApp();
    const { sale, auction, seller, winner } = await givenSale(app);

    await rate(app, sale, winner, { score: 5, comment: "Great seller" }, 201);

    expect(app.ratingEvents).toEqual([
      {
        type: "RATING_GIVEN",
        rating: {
          id: expect.any(String),
          saleId: sale.id,
          auctionId: auction.id,
          raterId: winner.user.id,
          raterRole: "WINNER",
          rateeId: seller.user.id,
          score: 5,
          comment: "Great seller",
        },
      },
    ]);
  });

  it("logs a failing subscriber without undoing the Rating", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    addFailingSubscriber(app, "rating", "Notifications are down");

    await rate(app, sale, winner, { score: 5, comment: "Great seller" }, 201);

    expect((await getSale(app, sale, winner)).ratings.mine).toMatchObject({ score: 5 });
    expect(app.logs.lines).toContainEqual(
      expect.objectContaining({ msg: "A Rating event subscriber failed", event: "RATING_GIVEN" }),
    );
  });
});

const profileOf = async (app: TestApp, user: { id: string }) =>
  (await app.http.get(`/api/v1/users/${user.id}/profile`).expect(200)).body;

describe("Reputation on the public profile", () => {
  it("averages the Ratings received and counts Completed out of resolved Sales, as Seller and as Winner", async () => {
    const app = createTestApp();
    const yaw = await signIn(app, { firstName: "Yaw", lastName: "Boateng" });
    const soldA = await givenSale(app, { seller: yaw, title: "Sold A" });
    const soldB = await givenSale(app, { seller: yaw, title: "Sold B" });
    const bought = await givenSale(app, { winner: yaw, title: "Bought C" });
    await givenSale(app, { seller: yaw, outcome: "FELL_THROUGH" });
    await givenSale(app, { seller: yaw, outcome: "PENDING" });

    await rate(app, soldA.sale, soldA.winner, { score: 5, comment: "Perfect" }, 201);
    app.clock.advanceBy(MINUTE);
    await rate(app, soldB.sale, soldB.winner, { score: 4, comment: "Good" }, 201);
    app.clock.advanceBy(MINUTE);
    await rate(app, bought.sale, bought.seller, { score: 4, comment: "Paid on time" }, 201);
    // Yaw's own Rating of someone else is not part of his Reputation.
    await rate(app, bought.sale, yaw, { score: 1, comment: "Car was dirty" }, 201);

    const profile = await profileOf(app, yaw.user);

    expect(profile.user).toEqual({ id: yaw.user.id, displayName: "Yaw B." });
    expect(profile.reputation).toEqual({
      averageRating: 4.33,
      ratingCount: 3,
      completionRate: 75,
      completedSales: 3,
      resolvedSales: 4,
    });
    expect(
      profile.recentRatings.map((rating: ProfileRating) => [rating.score, rating.raterRole, rating.auction.title]),
    ).toEqual([
      [4, "SELLER", "Bought C"],
      [4, "WINNER", "Sold B"],
      [5, "WINNER", "Sold A"],
    ]);
    expect(profile.recentRatings[0]).toEqual({
      id: expect.any(String),
      score: 4,
      comment: "Paid on time",
      rater: { id: bought.seller.user.id, displayName: "Kwame A." },
      raterRole: "SELLER",
      createdAt: app.clock.now().toISOString(),
      auction: { id: bought.auction.id, title: "Bought C" },
    });
  });

  it("is empty for a user with no resolved Sales or Ratings", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSale(app, { seller: ama, outcome: "PENDING" });

    const profile = await profileOf(app, ama.user);

    expect(profile).toEqual({
      user: { id: ama.user.id, displayName: "Ama M." },
      memberSince: ama.user.createdAt.toISOString(),
      reputation: { averageRating: null, ratingCount: 0, completionRate: null, completedSales: 0, resolvedSales: 0 },
      recentRatings: [],
      activeAuctions: [],
      serverTime: app.clock.now().toISOString(),
    });
  });

  it("rounds the Completion Rate to a whole percentage", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSale(app, { seller: ama });
    await givenSale(app, { seller: ama });
    await givenSale(app, { winner: ama, outcome: "FELL_THROUGH" });

    expect((await profileOf(app, ama.user)).reputation).toMatchObject({ completionRate: 67, completedSales: 2, resolvedSales: 3 });
  });

  it("shows the latest 10 Ratings, newest first", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    for (let index = 1; index <= 11; index += 1) {
      const { sale, winner } = await givenSale(app, { seller: ama, title: `Car ${index}` });
      await rate(app, sale, winner, { score: (index % 5) + 1, comment: `Rating ${index}` }, 201);
      // Apart enough to stay under the per-email log-in limit (each Sale logs Ama in again).
      app.clock.advanceBy(2 * MINUTE);
    }

    const profile = await profileOf(app, ama.user);

    expect(profile.reputation.ratingCount).toBe(11);
    expect(profile.recentRatings.map((rating: { comment: string }) => rating.comment)).toEqual(
      [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((index) => `Rating ${index}`),
    );
  });

  it("lists the user's Active Auctions, but not Closed ones or anyone else's", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSale(app, { seller: ama, title: "Already sold" });
    const { auction: active } = await createAuction(app, { seller: await logInAs(app, ama.user), input: { title: "On sale now" } });
    await createAuction(app, { input: { title: "Someone else's" } });

    const profile = await profileOf(app, ama.user);

    expect(profile.activeAuctions).toEqual([
      expect.objectContaining({ id: active.id, title: "On sale now", status: "ACTIVE", coverPhoto: expect.any(Object) }),
    ]);
  });

  it("is public, and shows nothing private", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);
    await rate(app, sale, winner, { score: 5, comment: "Great" }, 201);
    await app.http.patch("/api/v1/me").set(seller.auth).send({ phone: "024 123 4567" }).expect(200);

    const response = await app.http.get(`/api/v1/users/${seller.user.id}/profile`).expect(200);

    expect(JSON.stringify(response.body)).not.toMatch(/@example\.com|\+233|Asante|Owusu/);
    expect(response.body.user).toEqual({ id: seller.user.id, displayName: "Kwame A." });
  });

  it("is 404 for a user that doesn't exist", async () => {
    const app = createTestApp();

    expect((await app.http.get("/api/v1/users/0195f0c0-0000-7000-8000-000000000000/profile").expect(404)).body.code).toBe(
      "USER_NOT_FOUND",
    );
    expect((await app.http.get("/api/v1/users/not-a-uuid/profile").expect(404)).body.code).toBe("USER_NOT_FOUND");
  });
});

describe("Reputation on the Seller card", () => {
  it("comes with every Auction, for its Seller", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);
    await rate(app, sale, winner, { score: 4, comment: "Good" }, 201);
    const created = await createAuction(app, { seller: await logInAs(app, seller.user) });

    const { body: auction } = await app.http.get(`/api/v1/auctions/${created.auction.id}`).expect(200);

    const reputation = { averageRating: 4, ratingCount: 1, completionRate: 100, completedSales: 1, resolvedSales: 1 };
    expect(auction.seller).toEqual({ id: seller.user.id, displayName: "Kwame A.", reputation });
    expect(created.auction).toMatchObject({ seller: { reputation } });
  });

  it("is empty for a new Seller", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    expect((await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body.seller.reputation).toEqual({
      averageRating: null,
      ratingCount: 0,
      completionRate: null,
      completedSales: 0,
      resolvedSales: 0,
    });
  });
});
