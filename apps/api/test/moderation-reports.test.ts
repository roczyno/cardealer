import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const report = (app: TestApp, auction: { id: string }, user: Party, body: object) =>
  app.http.post(`/api/v1/auctions/${auction.id}/reports`).set(user.auth).send(body);

const queue = async (app: TestApp, admin: Party, query = "") =>
  (await app.http.get(`/api/v1/admin/reports${query}`).set(admin.auth).expect(200)).body as {
    items: Array<{
      id: string;
      category: string;
      details: string;
      status: string;
      reporter: { id: string; email: string };
      auction: { id: string; title: string; status: string; openReportCount: number; seller: { id: string } };
      resolvedBy: { id: string } | null;
      resolutionNote: string | null;
    }>;
    total: number;
  };

const auditLog = async (app: TestApp, admin: Party) =>
  (await app.http.get("/api/v1/admin/audit-log").set(admin.auth).expect(200)).body.items as Array<{
    action: string;
    admin: { id: string };
    target: { type: string; id: string; label: string };
    reason: string | null;
    details: Record<string, unknown>;
  }>;

const notificationsOf = async (app: TestApp, user: Party) =>
  (await app.http.get("/api/v1/notifications").set(user.auth).expect(200)).body.items as Array<{
    type: string;
    title: string;
    body: string;
    link: string;
  }>;

async function given(app: TestApp) {
  const { auction, seller } = await createAuction(app, { input: { title: "2015 Honda Civic, too good to be true" } });
  const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah" });
  const admin = await signIn(app, { role: "ADMIN", firstName: "Ada", lastName: "Admin" });
  return { auction, seller, ama, admin };
}

