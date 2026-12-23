import { describe, expect, it } from "vitest";
import type { OutgoingEmail } from "../src/ports/email-sender.ts";
import { createTestApp } from "./support/test-app.ts";

type Http = ReturnType<typeof createTestApp>["http"];

const HOUR = 60 * 60 * 1000;
const SECOND = 1000;

const ama = { firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" };

/** The verification link in an email, and the token it carries. */
function verificationLink(email: OutgoingEmail | undefined) {
  const url = email?.text.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
  if (!url) throw new Error(`No verification link in email: ${email?.text ?? "(no email)"}`);
  return { url, token: new URL(url).searchParams.get("token") ?? "" };
}

const register = (http: Http, body: Record<string, unknown> = ama) => http.post("/api/v1/auth/register").send(body);
const verify = (http: Http, token: string) => http.post("/api/v1/auth/verify-email").send({ token });
const resend = (http: Http, email: string) => http.post("/api/v1/auth/resend-verification").send({ email });

/** Signs Ama up and returns the token from her verification email. */
async function signUp(app: ReturnType<typeof createTestApp>, body = ama) {
  expect((await register(app.http, body)).status).toBe(202);
  return verificationLink(app.outbox.lastTo(body.email)).token;
}

describe("sign up", () => {
  it("creates an account and emails a verification link that makes the user verified", async () => {
    const { http, outbox } = createTestApp();

    const response = await register(http);

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ message: expect.any(String) });
    const email = outbox.lastTo("ama@example.com");
    expect(email?.subject).toMatch(/verify/i);
    expect(email?.html).toContain("Verify my email");
    const link = verificationLink(email);
    expect(link.url.startsWith("http://localhost:5173/verify-email?token=")).toBe(true);

    const verified = await verify(http, link.token);

    expect(verified.status).toBe(200);
    expect(verified.body).toEqual({ status: "verified", email: "ama@example.com" });
  });

  it("answers an existing email exactly like a new one and tells the real owner instead", async () => {
    const app = createTestApp();
    const first = await register(app.http);
    await verify(app.http, verificationLink(app.outbox.lastTo(ama.email)).token);
    app.outbox.clear();

    const second = await register(app.http, { ...ama, firstName: "Impostor", password: "another password" });

    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
    expect(app.outbox.sent).toHaveLength(1);
    const notice = app.outbox.lastTo(ama.email);
    expect(notice?.subject).toBe("Someone tried to sign up with your email");
    expect(notice?.text).toContain("Hi Ama,");
    expect(notice?.text).toContain("http://localhost:5173/login");
    expect(notice?.text).toContain("http://localhost:5173/forgot-password");
    expect(notice?.text).not.toContain("/verify-email");
  });

  it("gives an unverified owner a fresh verification link in the attempted sign-up notice", async () => {
    const app = createTestApp();
    const firstToken = await signUp(app);

    await register(app.http, ama);

    const notice = app.outbox.lastTo(ama.email);
    expect(notice?.subject).toBe("Someone tried to sign up with your email");
    expect((await verify(app.http, verificationLink(notice).token)).status).toBe(200);
    expect((await verify(app.http, firstToken)).body.code).toBe("VERIFICATION_TOKEN_SUPERSEDED");
  });

  it("treats emails case-insensitively and stores them lower-cased", async () => {
    const app = createTestApp();
    await register(app.http, { ...ama, email: "  Ama@Example.COM " });
    const token = verificationLink(app.outbox.lastTo("ama@example.com")).token;
    expect((await verify(app.http, token)).body.email).toBe("ama@example.com");

    await register(app.http, { ...ama, email: "AMA@example.com" });

    expect(app.outbox.lastTo("ama@example.com")?.subject).toBe("Someone tried to sign up with your email");
  });

  it.each([
    ["9 characters", "a".repeat(9), 400],
    ["10 characters", "a".repeat(10), 202],
    ["128 characters", "a".repeat(128), 202],
    ["129 characters", "a".repeat(129), 400],
  ])("applies the password policy: %s", async (_label, password, status) => {
    const { http, outbox } = createTestApp();

    const response = await register(http, { ...ama, password });

    expect(response.status).toBe(status);
    if (status === 400) {
      expect(response.body).toMatchObject({ code: "VALIDATION_FAILED", details: [{ path: "password" }] });
      expect(outbox.sent).toHaveLength(0);
    }
  });

  it("rejects missing names and malformed emails", async () => {
    const { http } = createTestApp();

    const response = await register(http, { firstName: " ", email: "not-an-email", password: ama.password });

    expect(response.status).toBe(400);
    expect(response.body.details.map((issue: { path: string }) => issue.path).sort()).toEqual([
      "email",
      "firstName",
      "lastName",
    ]);
  });
});

