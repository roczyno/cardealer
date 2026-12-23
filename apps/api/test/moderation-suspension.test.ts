import { describe, expect, it } from "vitest";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { bidHistory, buyNow, placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { connect, join, listen, record } from "./support/realtime.ts";
import { logInAs, refreshCookie, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const suspend = (app: TestApp, admin: Party, user: Party, reason = "Shill bidding on several Auctions.") =>
  app.http.post(`/api/v1/admin/users/${user.user.id}/suspend`).set(admin.auth).send({ reason });

const auctionView = async (app: TestApp, auction: { id: string }) =>
  (await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body as {
    status: string;
    currentBid: number | null;
    bidCount: number;
    minimumBid: number;
    endsAt: string;
    outcome: string | null;
    removal: { reason: string } | null;
  };

const notificationsOf = async (app: TestApp, user: Party) =>
  (await app.http.get("/api/v1/notifications").set(user.auth).expect(200)).body.items as Array<{
    type: string;
    title: string;
    body: string;
    link: string;
  }>;

describe("suspending a user", () => {
  it("revokes their sessions, disconnects their sockets and blocks log in until unsuspended", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const admin = await signIn(app, { role: "ADMIN" });
    const mallory = await signIn(app, { firstName: "Mallory", lastName: "Doe" });
    const socket = await connect(origin, { token: mallory.accessToken });
    const disconnected = new Promise<string>((resolve) => socket.once("disconnect", (reason) => resolve(reason)));

    const { body: detail } = await suspend(app, admin, mallory).expect(200);
    expect(detail).toMatchObject({ id: mallory.user.id, suspensionReason: "Shill bidding on several Auctions." });
    expect(detail.suspendedAt).toEqual(app.clock.now().toISOString());

    expect(await disconnected).toBe("io server disconnect");
    await app.http.get("/api/v1/me").set(mallory.auth).expect(401);
    await app.http.post("/api/v1/auth/refresh").set("Cookie", refreshCookie(mallory.refreshToken)).expect(401);
    const login = await app.http.post("/api/v1/auth/login").send({ email: mallory.user.email, password: mallory.user.password });
    expect(login.status).toBe(403);
    expect(login.body.code).toBe("ACCOUNT_SUSPENDED");
    // A wrong password still says only "incorrect": suspension is not revealed without the password.
    const wrong = await app.http.post("/api/v1/auth/login").send({ email: mallory.user.email, password: "not the password" });
    expect(wrong.body.code).toBe("INVALID_CREDENTIALS");
    await app.http.get(`/api/v1/users/${mallory.user.id}/profile`).expect(404);

    const { body: restored } = await app.http.post(`/api/v1/admin/users/${mallory.user.id}/unsuspend`).set(admin.auth).expect(200);
    expect(restored).toMatchObject({ suspendedAt: null, suspensionReason: null });
    const back = await logInAs(app, mallory.user);
    await app.http.get("/api/v1/me").set(back.auth).expect(200);
    await app.http.get(`/api/v1/users/${mallory.user.id}/profile`).expect(200);
  });

  it("removes their Scheduled and Active Auctions and tells the Bidders why; Closed ones are left alone", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const mallory = await signIn(app, { firstName: "Mallory", lastName: "Doe" });
    await givenSubscription(app, mallory.user, "PREMIUM");
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    const { auction: active } = await createAuction(app, { seller: mallory });
    const { auction: scheduled } = await createAuction(app, { seller: mallory, status: "SCHEDULED" });
    const { auction: closed } = await createAuction(app, { seller: mallory });
    await placeBid(app, active, kofi, 5_000_000).expect(201);
    await buyNow(app, closed, kofi).expect(200);

    await suspend(app, admin, mallory).expect(200);

    for (const auction of [active, scheduled]) {
      expect(await auctionView(app, auction)).toMatchObject({
        status: "REMOVED",
        outcome: null,
        removal: { reason: "The Seller's account was suspended." },
      });
    }
    expect((await auctionView(app, closed)).status).toBe("CLOSED");

    expect(await notificationsOf(app, kofi)).toContainEqual(
      expect.objectContaining({ type: "AUCTION_REMOVED", body: expect.stringContaining("The Seller's account was suspended.") }),
    );
    // Removed for good: the start and close jobs, when they come, change nothing.
    app.clock.advanceBy(25 * HOUR);
    await app.jobs.runDue();
    await app.jobs.runScheduled();
    expect((await auctionView(app, scheduled)).status).toBe("REMOVED");
    expect(await app.deps.db.sale.count({ where: { auctionId: active.id } })).toBe(0);

    // Unsuspending restores access only.
    const freshAdmin = await logInAs(app, admin.user);
    await app.http.post(`/api/v1/admin/users/${mallory.user.id}/unsuspend`).set(freshAdmin.auth).expect(200);
    expect((await auctionView(app, active)).status).toBe("REMOVED");
  });

  it("voids their Bids on Active Auctions: the Current Bid falls back to the highest valid Bid", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const mallory = await signIn(app, { firstName: "Mallory", lastName: "Doe" });
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    const esi = await signIn(app, { firstName: "Esi", lastName: "Owusu" });
    const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const { auction: onlyMallory } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, mallory, 5_100_000).expect(201);
    await placeBid(app, auction, esi, 5_200_000).expect(201);
    await placeBid(app, auction, mallory, 5_300_000).expect(201);
    await placeBid(app, onlyMallory, mallory, 5_000_000).expect(201);
    const origin = await listen(app);
    const watcher = await connect(origin);
    await join(watcher, `auction:${auction.id}`);
    const events = record(watcher);

    const { body: detail } = await suspend(app, admin, mallory).expect(200);
    expect(detail).toMatchObject({ bidCount: 3, voidedBidCount: 3 });

    expect(await auctionView(app, auction)).toMatchObject({
      status: "ACTIVE",
      currentBid: 5_200_000,
      bidCount: 2,
      minimumBid: 5_210_000,
    });
    expect((await bidHistory(app, auction)).map((bid) => [bid.bidder.displayName, bid.amount])).toEqual([
      ["Esi O.", 5_200_000],
      ["Kofi B.", 5_000_000],
    ]);
    expect(await auctionView(app, onlyMallory)).toMatchObject({ status: "ACTIVE", currentBid: null, bidCount: 0, minimumBid: 5_000_000 });

    expect(await events.next()).toMatchObject({
      event: "BIDS_VOIDED",
      message: { auctionId: auction.id, currentBid: 5_200_000, bidCount: 2, minimumBid: 5_210_000, buyNowAvailable: true },
    });

    // Esi now holds the Current Bid: she can't bid again, Kofi can, at the voided amount too.
    expect((await placeBid(app, auction, esi, 5_400_000).expect(409)).body.code).toBe("ALREADY_HIGHEST_BIDDER");
    await placeBid(app, auction, kofi, 5_300_000).expect(201);

    // Everyone affected is told.
    const [toEsi] = (await notificationsOf(app, esi)).filter((item) => item.type === "BIDS_VOIDED");
    expect(toEsi?.body).toContain("You now hold the Current Bid of");
    expect((await notificationsOf(app, kofi)).map((item) => item.type)).toContain("BIDS_VOIDED");
    expect((await notificationsOf(app, seller)).map((item) => item.type)).toContain("BIDS_VOIDED");

    // Kofi's My Bids sees the recomputed state; the audit log records the consequences.
    const myBids = (await app.http.get("/api/v1/me/bids").set(kofi.auth).expect(200)).body.items;
    expect(myBids[0]).toMatchObject({ standing: "WINNING", myHighestBid: 5_300_000 });
    const [entry] = (await app.http.get("/api/v1/admin/audit-log").set(admin.auth).expect(200)).body.items;
    expect(entry).toMatchObject({
      action: "USER_SUSPENDED",
      target: { type: "USER", id: mallory.user.id, label: mallory.user.email },
      reason: "Shill bidding on several Auctions.",
      details: { removedAuctionIds: [], voidedBidCount: 3 },
    });
    expect([...(entry.details.recomputedAuctionIds as string[])].sort()).toEqual([auction.id, onlyMallory.id].sort());

    // Unsuspending leaves the voided Bids voided.
    await app.http.post(`/api/v1/admin/users/${mallory.user.id}/unsuspend`).set(admin.auth).expect(200);
    expect((await bidHistory(app, auction)).map((bid) => bid.amount)).toEqual([5_300_000, 5_200_000, 5_000_000]);
  });

  it("keeps the end time an Extension gave, and the Auction closes then with the highest valid Bidder as Winner", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const mallory = await signIn(app, { firstName: "Mallory", lastName: "Doe" });
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    const endsAt = new Date(app.clock.now().getTime() + HOUR + MINUTE);
    const { auction } = await createAuction(app, { input: { startingBid: 5_000_000, endsAt: endsAt.toISOString() } });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    // Mallory bids in the final minute: an Extension of 2 minutes.
    app.clock.set(new Date(endsAt.getTime() - MINUTE));
    const late = await logInAs(app, mallory.user);
    const { body: placed } = await placeBid(app, auction, late, 5_100_000).expect(201);
    expect(placed.extended).toBe(true);
    const extendedEnd = new Date(endsAt.getTime() + 2 * MINUTE).toISOString();

    const freshAdmin = await logInAs(app, admin.user);
    await suspend(app, freshAdmin, late).expect(200);

    expect(await auctionView(app, auction)).toMatchObject({ status: "ACTIVE", currentBid: 5_000_000, endsAt: extendedEnd });

    // Still open after the original end time, until the extended one.
    app.clock.set(new Date(endsAt.getTime() + 30 * 1000));
    await app.jobs.runDue();
    expect((await auctionView(app, auction)).status).toBe("ACTIVE");
    reachEndTime(app, { endsAt: extendedEnd });
    await app.jobs.runDue();
    expect(await auctionView(app, auction)).toMatchObject({ status: "CLOSED", outcome: "WINNER", currentBid: 5_000_000 });
    expect(await app.deps.db.sale.findUniqueOrThrow({ where: { auctionId: auction.id } })).toMatchObject({
      winnerId: kofi.user.id,
      amount: 5_000_000,
    });
  });

  it("refuses to suspend an Admin or someone already suspended, and to unsuspend someone who isn't", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const other = await signIn(app, { role: "ADMIN" });
    const ama = await signIn(app);

    expect((await suspend(app, admin, other).expect(409)).body.code).toBe("CANNOT_SUSPEND_ADMIN");
    expect((await suspend(app, admin, admin).expect(409)).body.code).toBe("CANNOT_SUSPEND_ADMIN");
    const notSuspended = await app.http.post(`/api/v1/admin/users/${ama.user.id}/unsuspend`).set(admin.auth).expect(409);
    expect(notSuspended.body.code).toBe("USER_NOT_SUSPENDED");
    await suspend(app, admin, ama).expect(200);
    expect((await suspend(app, admin, ama).expect(409)).body.code).toBe("USER_SUSPENDED");
    await suspend(app, admin, ama, "").expect(400);
    await app.http.post("/api/v1/admin/users/not-a-uuid/suspend").set(admin.auth).send({ reason: "x" }).expect(404);
  });
});
