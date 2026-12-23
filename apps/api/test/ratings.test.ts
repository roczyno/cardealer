import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { buyNow } from "./support/bids.ts";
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
  options: { seller?: Party; winner?: Party; outcome?: "COMPLETED" | "FELL_THROUGH" | "PENDING" } = {},
) {
  const seller = options.seller ? await logInAs(app, options.seller.user) : await signIn(app, { firstName: "Kwame", lastName: "Asante" });
  const winner = options.winner ? await logInAs(app, options.winner.user) : await signIn(app, { firstName: "Esi", lastName: "Owusu" });
  const { auction } = await createAuction(app, { seller, input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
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
