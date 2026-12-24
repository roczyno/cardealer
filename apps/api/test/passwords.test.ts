import { describe, expect, it } from "vitest";
import { fakeGoogleIdToken } from "../src/adapters/google/fake-google-verifier.ts";
import type { OutgoingEmail } from "../src/ports/email-sender.ts";
import { createUser, refreshCookie, refreshTokenFrom, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const NEW_PASSWORD = "a brand new passphrase";

const forgot = (app: App, email: string) => app.http.post("/api/v1/auth/forgot-password").send({ email });
const reset = (app: App, token: string, password = NEW_PASSWORD) =>
  app.http.post("/api/v1/auth/reset-password").send({ token, password });
const login = (app: App, email: string, password: string) => app.http.post("/api/v1/auth/login").send({ email, password });
const refresh = (app: App, token: string) => app.http.post("/api/v1/auth/refresh").set("Cookie", refreshCookie(token));
/** A test-only route behind `requireAuth`. */
const whoAmI = (app: App, accessToken: string) =>
  app.http.get("/api/v1/__test__/auth/signed-in").set("Authorization", `Bearer ${accessToken}`);

/** The reset link in an email, and the token it carries. */
function resetLink(email: OutgoingEmail | undefined) {
  const url = email?.text.match(/https?:\/\/\S+\/reset-password\?token=[\w-]+/)?.[0];
  if (!url) throw new Error(`No reset link in email: ${email?.text ?? "(no email)"}`);
  return { url, token: new URL(url).searchParams.get("token") ?? "" };
}

/** Asks for a reset link for `email` and returns its token. */
async function requestReset(app: App, email: string) {
  expect((await forgot(app, email)).status).toBe(202);
  return resetLink(app.outbox.lastTo(email)).token;
}

describe("forgot password", () => {
  it("emails a reset link to a registered address", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });

    const response = await forgot(app, "  AMA@example.com ");

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ message: expect.any(String) });
    const email = app.outbox.lastTo("ama@example.com");
    expect(email?.subject).toMatch(/reset your .*password/i);
    expect(email?.text).toMatch(/30 minutes/);
    expect(resetLink(email).url.startsWith("http://localhost:5173/reset-password?token=")).toBe(true);
  });

  it("answers an unknown email exactly like a registered one, and sends nothing", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const known = await forgot(app, "ama@example.com");
    app.outbox.clear();

    const unknown = await forgot(app, "nobody@example.com");

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(app.outbox.sent).toEqual([]);
  });

  it("lets a Google-only user set a password through the emailed link", async () => {
    const app = createTestApp();
    await createUser(app, { email: "kofi@example.com", withPassword: false });
    const token = await requestReset(app, "kofi@example.com");

    expect((await reset(app, token)).status).toBe(200);
    expect((await login(app, "kofi@example.com", NEW_PASSWORD)).status).toBe(200);
  });

  it("limits requests per email to 5 an hour, for unknown emails too", async () => {
    const app = createTestApp();
    for (let attempt = 1; attempt <= 5; attempt++) expect((await forgot(app, "nobody@example.com")).status).toBe(202);

    const limited = await forgot(app, "NOBODY@example.com");

    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe("3600");
    expect(limited.body).toMatchObject({ code: "RATE_LIMITED", details: { retryAfterSeconds: 3600 } });
    expect((await forgot(app, "kofi@example.com")).status).toBe(202);
    app.clock.advanceBy(60 * MINUTE);
    expect((await forgot(app, "nobody@example.com")).status).toBe(202);
  });

  it("limits requests per IP address to 20 an hour", async () => {
    const app = createTestApp({ env: { TRUST_PROXY: "1" } });
    const from = (ip: string, n: number) =>
      app.http.post("/api/v1/auth/forgot-password").set("X-Forwarded-For", ip).send({ email: `user${n}@example.com` });
    for (let n = 1; n <= 20; n++) expect((await from("203.0.113.7", n)).status).toBe(202);

    expect((await from("203.0.113.7", 21)).status).toBe(429);
    expect((await from("198.51.100.9", 22)).status).toBe(202);
  });
});

