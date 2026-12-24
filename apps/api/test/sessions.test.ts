import { describe, expect, it } from "vitest";
import { authRateLimits } from "../src/modules/auth/auth.routes.ts";
import { countSessionRows } from "./support/housekeeping.ts";
import { createUser, refreshCookie, refreshTokenFrom, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const login = (app: App, body: Record<string, unknown>) => app.http.post("/api/v1/auth/login").send(body);
const refresh = (app: App, token?: string) => {
  const request = app.http.post("/api/v1/auth/refresh");
  return token ? request.set("Cookie", refreshCookie(token)) : request;
};
/** A test-only route behind `requireAuth`; answers with the authenticated user. */
const whoAmI = (app: App, accessToken: string) =>
  app.http.get("/api/v1/__test__/auth/signed-in").set("Authorization", `Bearer ${accessToken}`);

/** The payload of a JWT, decoded without checking its signature. */
function jwtPayload(token: string): Record<string, unknown> {
  const [, payload] = token.split(".");
  return JSON.parse(Buffer.from(payload ?? "", "base64url").toString()) as Record<string, unknown>;
}

describe("log in", () => {
  it("returns a 15-minute access token and sets a 30-day refresh cookie", async () => {
    const app = createTestApp();
    await app.http
      .post("/api/v1/auth/register")
      .send({ firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" });

    const response = await login(app, { email: "ama@example.com", password: "correct horse battery" });

    expect(response.status).toBe(200);
    const { accessToken, user } = response.body;
    expect(user).toMatchObject({ email: "ama@example.com", firstName: "Ama", lastName: "Mensah", role: "USER", verified: false });
    const claims = jwtPayload(accessToken);
    expect(claims).toMatchObject({ sub: user.id, role: "USER", verified: false });
    expect(Number(claims.exp) - Number(claims.iat)).toBe(15 * 60);
    expect(response.body.accessTokenExpiresAt).toBe("2026-01-01T09:15:00.000Z");
    expect(response.get("Cache-Control")).toBe("no-store");

    const cookie = response.get("Set-Cookie")?.[0] ?? "";
    expect(cookie).toMatch(/^cardealer_refresh=[\w-]{40,};/);
    expect(cookie).toContain("Path=/api/v1/auth/refresh");
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect((await whoAmI(app, accessToken)).body).toMatchObject({ id: user.id, verified: false });
  });

  it("accepts the email in any case", async () => {
    const app = createTestApp();
    const user = await createUser(app, { email: "ama@example.com" });

    const response = await login(app, { email: "  AMA@Example.com ", password: user.password });

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ email: "ama@example.com", verified: true });
  });

  it("gives one identical error for a wrong password, an unknown email and a Google-only account", async () => {
    const app = createTestApp();
    const ama = await createUser(app, { email: "ama@example.com" });
    await createUser(app, { email: "kofi@example.com", withPassword: false });

    const responses = await Promise.all([
      login(app, { email: ama.email, password: "not her password" }),
      login(app, { email: "nobody@example.com", password: ama.password }),
      login(app, { email: "kofi@example.com", password: ama.password }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ code: "INVALID_CREDENTIALS", message: "Incorrect email or password." });
      expect(response.get("Set-Cookie")).toBeUndefined();
    }
  });

  it("limits attempts per email", async () => {
    const app = createTestApp();
    const ama = await createUser(app, { email: "ama@example.com" });
    const { limit, windowMs } = authRateLimits.loginPerEmail;
    for (let attempt = 0; attempt < limit; attempt++) {
      expect((await login(app, { email: ama.email, password: "guess number one" })).status).toBe(401);
    }

    const blocked = await login(app, { email: ama.email, password: ama.password });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMITED");
    expect(blocked.get("Retry-After")).toBe(String(windowMs / SECOND));
    expect((await login(app, { email: "kofi@example.com", password: ama.password })).status).toBe(401);

    app.clock.advanceBy(windowMs);
    expect((await login(app, { email: ama.email, password: ama.password })).status).toBe(200);
  });

  it("limits attempts per IP address", async () => {
    const app = createTestApp();
    const { limit } = authRateLimits.loginPerIp;
    for (let attempt = 0; attempt < limit; attempt++) {
      expect((await login(app, { email: `user${attempt}@example.com`, password: "whatever it is" })).status).toBe(401);
    }

    expect((await login(app, { email: "another@example.com", password: "whatever it is" })).status).toBe(429);
  });
});

describe("refresh", () => {
  it("rotates the refresh token and issues a new access token", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.clock.advanceBy(14 * MINUTE);

    const response = await refresh(app, ama.refreshToken);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ id: ama.user.id, verified: true });
    expect(response.body.accessTokenExpiresAt).toBe("2026-01-01T09:29:00.000Z");
    const rotated = refreshTokenFrom(response);
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(ama.refreshToken);
    expect((await whoAmI(app, response.body.accessToken)).status).toBe(200);
    expect((await refresh(app, rotated)).status).toBe(200);
  });

  it("revokes the whole session family when a rotated token is used again", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });
    const otherDevice = await login(app, { email: ama.user.email, password: ama.user.password });
    const renewed = await refresh(app, ama.refreshToken);

    const reuse = await refresh(app, ama.refreshToken);

    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe("SESSION_EXPIRED");
    expect(reuse.get("Set-Cookie")?.[0]).toMatch(/^cardealer_refresh=;.*Expires=Thu, 01 Jan 1970/);
    // The thief's (or the owner's) newer token and its access tokens die with the family...
    expect((await refresh(app, refreshTokenFrom(renewed))).status).toBe(401);
    expect((await whoAmI(app, renewed.body.accessToken)).status).toBe(401);
    expect((await whoAmI(app, ama.accessToken)).status).toBe(401);
    // ...but the user's other devices stay signed in.
    expect((await whoAmI(app, otherDevice.body.accessToken)).status).toBe(200);
    expect((await refresh(app, refreshTokenFrom(otherDevice))).status).toBe(200);
  });

  it("lets only one of two concurrent refreshes with the same token succeed", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const statuses = (await Promise.all([refresh(app, ama.refreshToken), refresh(app, ama.refreshToken)])).map((r) => r.status);

    expect(statuses.sort()).toEqual([200, 401]);
  });

  it("refuses a missing or unknown refresh token", async () => {
    const app = createTestApp();

    for (const response of [await refresh(app), await refresh(app, "not-a-real-token")]) {
      expect(response.status).toBe(401);
      expect(response.body.code).toBe("SESSION_EXPIRED");
    }
  });

  it("keeps a refresh token for 30 days, and each refresh starts a new 30 days", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    app.clock.advanceBy(30 * DAY - SECOND);
    const renewed = await refresh(app, ama.refreshToken);
    expect(renewed.status).toBe(200);

    app.clock.advanceBy(30 * DAY - SECOND);
    const again = await refresh(app, refreshTokenFrom(renewed));
    expect(again.status).toBe(200);

    app.clock.advanceBy(30 * DAY);
    const expired = await refresh(app, refreshTokenFrom(again));
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe("SESSION_EXPIRED");
  });

  it("picks up changes to the user, such as becoming verified", async () => {
    const app = createTestApp();
    const kofi = await signIn(app, { verified: false });
    await app.http.post("/api/v1/auth/resend-verification").send({ email: kofi.user.email }).expect(202);
    const token = app.outbox.lastTo(kofi.user.email)?.text.match(/verify-email\?token=([\w-]+)/)?.[1];
    await app.http.post("/api/v1/auth/verify-email").send({ token }).expect(200);

    const response = await refresh(app, kofi.refreshToken);

    expect(response.body.user.verified).toBe(true);
    expect(jwtPayload(response.body.accessToken).verified).toBe(true);
  });

  it("limits refreshes per IP address", async () => {
    const app = createTestApp();
    for (let attempt = 0; attempt < authRateLimits.refreshPerIp.limit; attempt++) {
      expect((await refresh(app)).status).toBe(401);
    }

    expect((await refresh(app)).status).toBe(429);
  });
});