describe("email verification", () => {
  it("rejects a link that was already used", async () => {
    const app = createTestApp();
    const token = await signUp(app);
    await verify(app.http, token);

    const again = await verify(app.http, token);

    expect(again.status).toBe(400);
    expect(again.body.code).toBe("VERIFICATION_TOKEN_USED");
  });

  it("accepts a link for 24 hours and then rejects it as expired", async () => {
    const app = createTestApp();
    const token = await signUp(app);
    const other = createTestApp();
    const otherToken = await signUp(other, { ...ama, email: "kofi@example.com", firstName: "Kofi" });

    app.clock.advanceBy(24 * HOUR - SECOND);
    expect((await verify(app.http, token)).status).toBe(200);

    other.clock.advanceBy(24 * HOUR);
    const expired = await verify(other.http, otherToken);
    expect(expired.status).toBe(400);
    expect(expired.body.code).toBe("VERIFICATION_TOKEN_EXPIRED");
  });

  it("rejects a link replaced by a newer one, and accepts the newer one", async () => {
    const app = createTestApp();
    const oldToken = await signUp(app);
    await resend(app.http, ama.email);
    const newToken = verificationLink(app.outbox.lastTo(ama.email)).token;

    const old = await verify(app.http, oldToken);
    expect(old.status).toBe(400);
    expect(old.body.code).toBe("VERIFICATION_TOKEN_SUPERSEDED");

    expect((await verify(app.http, newToken)).status).toBe(200);
  });

  it("rejects an unknown token, and a request without one", async () => {
    const { http } = createTestApp();

    const unknown = await verify(http, "not-a-real-token");
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe("VERIFICATION_TOKEN_INVALID");

    const missing = await http.post("/api/v1/auth/verify-email").send({});
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("VALIDATION_FAILED");
  });

  it("stops sending verification links once the user is verified", async () => {
    const app = createTestApp();
    await verify(app.http, await signUp(app));
    app.outbox.clear();

    await resend(app.http, ama.email);

    expect(app.outbox.sent).toHaveLength(0);
  });
});

describe("resend verification", () => {
  it("answers identically for unknown, unverified and verified emails, emailing only the unverified one", async () => {
    const app = createTestApp();
    await signUp(app, { ...ama, email: "waiting@example.com" });
    await verify(app.http, await signUp(app, { ...ama, email: "done@example.com" }));
    app.outbox.clear();

    const responses = await Promise.all(
      ["nobody@example.com", "WAITING@example.com", "done@example.com"].map((email) => resend(app.http, email)),
    );

    for (const response of responses) {
      expect(response.status).toBe(202);
      expect(response.body).toEqual(responses[0]?.body);
    }
    expect(app.outbox.sent.map((email) => email.to)).toEqual(["waiting@example.com"]);
    expect((await verify(app.http, verificationLink(app.outbox.lastTo("waiting@example.com")).token)).status).toBe(200);
  });
});

describe("rate limits", () => {
  it("limits sign-ups per email to 5 an hour, whatever the address's state", async () => {
    const { http, clock } = createTestApp();
    for (let attempt = 1; attempt <= 5; attempt++) expect((await register(http)).status).toBe(202);
    clock.advanceBy(10 * 60 * SECOND);

    const limited = await register(http, { ...ama, email: "AMA@example.com" });

    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe("3000");
    expect(limited.body).toEqual({
      message: expect.any(String),
      code: "RATE_LIMITED",
      details: { retryAfterSeconds: 3000 },
    });
    expect((await register(http, { ...ama, email: "kofi@example.com" })).status).toBe(202);

    clock.advanceBy(50 * 60 * SECOND);
    expect((await register(http)).status).toBe(202);
  });

  it("limits sign-ups per IP address to 20 an hour", async () => {
    const { http } = createTestApp({ env: { TRUST_PROXY: "1" } });
    const from = (ip: string, n: number) =>
      http.post("/api/v1/auth/register").set("X-Forwarded-For", ip).send({ ...ama, email: `user${n}@example.com` });
    for (let n = 1; n <= 20; n++) expect((await from("203.0.113.7", n)).status).toBe(202);

    const limited = await from("203.0.113.7", 21);

    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe("3600");
    expect((await from("198.51.100.9", 22)).status).toBe(202);
  });

  it("limits resends per email to 5 an hour, for unknown emails too", async () => {
    const { http, clock } = createTestApp();
    for (let attempt = 1; attempt <= 5; attempt++) expect((await resend(http, "nobody@example.com")).status).toBe(202);

    const limited = await resend(http, "nobody@example.com");
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe("3600");

    clock.advanceBy(HOUR);
    expect((await resend(http, "nobody@example.com")).status).toBe(202);
  });

  it("limits resends per IP address to 20 an hour", async () => {
    const { http } = createTestApp({ env: { TRUST_PROXY: "1" } });
    const from = (ip: string, n: number) =>
      http.post("/api/v1/auth/resend-verification").set("X-Forwarded-For", ip).send({ email: `user${n}@example.com` });
    for (let n = 1; n <= 20; n++) expect((await from("203.0.113.7", n)).status).toBe(202);

    const limited = await from("203.0.113.7", 21);

    expect(limited.status).toBe(429);
    expect((await from("198.51.100.9", 22)).status).toBe(202);
  });

  it("can be switched off outside production, for end-to-end test servers", async () => {
    const { http } = createTestApp({ env: { DISABLE_RATE_LIMITS: "true" } });

    for (let attempt = 1; attempt <= 6; attempt++) expect((await resend(http, "nobody@example.com")).status).toBe(202);
  });
});