describe("reset password", () => {
  it("sets the new password, ends every session and signs the user in", async () => {
    const app = createTestApp();
    const laptop = await signIn(app, { email: "ama@example.com" });
    const phone = await signIn(app, { email: "kofi@example.com" });
    const otherDevice = await login(app, "ama@example.com", laptop.user.password);
    const token = await requestReset(app, "ama@example.com");

    const response = await reset(app, token);

    expect(response.status).toBe(200);
    expect(response.get("Cache-Control")).toBe("no-store");
    expect(response.body.user).toMatchObject({ email: "ama@example.com", verified: true });
    expect((await whoAmI(app, response.body.accessToken)).status).toBe(200);
    const newRefreshToken = refreshTokenFrom(response);
    expect(newRefreshToken).toBeDefined();
    expect((await refresh(app, newRefreshToken ?? "")).status).toBe(200);

    expect((await whoAmI(app, laptop.accessToken)).status).toBe(401);
    expect((await whoAmI(app, otherDevice.body.accessToken)).status).toBe(401);
    expect((await refresh(app, laptop.refreshToken)).status).toBe(401);
    expect((await whoAmI(app, phone.accessToken)).status).toBe(200);

    expect((await login(app, "ama@example.com", laptop.user.password)).status).toBe(401);
    expect((await login(app, "ama@example.com", NEW_PASSWORD)).status).toBe(200);
  });

  it("emails the owner that their password was changed", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");
    app.outbox.clear();

    await reset(app, token);

    expect(app.outbox.sent).toHaveLength(1);
    expect(app.outbox.lastTo("ama@example.com")?.subject).toMatch(/password was changed/i);
  });

  it("makes an unverified user verified, since the link proves they own the inbox", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com", verified: false });
    const token = await requestReset(app, "ama@example.com");

    const response = await reset(app, token);

    expect(response.status).toBe(200);
    expect(response.body.user.verified).toBe(true);
  });

  it("refuses an expired link with its own code, after 30 minutes", async () => {
    const app = createTestApp();
    const ama = await createUser(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");
    app.clock.advanceBy(30 * MINUTE);

    const response = await reset(app, token);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: "RESET_TOKEN_EXPIRED", message: expect.any(String) });
    expect((await login(app, "ama@example.com", ama.password)).status).toBe(200);
  });

  it("accepts a link just before it expires", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");
    app.clock.advanceBy(30 * MINUTE - SECOND);

    expect((await reset(app, token)).status).toBe(200);
  });

  it("refuses a link that was already used", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");
    expect((await reset(app, token)).status).toBe(200);

    const response = await reset(app, token, "yet another passphrase");

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("RESET_TOKEN_USED");
    expect((await login(app, "ama@example.com", NEW_PASSWORD)).status).toBe(200);
  });

  it("invalidates the user's other reset links once one is used", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const first = await requestReset(app, "ama@example.com");
    const second = await requestReset(app, "ama@example.com");

    expect((await reset(app, first)).body.code).toBe("RESET_TOKEN_SUPERSEDED");
    expect((await reset(app, second)).status).toBe(200);
    expect((await reset(app, first)).body.code).toBe("RESET_TOKEN_SUPERSEDED");
  });

  it("refuses an unknown token and a verification token", async () => {
    const app = createTestApp();
    await app.http
      .post("/api/v1/auth/register")
      .send({ firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" });
    const verifyToken = new URL(app.outbox.lastTo("ama@example.com")?.text.match(/https?:\/\/\S+verify-email\S+/)?.[0] ?? "")
      .searchParams.get("token");

    expect((await reset(app, "not-a-real-token")).body.code).toBe("RESET_TOKEN_INVALID");
    expect((await reset(app, verifyToken ?? "")).body.code).toBe("RESET_TOKEN_INVALID");
  });

  it("checks the new password against the policy and keeps the link usable", async () => {
    const app = createTestApp();
    await createUser(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");

    const response = await reset(app, token, "too short");

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_FAILED");
    expect((await reset(app, token)).status).toBe(200);
  });
});

describe("change password", () => {
  const change = (app: App, auth: Record<string, string>, body: Record<string, unknown>) =>
    app.http.post("/api/v1/me/password").set(auth).send(body);

  it("needs the current password, keeps this session and ends every other one", async () => {
    const app = createTestApp();
    const laptop = await signIn(app, { email: "ama@example.com" });
    const phone = await login(app, "ama@example.com", laptop.user.password);
    const kofi = await signIn(app, { email: "kofi@example.com" });
    app.outbox.clear();

    const response = await change(app, laptop.auth, { currentPassword: laptop.user.password, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(204);
    expect((await whoAmI(app, laptop.accessToken)).status).toBe(200);
    expect((await refresh(app, laptop.refreshToken)).status).toBe(200);
    expect((await whoAmI(app, phone.body.accessToken)).status).toBe(401);
    expect((await refresh(app, refreshTokenFrom(phone) ?? "")).status).toBe(401);
    expect((await whoAmI(app, kofi.accessToken)).status).toBe(200);

    expect((await login(app, "ama@example.com", laptop.user.password)).status).toBe(401);
    expect((await login(app, "ama@example.com", NEW_PASSWORD)).status).toBe(200);
    expect(app.outbox.sent.map((email) => [email.to, email.subject])).toEqual([
      ["ama@example.com", "Your CarDealer password was changed"],
    ]);
  });

  it("refuses a wrong current password and changes nothing", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });
    const phone = await login(app, "ama@example.com", ama.user.password);
    app.outbox.clear();

    const response = await change(app, ama.auth, { currentPassword: "not my password", newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: "CURRENT_PASSWORD_INCORRECT", message: expect.any(String) });
    expect((await whoAmI(app, phone.body.accessToken)).status).toBe(200);
    expect((await login(app, "ama@example.com", ama.user.password)).status).toBe(200);
    expect(app.outbox.sent).toEqual([]);
  });

  it("checks the new password against the policy", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const response = await change(app, ama.auth, { currentPassword: ama.user.password, newPassword: "short" });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_FAILED");
    expect((await login(app, ama.user.email, ama.user.password)).status).toBe(200);
  });

  it("tells a Google-only user they have no password to change", async () => {
    const app = createTestApp();
    const session = await app.http
      .post("/api/v1/auth/google")
      .send({
        credential: fakeGoogleIdToken({
          sub: "google-kofi-1",
          email: "kofi@example.com",
          email_verified: true,
          given_name: "Kofi",
          family_name: "Boateng",
        }),
      })
      .expect(200);

    const response = await change(app, { Authorization: `Bearer ${session.body.accessToken}` }, {
      currentPassword: "anything at all",
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("PASSWORD_NOT_SET");
  });

  it("invalidates reset links sent before the change", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });
    const token = await requestReset(app, "ama@example.com");

    await change(app, ama.auth, { currentPassword: ama.user.password, newPassword: NEW_PASSWORD });

    expect((await reset(app, token, "someone else's choice")).body.code).toBe("RESET_TOKEN_SUPERSEDED");
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();

    const response = await change(app, {}, { currentPassword: "whatever it is", newPassword: NEW_PASSWORD });

    expect(response.status).toBe(401);
    expect(response.body.code).toBe("UNAUTHENTICATED");
  });

  it("limits attempts per user to 10 in 15 minutes, to slow guessing the current password", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const wrong = { currentPassword: "a wrong guess", newPassword: NEW_PASSWORD };
    for (let attempt = 1; attempt <= 10; attempt++) expect((await change(app, ama.auth, wrong)).status).toBe(400);

    const limited = await change(app, ama.auth, { currentPassword: ama.user.password, newPassword: NEW_PASSWORD });

    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe(String(15 * 60));
  });
});