describe("access tokens", () => {
  it("are accepted for 15 minutes", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    app.clock.advanceBy(15 * MINUTE - SECOND);
    expect((await whoAmI(app, ama.accessToken)).status).toBe(200);

    app.clock.advanceBy(SECOND);
    const expired = await whoAmI(app, ama.accessToken);
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe("UNAUTHENTICATED");
    expect(expired.get("WWW-Authenticate")).toBe("Bearer");
  });

  it("are refused when missing, malformed or signed by someone else", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const [header, , signature] = ama.accessToken.split(".");
    const claims = { ...jwtPayload(ama.accessToken), role: "ADMIN" };
    const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${signature}`;
    const forged = (await signIn(createTestApp())).accessToken; // same claims shape, different secret

    expect((await app.http.get("/api/v1/__test__/auth/signed-in")).status).toBe(401);
    for (const token of ["garbage", tampered, forged]) {
      const response = await whoAmI(app, token);
      expect(response.status).toBe(401);
      expect(response.body.code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("route guards", () => {
  it("lets only Verified Users through requireVerified", async () => {
    const app = createTestApp();
    const verified = await signIn(app);
    const unverified = await signIn(app, { verified: false });
    const probe = (token: string) => app.http.get("/api/v1/__test__/auth/verified").set("Authorization", `Bearer ${token}`);

    expect((await probe(verified.accessToken)).status).toBe(200);
    const refused = await probe(unverified.accessToken);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("lets only Admins through requireAdmin", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const user = await signIn(app);
    const probe = (token: string) => app.http.get("/api/v1/__test__/auth/admin").set("Authorization", `Bearer ${token}`);

    expect((await probe(admin.accessToken)).body).toMatchObject({ id: admin.user.id, role: "ADMIN" });
    const refused = await probe(user.accessToken);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("FORBIDDEN");
  });
});

describe("log out", () => {
  it("ends this device's session and clears the cookie, leaving other devices signed in", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const otherDevice = await login(app, { email: ama.user.email, password: ama.user.password });

    const response = await app.http.post("/api/v1/auth/logout").set(ama.auth);

    expect(response.status).toBe(204);
    expect(response.get("Set-Cookie")?.[0]).toMatch(/^cardealer_refresh=;.*Path=\/api\/v1\/auth\/refresh/);
    expect((await whoAmI(app, ama.accessToken)).status).toBe(401);
    expect((await refresh(app, ama.refreshToken)).status).toBe(401);
    expect((await whoAmI(app, otherDevice.body.accessToken)).status).toBe(200);
    expect((await refresh(app, refreshTokenFrom(otherDevice))).status).toBe(200);
  });

  it("everywhere ends every session of the user", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const otherDevice = await login(app, { email: ama.user.email, password: ama.user.password });
    const kofi = await signIn(app, { email: "kofi@example.com" });

    const response = await app.http.post("/api/v1/auth/logout-everywhere").set(ama.auth);

    expect(response.status).toBe(204);
    expect((await whoAmI(app, ama.accessToken)).status).toBe(401);
    expect((await refresh(app, ama.refreshToken)).status).toBe(401);
    expect((await whoAmI(app, otherDevice.body.accessToken)).status).toBe(401);
    expect((await refresh(app, refreshTokenFrom(otherDevice))).status).toBe(401);
    expect((await whoAmI(app, kofi.accessToken)).status).toBe(200);
  });

  it("requires an access token", async () => {
    const app = createTestApp();

    expect((await app.http.post("/api/v1/auth/logout")).status).toBe(401);
    expect((await app.http.post("/api/v1/auth/logout-everywhere")).status).toBe(401);
  });
});

describe("session housekeeping", () => {
  const logOut = (app: App, session: { auth: Record<string, string> }) =>
    app.http.post("/api/v1/auth/logout").set(session.auth).expect(204);
  const renew = async (app: App, token: string) => {
    const response = await refresh(app, token).expect(200);
    return { accessToken: response.body.accessToken as string, refreshToken: refreshTokenFrom(response) ?? "" };
  };

  it("deletes sessions that can never be used again and keeps everyone signed in", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    await signIn(app); // never comes back: the session expires after 30 days
    await logOut(app, kofi);

    app.clock.advanceBy(20 * DAY);
    const second = await renew(app, ama.refreshToken);
    app.clock.advanceBy(20 * DAY);
    const third = await renew(app, second.refreshToken);
    await app.jobs.runScheduled();
    await app.jobs.runScheduled();

    // Ama's session stays with its current token and the one rotated 20 days ago (still inside its 30 days);
    // her first token expired over 7 days ago. Kofi's logged-out and the expired session are gone.
    expect(await countSessionRows(app)).toEqual({ families: 1, refreshTokens: 2 });
    expect((await whoAmI(app, third.accessToken)).status).toBe(200);
    await renew(app, third.refreshToken);
  });

  it("keeps ended sessions for 7 days", async () => {
    const app = createTestApp();
    await logOut(app, await signIn(app));

    app.clock.advanceBy(7 * DAY - SECOND);
    await app.jobs.runScheduled();
    expect((await countSessionRows(app)).families).toBe(1);

    app.clock.advanceBy(SECOND);
    await app.jobs.runScheduled();
    expect(await countSessionRows(app)).toEqual({ families: 0, refreshTokens: 0 });
  });

  it("still detects reuse of a rotated refresh token for 7 days after it expired", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.clock.advanceBy(29 * DAY);
    const renewed = await renew(app, ama.refreshToken);

    app.clock.advanceBy(8 * DAY - SECOND); // the first token expired 7 days ago, less a second
    await app.jobs.runScheduled();
    expect((await refresh(app, ama.refreshToken)).status).toBe(401);

    // Reuse ends the whole session, including the token that replaced it.
    expect((await refresh(app, renewed.refreshToken)).status).toBe(401);
  });
});
