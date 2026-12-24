import { describe, expect, it } from "vitest";
import { fakeGoogleIdToken } from "../src/adapters/google/fake-google-verifier.ts";
import { createAuction } from "./support/auctions.ts";
import { bidHistory, buyNow, placeBid } from "./support/bids.ts";
import { deliverWebhook, startCheckout } from "./support/billing.ts";
import { givenSubscription } from "./support/plans.ts";
import { connect, listen } from "./support/realtime.ts";
import { logInAs, refreshCookie, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Session = Awaited<ReturnType<typeof signIn>>;

const deleteAccount = (app: TestApp, session: Session, body: object = { currentPassword: session.user.password }) =>
  app.http.delete("/api/v1/me").set(session.auth).send(body);

/**
 * Kwame sells to Esi with Buy Now after Kofi bid; both confirm the Sale and rate each other. Every
 * session comes back fresh.
 */
async function givenCompletedSale(app: TestApp, options: { kwameRates?: boolean } = {}) {
  const kwame = await signIn(app, { firstName: "Kwame", lastName: "Asante" });
  const esi = await signIn(app, { firstName: "Esi", lastName: "Owusu" });
  const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
  const { auction } = await createAuction(app, { seller: kwame, input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
  await placeBid(app, auction, kofi, 5_000_000).expect(201);
  await buyNow(app, auction, esi).expect(200);
  await app.jobs.runDue();
  const [sale] = (await app.http.get("/api/v1/sales").set(esi.auth).expect(200)).body.items as Array<{ id: string }>;
  if (!sale) throw new Error("No Sale was created");
  await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(kwame.auth).expect(200);
  await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(esi.auth).expect(200);
  await app.http.put(`/api/v1/sales/${sale.id}/rating`).set(esi.auth).send({ score: 5, comment: "Honest seller" }).expect(201);
  if (options.kwameRates !== false) {
    await app.http.put(`/api/v1/sales/${sale.id}/rating`).set(kwame.auth).send({ score: 4, comment: "Paid on time" }).expect(201);
  }
  return { auction, sale, kwame, esi, kofi };
}

describe("deleting your account", () => {
  it("ends every session, clears the refresh cookie and refuses the old credentials", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });
    const otherDevice = await logInAs(app, ama.user);

    const response = await deleteAccount(app, ama);

    expect(response.status).toBe(204);
    expect(String(response.get("Set-Cookie"))).toMatch(/cardealer_refresh=;/);
    expect((await app.http.get("/api/v1/me").set(ama.auth)).status).toBe(401);
    expect((await app.http.get("/api/v1/me").set(otherDevice.auth)).status).toBe(401);
    expect((await app.http.post("/api/v1/auth/refresh").set("Cookie", refreshCookie(ama.refreshToken))).status).toBe(401);
    const login = await app.http.post("/api/v1/auth/login").send({ email: "ama@example.com", password: ama.user.password });
    expect(login.status).toBe(401);
    expect(login.body.code).toBe("INVALID_CREDENTIALS");
  });
});

describe("confirming the deletion", () => {
  it("needs the password of an account that has one", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    for (const body of [{}, { currentPassword: "not my password" }]) {
      const response = await deleteAccount(app, ama, body);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe("CURRENT_PASSWORD_INCORRECT");
    }
    expect((await deleteAccount(app, ama, { currentPassword: ama.user.password, email: "x" })).body.code).toBe("VALIDATION_FAILED");
    expect((await app.http.get("/api/v1/me").set(ama.auth)).body.firstName).toBe("Ama");
  });

  it("needs no password for a Google-only account, and the Google account can later start afresh", async () => {
    const app = createTestApp();
    const credential = fakeGoogleIdToken({ sub: "google-efua", email: "efua@gmail.com", email_verified: true, given_name: "Efua", family_name: "Ansah" });
    const first = await app.http.post("/api/v1/auth/google").send({ credential }).expect(200);
    const efua = { Authorization: `Bearer ${first.body.accessToken}` };

    await app.http.delete("/api/v1/me").set(efua).send({}).expect(204);

    const again = await app.http.post("/api/v1/auth/google").send({ credential }).expect(200);
    expect(again.body.user.id).not.toBe(first.body.user.id);
    expect(again.body.user).toMatchObject({ email: "efua@gmail.com", firstName: "Efua" });
  });

  it("disconnects the account's live connections", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);
    const socket = await connect(origin, { token: ama.accessToken });
    const closed = new Promise<string>((resolve) => socket.once("disconnect", (reason) => resolve(reason)));

    await deleteAccount(app, ama).expect(204);

    expect(await closed).toBe("io server disconnect");
  });

  it("refuses visitors", async () => {
    const app = createTestApp();
    expect((await app.http.delete("/api/v1/me").send({})).status).toBe(401);
  });
});

