import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

describe("test-only email inbox", () => {
  it("returns the last email sent to an address, for end-to-end tests", async () => {
    const { http } = createTestApp();
    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" });

    const response = await http.get("/api/v1/__test__/emails/last").query({ to: "AMA@example.com" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ to: "ama@example.com", subject: "Verify your email for CarDealer" });
    expect(response.body.text).toContain("/verify-email?token=");
  });

  it("answers 404 when nothing was sent to the address", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/__test__/emails/last").query({ to: "nobody@example.com" });

    expect(response.status).toBe(404);
    expect(response.body.code).toBe("NOT_FOUND");
  });
});

describe("test-only Admin promotion", () => {
  it("makes the signed-in user an Admin, who gets in to admin routes after logging in again", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    await app.http.post("/api/v1/__test__/me/admin").set(ama.auth).expect(204);

    const again = await logInAs(app, ama.user);
    await app.http.get("/api/v1/admin/reports").set(again.auth).expect(200);
  });
});

describe("test-only database reset", () => {
  it("empties every table, so each end-to-end run starts from a clean database", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);

    const response = await app.http.post("/api/v1/__test__/database/reset");

    expect(response.status).toBe(204);
    await app.http.get(`/api/v1/auctions/${auction.id}`).expect(404);
    expect((await app.http.get("/api/v1/auctions").expect(200)).body.total).toBe(0);
    const login = await app.http.post("/api/v1/auth/login").send({ email: seller.user.email, password: seller.user.password });
    expect(login.status).toBe(401);
  });
});

describe("test-only end-time move", () => {
  it("brings an open Auction's end time close, so a journey can bid in its final minutes and see it close", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);

    const moved = await app.http.post(`/api/v1/__test__/auctions/${auction.id}/end-in`).send({ seconds: 90 }).expect(200);

    const endsAt = new Date(app.clock.now().getTime() + 90_000).toISOString();
    expect(moved.body.endsAt).toBe(endsAt);
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body.endsAt).toBe(endsAt);
    // The close job follows the new end time.
    app.clock.set(new Date(endsAt));
    await app.jobs.runDue();
    expect((await app.http.get(`/api/v1/auctions/${auction.id}`).expect(200)).body).toMatchObject({ status: "CLOSED", outcome: "UNSOLD" });
  });

  it("refuses a Closed Auction", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    await app.http.post(`/api/v1/auctions/${auction.id}/close`).set(seller.auth).expect(200);

    const response = await app.http.post(`/api/v1/__test__/auctions/${auction.id}/end-in`).send({ seconds: 90 });

    expect(response.status).toBe(409);
  });
});
