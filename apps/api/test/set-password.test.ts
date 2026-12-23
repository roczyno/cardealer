import { describe, expect, it } from "vitest";
import { fakeGoogleIdToken } from "../src/adapters/google/fake-google-verifier.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

/** Signs in a new Google-only user through POST /auth/google. */
async function signInGoogleOnly(app: App) {
  const response = await app.http
    .post("/api/v1/auth/google")
    .send({ credential: fakeGoogleIdToken({ sub: "google-efua", email: "efua@gmail.com", email_verified: true, given_name: "Efua" }) })
    .expect(200);
  return { email: "efua@gmail.com", auth: { Authorization: `Bearer ${response.body.accessToken}` } };
}

describe("setting a password (Google-only users)", () => {
  it("lets a Google-only user add a password, then log in with it as well as with Google", async () => {
    const app = createTestApp();
    const efua = await signInGoogleOnly(app);

    const response = await app.http.post("/api/v1/me/set-password").set(efua.auth).send({ password: "a brand new password" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ email: "efua@gmail.com", signInMethods: ["PASSWORD", "GOOGLE"] });
    await app.http.post("/api/v1/auth/login").send({ email: "efua@gmail.com", password: "a brand new password" }).expect(200);
    await app.http.get("/api/v1/me").set(efua.auth).expect(200);
  });

  it("tells the owner by email that a password was added", async () => {
    const app = createTestApp();
    const efua = await signInGoogleOnly(app);

    await app.http.post("/api/v1/me/set-password").set(efua.auth).send({ password: "a brand new password" }).expect(200);

    const notice = app.outbox.lastTo("efua@gmail.com");
    expect(notice?.subject).toBe("A password was added to your CarDealer account");
    expect(notice?.text).toContain("/forgot-password");
  });

  it("refuses a password that breaks the password policy", async () => {
    const app = createTestApp();
    const efua = await signInGoogleOnly(app);

    const response = await app.http.post("/api/v1/me/set-password").set(efua.auth).send({ password: "short" });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_FAILED");
    expect((await app.http.get("/api/v1/me").set(efua.auth)).body.signInMethods).toEqual(["GOOGLE"]);
  });

  it("refuses to replace an existing password: that needs the current one (change password)", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const response = await app.http.post("/api/v1/me/set-password").set(ama.auth).send({ password: "a hijacker's password" });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("PASSWORD_ALREADY_SET");
    await app.http.post("/api/v1/auth/login").send({ email: ama.user.email, password: ama.user.password }).expect(200);
  });

  it("refuses visitors", async () => {
    const app = createTestApp();

    const response = await app.http.post("/api/v1/me/set-password").send({ password: "a brand new password" });

    expect(response.status).toBe(401);
    expect(response.body.code).toBe("UNAUTHENTICATED");
  });
});