describe("open commitments", () => {
  const blockersOf = (response: { body: { code: string; details?: { blockers: unknown[] } } }) => {
    expect(response.body.code).toBe("ACCOUNT_HAS_OPEN_COMMITMENTS");
    return response.body.details?.blockers;
  };

  it("refuses while you sell a Scheduled or Active Auction, and allows it once they are closed", async () => {
    const app = createTestApp();
    const kwame = await signIn(app);
    await givenSubscription(app, kwame.user, "STANDARD");
    const { auction: active } = await createAuction(app, { seller: kwame, input: { title: "Active one" } });
    const { auction: scheduled } = await createAuction(app, { seller: kwame, status: "SCHEDULED", input: { title: "Scheduled one" } });

    const refused = await deleteAccount(app, kwame).expect(409);

    expect(blockersOf(refused)).toEqual([
      { kind: "SELLING", auctionId: active.id, title: "Active one", saleId: null },
      { kind: "SELLING", auctionId: scheduled.id, title: "Scheduled one", saleId: null },
    ]);
    expect((await app.http.get("/api/v1/me").set(kwame.auth)).status).toBe(200);

    await app.http.post(`/api/v1/auctions/${active.id}/close`).set(kwame.auth).expect(200);
    await app.http.delete(`/api/v1/auctions/${scheduled.id}`).set(kwame.auth).expect(204);
    await deleteAccount(app, kwame).expect(204);
  });

  it("doesn't count an Auction CarDealer removed, nor the Current Bid on it", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN", email: "admin@example.com" });
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await app.http.post(`/api/v1/admin/auctions/${auction.id}/remove`).set(admin.auth).send({ reason: "Stolen vehicle" }).expect(200);

    await deleteAccount(app, seller).expect(204);
    await deleteAccount(app, kofi).expect(204);
  });

  it("refuses while you hold the Current Bid on an Active Auction, but not once you are outbid", async () => {
    const app = createTestApp();
    const kofi = await signIn(app);
    const yaw = await signIn(app);
    const { auction } = await createAuction(app, { input: { title: "Contested" } });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    expect(blockersOf(await deleteAccount(app, kofi).expect(409))).toEqual([
      { kind: "LEADING_BID", auctionId: auction.id, title: "Contested", saleId: null },
    ]);

    await placeBid(app, auction, yaw, 5_010_000).expect(201);
    await deleteAccount(app, kofi).expect(204);
    expect((await bidHistory(app, auction)).map((bid) => [bid.bidder.displayName, bid.amount])).toEqual([
      ["Ama M.", 5_010_000],
      ["Deleted user", 5_000_000],
    ]);
  });

  it("refuses either party of a Pending Sale until it is resolved", async () => {
    const app = createTestApp();
    const kwame = await signIn(app);
    const esi = await signIn(app);
    const { auction } = await createAuction(app, { seller: kwame, input: { title: "Sold car" } });
    await buyNow(app, auction, esi).expect(200);
    await app.jobs.runDue();
    const [sale] = (await app.http.get("/api/v1/sales").set(esi.auth).expect(200)).body.items as Array<{ id: string }>;

    for (const party of [kwame, esi]) {
      expect(blockersOf(await deleteAccount(app, party).expect(409))).toEqual([
        { kind: "PENDING_SALE", auctionId: auction.id, title: "Sold car", saleId: sale?.id },
      ]);
    }

    await app.http.post(`/api/v1/sales/${sale?.id}/fell-through`).set(esi.auth).send({ reason: "Changed my mind" }).expect(200);
    await deleteAccount(app, esi).expect(204);
    await deleteAccount(app, kwame).expect(204);
  });
});