describe("reporting an Auction", () => {
  it("files a Report with a category and details, which lands in the Admins' queue", async () => {
    const app = createTestApp();
    const { auction, seller, ama, admin } = await given(app);

    const response = await report(app, auction, ama, { category: "FRAUD_OR_SCAM", details: "  The price is a quarter of market.  " }).expect(201);
    expect(response.body).toMatchObject({
      auctionId: auction.id,
      category: "FRAUD_OR_SCAM",
      details: "The price is a quarter of market.",
      status: "OPEN",
    });

    const { items } = await queue(app, admin);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: response.body.id,
      category: "FRAUD_OR_SCAM",
      status: "OPEN",
      reporter: { id: ama.user.id, email: ama.user.email },
      auction: { id: auction.id, status: "ACTIVE", openReportCount: 1, seller: { id: seller.user.id } },
      resolvedBy: null,
    });
  });

  it("refuses a second Report by the same user, the Seller's own, bad input and unknown Auctions", async () => {
    const app = createTestApp();
    const { auction, seller, ama } = await given(app);
    const body = { category: "MISLEADING_DESCRIPTION", details: "Mileage looks rolled back." };

    await report(app, auction, ama, body).expect(201);
    expect((await report(app, auction, ama, body).expect(409)).body.code).toBe("ALREADY_REPORTED");
    expect((await report(app, auction, seller, body).expect(403)).body.code).toBe("OWN_AUCTION");
    expect((await report(app, auction, ama, { category: "NOPE", details: "x" }).expect(400)).body.code).toBe("VALIDATION_FAILED");
    expect((await report(app, auction, ama, { category: "OTHER", details: "   " }).expect(400)).body.code).toBe("VALIDATION_FAILED");
    expect((await report(app, { id: "not-a-uuid" }, ama, body).expect(404)).body.code).toBe("AUCTION_NOT_FOUND");
    await app.http.post(`/api/v1/auctions/${auction.id}/reports`).send(body).expect(401);
  });

  it("an Admin dismisses a Report: the Auction stays up and the action is audited", async () => {
    const app = createTestApp();
    const { auction, ama, admin } = await given(app);
    const { body: filed } = await report(app, auction, ama, { category: "DUPLICATE_LISTING", details: "Listed twice." }).expect(201);

    const { body: dismissed } = await app.http
      .post(`/api/v1/admin/reports/${filed.id}/dismiss`)
      .set(admin.auth)
      .send({ note: "Different VINs." })
      .expect(200);
    expect(dismissed).toMatchObject({ status: "DISMISSED", resolvedBy: { id: admin.user.id }, resolutionNote: "Different VINs." });

    expect((await queue(app, admin)).items).toEqual([]);
    expect((await queue(app, admin, "?status=DISMISSED")).items.map((item) => item.id)).toEqual([filed.id]);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body.status).toBe("ACTIVE");

    const again = await app.http.post(`/api/v1/admin/reports/${filed.id}/dismiss`).set(admin.auth).send({}).expect(409);
    expect(again.body.code).toBe("REPORT_RESOLVED");

    expect(await auditLog(app, admin)).toEqual([
      expect.objectContaining({
        action: "REPORT_DISMISSED",
        admin: expect.objectContaining({ id: admin.user.id }),
        target: { type: "REPORT", id: filed.id, label: "2015 Honda Civic, too good to be true" },
        reason: "Different VINs.",
      }),
    ]);
  });

  it("an Admin removes the reported Auction: Removed, hidden, its Reports resolved, Seller and Bidders told why", async () => {
    const app = createTestApp();
    const { auction, seller, ama, admin } = await given(app);
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await report(app, auction, ama, { category: "FRAUD_OR_SCAM", details: "Stock photos." }).expect(201);
    await report(app, auction, kofi, { category: "MISLEADING_DESCRIPTION", details: "Not the car shown." }).expect(201);

    const reason = "The photos are of a different car.";
    const { body: removed } = await app.http
      .post(`/api/v1/admin/auctions/${auction.id}/remove`)
      .set(admin.auth)
      .send({ reason })
      .expect(200);
    expect(removed).toMatchObject({ id: auction.id, status: "REMOVED", removalReason: reason, openReportCount: 0 });

    // The Auction: Removed, no Winner, no Sale (even after its end time and every job).
    const { body: view } = await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200);
    expect(view).toMatchObject({ status: "REMOVED", outcome: null, buyNowAvailable: false, timeLeft: 0, removal: { reason } });
    app.clock.advanceBy(25 * 60 * 60 * 1000);
    await app.jobs.runDue();
    await app.jobs.runScheduled();
    expect(await app.deps.db.auction.findUniqueOrThrow({ where: { id: auction.id } })).toMatchObject({ status: "REMOVED", winnerId: null });
    expect(await app.deps.db.sale.count()).toBe(0);
    expect(app.auctionEvents.published.map((event) => event.type)).not.toContain("AUCTION_CLOSED");
    expect(app.auctionEvents.published).toContainEqual(expect.objectContaining({ type: "AUCTION_REMOVED", auctionId: auction.id, reason }));

    // Hidden from public lists.
    const listed = (await app.http.get("/api/v1/auctions").expect(200)).body;
    expect(listed.items).toEqual([]);
    expect((await app.http.get("/api/v1/auctions?status=CLOSED").expect(200)).body.items).toEqual([]);
    await app.http.get("/api/v1/auctions?status=REMOVED").expect(400);
    expect((await app.http.get(`/api/v1/users/${seller.user.id}/profile`).expect(200)).body.activeAuctions).toEqual([]);

    // Both Reports resolved.
    const freshAdmin = await logInAs(app, admin.user);
    expect((await queue(app, freshAdmin)).items).toEqual([]);
    const resolved = await queue(app, freshAdmin, "?status=AUCTION_REMOVED");
    expect(resolved.items).toHaveLength(2);
    expect(resolved.items.every((item) => item.resolutionNote === reason)).toBe(true);

    // The Seller and the Bidder are told why (fresh sessions: the clock moved on).
    for (const party of [seller, kofi]) {
      const notifications = await notificationsOf(app, await logInAs(app, party.user));
      expect(notifications).toContainEqual(
        expect.objectContaining({ type: "AUCTION_REMOVED", body: expect.stringContaining(reason), link: `/auctions/${auction.id}` }),
      );
    }
    // The reporter who never bid is not notified.
    expect(await notificationsOf(app, await logInAs(app, ama.user))).toEqual([]);

    expect(await auditLog(app, freshAdmin)).toEqual([
      expect.objectContaining({
        action: "AUCTION_REMOVED",
        target: { type: "AUCTION", id: auction.id, label: "2015 Honda Civic, too good to be true" },
        reason,
      }),
    ]);
  });

  it("a Removed Auction can't be bid on, bought, reported, asked about or closed again", async () => {
    const app = createTestApp();
    const { auction, seller, ama, admin } = await given(app);
    await app.http.post(`/api/v1/admin/auctions/${auction.id}/remove`).set(admin.auth).send({ reason: "Scam." }).expect(200);

    expect((await placeBid(app, auction, ama, 5_000_000).expect(409)).body.code).toBe("AUCTION_REMOVED");
    expect((await app.http.post(`/api/v1/auctions/${auction.id}/buy-now`).set(ama.auth).expect(409)).body.code).toBe(
      "AUCTION_REMOVED",
    );
    expect((await report(app, auction, ama, { category: "OTHER", details: "x" }).expect(409)).body.code).toBe("AUCTION_REMOVED");
    expect((await app.http.post(`/api/v1/auctions/${auction.id}/conversation`).set(ama.auth).expect(409)).body.code).toBe(
      "AUCTION_REMOVED",
    );
    expect((await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(409)).body.code).toBe(
      "AUCTION_REMOVED",
    );
    expect((await app.http.delete(`/api/v1/auctions/${auction.id}`).set(seller.auth).expect(409)).body.code).toBe("AUCTION_REMOVED");
    const again = await app.http.post(`/api/v1/admin/auctions/${auction.id}/remove`).set(admin.auth).send({ reason: "Again." });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("AUCTION_REMOVED");
  });

  it("a Removed Auction can't be watched, and its watchers get no Watchlist notifications", async () => {
    const app = createTestApp();
    const { auction, ama, admin } = await given(app);
    await app.http.put(`/api/v1/auctions/${auction.id}/watch`).set(ama.auth).expect(200);
    await app.http.post(`/api/v1/admin/auctions/${auction.id}/remove`).set(admin.auth).send({ reason: "Scam." }).expect(200);
    expect((await app.http.put(`/api/v1/auctions/${auction.id}/watch`).set(ama.auth).expect(409)).body.code).toBe("AUCTION_REMOVED");

    // Past the 1-hour mark and the end time: neither "ends in 1 hour" nor "closed".
    app.clock.set(new Date(new Date(auction.endsAt).getTime() - 30 * 60 * 1000));
    await app.jobs.runScheduled();
    app.clock.set(new Date(auction.endsAt));
    await app.jobs.runScheduled();
    await app.jobs.runDue();
    const types = (await notificationsOf(app, await logInAs(app, ama.user))).map((item) => item.type);
    expect(types).not.toContain("WATCHED_AUCTION_ENDING");
    expect(types).not.toContain("WATCHED_AUCTION_CLOSED");
  });

  it("a Closed Auction can't be removed", async () => {
    const app = createTestApp();
    const { auction, seller, admin } = await given(app);
    await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);
    const response = await app.http.post(`/api/v1/admin/auctions/${auction.id}/remove`).set(admin.auth).send({ reason: "Late." });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("AUCTION_CLOSED");
  });
});
