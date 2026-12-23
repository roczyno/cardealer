import { describe, expect, it } from "vitest";
import { fakeGoogleIdToken } from "../src/adapters/google/fake-google-verifier.ts";
import { DEMO_USERS } from "../src/cli/demo-marketplace.ts";
import { verifyPassword } from "../src/modules/auth/password.ts";
import { runCli } from "./support/cli.ts";
import { createAuction } from "./support/auctions.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

const SAMPLE_PASSWORD = "sample-password";

/** Every user but the demo marketplace's (see "demo marketplace seed" below). */
const allUsers = () =>
  createTestApp().deps.db.user.findMany({
    where: { email: { notIn: DEMO_USERS.map((user) => user.email) } },
    orderBy: { email: "asc" },
    select: { email: true, role: true, emailVerifiedAt: true, passwordHash: true },
  });

describe("sample-user seed", () => {
  it("creates verified, unverified, Google-only and Admin sample users", async () => {
    const run = await runCli("seed");

    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    const users = await allUsers();
    expect(users.map(({ email, role, emailVerifiedAt, passwordHash }) => ({
      email,
      role,
      verified: emailVerifiedAt !== null,
      hasPassword: passwordHash !== null,
    }))).toEqual([
      { email: "admin@example.com", role: "ADMIN", verified: true, hasPassword: true },
      { email: "google-only@example.com", role: "USER", verified: true, hasPassword: false },
      { email: "unverified@example.com", role: "USER", verified: false, hasPassword: true },
      { email: "verified@example.com", role: "USER", verified: true, hasPassword: true },
    ]);
    for (const { passwordHash } of users.filter((user) => user.passwordHash)) {
      expect(await verifyPassword(SAMPLE_PASSWORD, passwordHash ?? "")).toBe(true);
    }
    expect(run.stdout).toContain(SAMPLE_PASSWORD);
    expect(run.stdout).toContain("verified@example.com");
  });

  it("links the Google-only sample user to a Google account, so it can sign in with Google", async () => {
    const { http } = createTestApp();
    expect((await runCli("seed")).code).toBe(0);

    // email_verified false: only an already linked identity can sign in; an unlinked one would be refused.
    const google = await http
      .post("/api/v1/auth/google")
      .send({ credential: fakeGoogleIdToken({ sub: "sample-google-only", email: "google-only@example.com", email_verified: false }) })
      .expect(200);

    expect(google.body.user).toMatchObject({ email: "google-only@example.com", firstName: "Efua", verified: true });
    const profile = await http.get("/api/v1/me").set({ Authorization: `Bearer ${google.body.accessToken}` }).expect(200);
    expect(profile.body.signInMethods).toEqual(["GOOGLE"]);
    expect(await allUsers()).toHaveLength(4);

    // Re-running restores the link rather than adding another.
    expect((await runCli("seed")).code).toBe(0);
    const again = await http
      .post("/api/v1/auth/google")
      .send({ credential: fakeGoogleIdToken({ sub: "sample-google-only", email: "google-only@example.com", email_verified: false }) })
      .expect(200);
    expect(again.body.user.id).toBe(google.body.user.id);
  });

  it("can be re-run: restores the sample users and leaves everyone else alone", async () => {
    const { http, deps } = createTestApp();
    await runCli("seed");
    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Real", lastName: "Person", email: "real@example.com", password: "real-password-1" })
      .expect(202);
    await deps.db.user.update({ where: { email: "admin@example.com" }, data: { role: "USER" } });

    const again = await runCli("seed");

    expect(again.code).toBe(0);
    const users = await allUsers();
    expect(users.map(({ email }) => email)).toEqual([
      "admin@example.com",
      "google-only@example.com",
      "real@example.com",
      "unverified@example.com",
      "verified@example.com",
    ]);
    expect(users.find(({ email }) => email === "admin@example.com")?.role).toBe("ADMIN");
    expect(users.find(({ email }) => email === "real@example.com")).toMatchObject({ role: "USER", emailVerifiedAt: null });
  });

  it("refuses to run against production unless forced", async () => {
    const refused = await runCli("seed", [], { env: { NODE_ENV: "production" } });

    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("production");
    expect(refused.stderr).toContain("--force");
    expect(await createTestApp().deps.db.user.count()).toBe(0);

    const forced = await runCli("seed", ["--force"], { env: { NODE_ENV: "production" } });

    expect(forced.code).toBe(0);
    expect(await allUsers()).toHaveLength(4);
  });
});