describe("what others see after an account is deleted", () => {
  it("keeps the Bids, the Sale and both Ratings, showing the deleted party as \"Deleted user\"", async () => {
    const app = createTestApp();
    const { auction, sale, kwame, esi } = await givenCompletedSale(app);
    await app.http.patch("/api/v1/me").set(esi.auth).send({ phone: "024 123 4567" }).expect(200);
    const saleBefore = (await app.http.get(`/api/v1/sales/${sale.id}`).set(kwame.auth).expect(200)).body;

    await deleteAccount(app, esi).expect(204);

    const deletedUser = { id: esi.user.id, displayName: "Deleted user" };
    const history = await bidHistory(app, auction);
    expect(history.map((bid) => [bid.bidder.displayName, bid.amount, bid.buyNow])).toEqual([
      ["Deleted user", 9_000_000, true],
      ["Kofi B.", 5_000_000, false],
    ]);
    const saleAfter = (await app.http.get(`/api/v1/sales/${sale.id}`).set(kwame.auth).expect(200)).body;
    expect(saleAfter).toEqual({
      ...saleBefore,
      winner: { ...saleBefore.winner, ...deletedUser, name: "Deleted user", phone: null },
      ratings: {
        ...saleBefore.ratings,
        theirs: { ...saleBefore.ratings.theirs, rater: deletedUser },
      },
    });
    expect(saleAfter).toMatchObject({ status: "COMPLETED", amount: 9_000_000, ratings: { mine: { score: 4 }, theirs: { score: 5 } } });
  });

  it("leaves the other party's Reputation unchanged and keeps the deleted user's profile anonymous", async () => {
    const app = createTestApp();
    const { kwame, esi } = await givenCompletedSale(app);
    const kwameBefore = (await app.http.get(`/api/v1/users/${kwame.user.id}/profile`).expect(200)).body;

    await deleteAccount(app, esi).expect(204);

    const kwameAfter = (await app.http.get(`/api/v1/users/${kwame.user.id}/profile`).expect(200)).body;
    expect(kwameAfter.reputation).toEqual(kwameBefore.reputation);
    expect(kwameAfter.recentRatings[0]).toEqual({
      ...kwameBefore.recentRatings[0],
      rater: { id: esi.user.id, displayName: "Deleted user" },
    });
    const esiProfile = (await app.http.get(`/api/v1/users/${esi.user.id}/profile`).expect(200)).body;
    expect(esiProfile.user).toEqual({ id: esi.user.id, displayName: "Deleted user" });
    expect(esiProfile.reputation).toMatchObject({ averageRating: 4, ratingCount: 1, completedSales: 1 });
    expect(JSON.stringify(esiProfile)).not.toMatch(/Esi|Owusu/);
  });
});

describe("Conversations with a deleted user", () => {
  it("stay readable for the other participant, but take no new messages", async () => {
    const app = createTestApp();
    const { auction, seller: ama } = await createAuction(app);
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    const conversation = (await app.http.post(`/api/v1/auctions/${auction.id}/conversation`).set(kofi.auth).expect(201)).body;
    await app.http.post(`/api/v1/conversations/${conversation.id}/messages`).set(kofi.auth).send({ body: "Is it still available?" }).expect(201);
    await app.http.post(`/api/v1/conversations/${conversation.id}/messages`).set(ama.auth).send({ body: "Yes it is" }).expect(201);

    await deleteAccount(app, kofi).expect(204);

    const messages = (await app.http.get(`/api/v1/conversations/${conversation.id}/messages`).set(ama.auth).expect(200)).body;
    expect(messages.items.map((message: { sender: { displayName: string }; body: string }) => [message.sender.displayName, message.body])).toEqual([
      ["Deleted user", "Is it still available?"],
      ["Ama M.", "Yes it is"],
    ]);
    const view = (await app.http.get(`/api/v1/conversations/${conversation.id}`).set(ama.auth).expect(200)).body;
    expect(view.otherParty).toEqual({ id: kofi.user.id, displayName: "Deleted user" });

    const reply = await app.http.post(`/api/v1/conversations/${conversation.id}/messages`).set(ama.auth).send({ body: "Hello?" });
    expect(reply.status).toBe(409);
    expect(reply.body.code).toBe("PARTICIPANT_DELETED");
  });

  it("can't be started with a deleted Seller", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);
    await deleteAccount(app, seller).expect(204);
    const kofi = await signIn(app);

    const response = await app.http.post(`/api/v1/auctions/${auction.id}/conversation`).set(kofi.auth);

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("PARTICIPANT_DELETED");
  });
});

describe("after the deletion", () => {
  it("sends the deleted user no notifications or email, e.g. when rated afterwards", async () => {
    const app = createTestApp();
    const { sale, kwame, esi } = await givenCompletedSale(app, { kwameRates: false });
    await deleteAccount(app, esi).expect(204);

    const kwameAgain = await logInAs(app, kwame.user);
    await app.http.put(`/api/v1/sales/${sale.id}/rating`).set(kwameAgain.auth).send({ score: 4, comment: "Paid on time" }).expect(201);
    await app.jobs.runDue();

    // Emails queued before the deletion (e.g. "You won") are dropped with the deleted user's notifications.
    expect(app.outbox.sent.filter((email) => email.to.endsWith("@deleted.invalid"))).toEqual([]);
    expect(app.outbox.sent.some((email) => email.to === kwame.user.email)).toBe(true);
  });

  it("cancels a checkout left open, so paying it later buys no Plan", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");

    await deleteAccount(app, ama).expect(204);
    await deliverWebhook(app, app.paystack.pay(reference)).expect(200);

    // Nobody can sign in as the deleted user any more, so this checks the records directly.
    const payment = await app.deps.db.payment.findUniqueOrThrow({ where: { reference } });
    expect(payment).toMatchObject({ status: "FAILED", failureReason: "The account was deleted before the payment completed." });
    expect(await app.deps.db.subscription.findUnique({ where: { userId: ama.user.id } })).toBeNull();
  });
});