describe("demo marketplace seed", () => {
  const DEMO_PASSWORD = SAMPLE_PASSWORD;
  const HOUR = 60 * 60 * 1000;

  /** A test app whose clock reads the real time, like the seed's (it lays out Auctions around now). */
  async function seeded() {
    const run = await runCli("seed");
    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    const app = createTestApp();
    app.clock.set(new Date());
    return { app, run };
  }

  const logIn = async (app: ReturnType<typeof createTestApp>, email: string) => {
    const response = await app.http.post("/api/v1/auth/login").send({ email, password: DEMO_PASSWORD }).expect(200);
    return { Authorization: `Bearer ${response.body.accessToken}` };
  };

  const browse = async (app: ReturnType<typeof createTestApp>, query: Record<string, string>) =>
    (await app.http.get("/api/v1/auctions").query({ pageSize: "48", ...query }).expect(200)).body as {
      items: Array<{ id: string; title: string; endsAt: string; status: string; featured: boolean; coverPhoto: { url: string } | null }>;
      total: number;
    };

  it("lists Active Auctions with photos, ending at staggered times", async () => {
    const { app, run } = await seeded();

    const active = await browse(app, { status: "ACTIVE" });

    expect(active.total).toBeGreaterThanOrEqual(8);
    const now = Date.now();
    const endsIn = active.items.map((item) => new Date(item.endsAt).getTime() - now).sort((a, b) => a - b);
    expect(endsIn[0]).toBeLessThan(HOUR);
    expect(endsIn.at(-1)).toBeGreaterThan(3 * 24 * HOUR);
    expect(new Set(endsIn.map((ms) => Math.floor(ms / HOUR))).size).toBe(endsIn.length);
    for (const item of active.items) {
      expect(item.coverPhoto, item.title).not.toBeNull();
      const photo = await app.http.get(item.coverPhoto?.url ?? "").expect(200);
      expect(photo.headers["content-type"]).toBe("image/jpeg");
    }
    const auction = await app.http.get(`/api/v1/auctions/${active.items[0]?.id}`).expect(200);
    expect(auction.body.photos.length).toBeGreaterThanOrEqual(2);
    expect(run.stdout).toContain("seller@example.com");
    expect(run.stdout).toContain("bidder@example.com");
  });

  it("features the Premium demo Seller's Active Auctions", async () => {
    const { app } = await seeded();
    const seller = await logIn(app, "seller@example.com");

    const plan = await app.http.get("/api/v1/me/plan").set(seller).expect(200);
    const featured = await app.http.get("/api/v1/auctions/featured").expect(200);

    expect(plan.body.plan).toBe("PREMIUM");
    expect(featured.body.items.length).toBeGreaterThanOrEqual(3);
    const sellerId = (await app.http.get("/api/v1/me").set(seller).expect(200)).body.id;
    for (const item of featured.body.items) {
      const auction = await app.http.get(`/api/v1/auctions/${item.id}`).expect(200);
      expect(auction.body).toMatchObject({ featured: true, status: "ACTIVE", seller: { id: sellerId } });
    }
  });

  it("has Closed Auctions with Winners, enough for confident price guidance on a Toyota Corolla", async () => {
    const { app } = await seeded();
    const seller = await logIn(app, "seller@example.com");
    app.ai.replyWith({ estimatedPrice: 150_000, reasoning: "Similar Corollas sold here for about this." });

    const guidance = await app.http
      .post("/api/v1/auctions/price-guidance")
      .set(seller)
      .send({ vehicle: { make: "Toyota", model: "Corolla", year: 2018, mileageKm: 84_000 } })
      .expect(200);

    expect(guidance.body.comparables.length).toBeGreaterThanOrEqual(5);
    expect(guidance.body.confidence).not.toBe("LOW");
    const closed = await browse(app, { status: "CLOSED" });
    expect(closed.total).toBeGreaterThanOrEqual(guidance.body.comparables.length);
  });

  it("gives the demo Bidder Bids and Sales, the demo Seller a Reputation, and the Admin a Report to review", async () => {
    const { app } = await seeded();
    const bidder = await logIn(app, "bidder@example.com");
    const admin = await logIn(app, "admin@example.com");

    const bids = await app.http.get("/api/v1/me/bids").set(bidder).expect(200);
    const sales = await app.http.get("/api/v1/sales").set(bidder).expect(200);
    const reports = await app.http.get("/api/v1/admin/reports").query({ status: "OPEN" }).set(admin).expect(200);

    expect(bids.body.items.length).toBeGreaterThanOrEqual(3);
    expect(sales.body.items.map((sale: { status: string }) => sale.status)).toEqual(expect.arrayContaining(["PENDING", "COMPLETED"]));
    expect(reports.body.items.length).toBeGreaterThanOrEqual(1);
    const sellerId = sales.body.items.find((sale: { status: string }) => sale.status === "COMPLETED").seller.id;
    const profile = await app.http.get(`/api/v1/users/${sellerId}/profile`).expect(200);
    expect(profile.body.reputation.ratingCount).toBeGreaterThanOrEqual(1);
  });

  it("never emails the demo users, whose addresses are placeholders", async () => {
    const { app } = await seeded();
    const bidder = await logIn(app, "bidder@example.com");

    const preferences = await app.http.get("/api/v1/notifications/preferences").set(bidder).expect(200);

    expect(preferences.body.preferences.length).toBeGreaterThan(0);
    expect(preferences.body.preferences.every((item: { email: boolean }) => !item.email)).toBe(true);
  });

  it("can be re-run: rebuilds the demo marketplace without duplicates and leaves other users' Auctions alone", async () => {
    const { app } = await seeded();
    const before = await browse(app, {});
    // Someone else lists a car and bids on a demo Auction in the meantime.
    const { auction } = await createAuction(app);
    const visitor = await signIn(app);
    const target = (await browse(app, { status: "ACTIVE" })).items[0];
    const minimumBid = (await app.http.get(`/api/v1/auctions/${target?.id}`).expect(200)).body.minimumBid;
    await app.http.post(`/api/v1/auctions/${target?.id}/bids`).set(visitor.auth).send({ amount: minimumBid }).expect(201);

    const again = await runCli("seed");

    expect(again.stderr).toBe("");
    expect(again.code).toBe(0);
    app.clock.set(new Date());
    const after = await browse(app, {});
    expect(after.total).toBe(before.total + 1);
    expect(after.items.map((item) => item.title).sort()).toEqual([...before.items.map((item) => item.title), "2018 Toyota Corolla LE, one owner"].sort());
    await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200);
  });
});
