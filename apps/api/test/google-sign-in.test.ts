import { describe, expect, it } from "vitest";
import { fakeGoogleIdToken, type FakeGoogleClaims } from "../src/adapters/google/fake-google-verifier.ts";
import { createUser, refreshTokenFrom, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

const efua: FakeGoogleClaims = {
  sub: "google-efua-1",
  email: "efua.owusu@gmail.com",
  email_verified: true,
  given_name: "Efua",
  family_name: "Owusu",
};

const signInWithGoogle = (app: App, claims: FakeGoogleClaims) =>
  app.http.post("/api/v1/auth/google").send({ credential: fakeGoogleIdToken(claims) });

const profileOf = (app: App, accessToken: string) =>
  app.http.get("/api/v1/me").set({ Authorization: `Bearer ${accessToken}` }).expect(200);

describe("signing in with Google", () => {
  it("creates a Verified User for a new Google account with a verified email, and signs them in", async () => {
    const app = createTestApp();

    const response = await signInWithGoogle(app, efua);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      email: "efua.owusu@gmail.com",
      firstName: "Efua",
      lastName: "Owusu",
      role: "USER",
      verified: true,
    });
    expect(refreshTokenFrom(response)).toBeDefined();
    const profile = await profileOf(app, response.body.accessToken);
    expect(profile.body).toMatchObject({ verified: true, signInMethods: ["GOOGLE"] });
  });

  it("creates an unverified account when Google has not verified the email", async () => {
    const app = createTestApp();

    const response = await signInWithGoogle(app, { sub: "google-kofi", email: "kofi@example.com", email_verified: false }).expect(200);

    expect(response.body.user).toMatchObject({ email: "kofi@example.com", firstName: "kofi", lastName: "", verified: false });
    expect((await profileOf(app, response.body.accessToken)).body.signInMethods).toEqual(["GOOGLE"]);
  });

  it("refuses a token that is not a valid Google ID token for this app", async () => {
    const app = createTestApp();

    const forged = await app.http.post("/api/v1/auth/google").send({ credential: "eyJhbGciOiJub25lIn0.e30." });
    const missing = await app.http.post("/api/v1/auth/google").send({});

    expect(forged.status).toBe(401);
    expect(forged.body.code).toBe("GOOGLE_TOKEN_INVALID");
    expect(refreshTokenFrom(forged)).toBeUndefined();
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("VALIDATION_FAILED");
  });

  it("does not let a Google-only user log in with a password", async () => {
    const app = createTestApp();
    await signInWithGoogle(app, efua).expect(200);

    const login = await app.http.post("/api/v1/auth/login").send({ email: efua.email, password: "any password at all" });

    expect(login.status).toBe(401);
    expect(login.body.code).toBe("INVALID_CREDENTIALS");
  });

  it("recognises a returning Google user by their Google account, even after their Google email changed", async () => {
    const app = createTestApp();
    const first = await signInWithGoogle(app, efua).expect(200);

    const again = await signInWithGoogle(app, { ...efua, email: "efua.new@gmail.com", given_name: "Effie" }).expect(200);

    expect(again.body.user).toEqual(first.body.user);
    expect(again.body.accessToken).not.toBe(first.body.accessToken);
    expect(refreshTokenFrom(again)).not.toBe(refreshTokenFrom(first));
  });
});

describe("linking Google to an existing account", () => {
  it("links the account with the same email when Google has verified the email", async () => {
    const app = createTestApp();
    const ama = await createUser(app, { email: "ama@gmail.com", firstName: "Ama", lastName: "Mensah" });

    const response = await signInWithGoogle(app, {
      sub: "google-ama",
      email: "Ama@Gmail.com",
      email_verified: true,
      given_name: "Amma",
      family_name: "M",
    }).expect(200);

    expect(response.body.user).toMatchObject({ id: ama.id, email: "ama@gmail.com", firstName: "Ama", lastName: "Mensah" });
    const profile = await profileOf(app, response.body.accessToken);
    expect(profile.body.signInMethods).toEqual(["PASSWORD", "GOOGLE"]);
    await app.http.post("/api/v1/auth/login").send({ email: "ama@gmail.com", password: ama.password }).expect(200);
    const returning = await signInWithGoogle(app, { sub: "google-ama", email: "ama@gmail.com", email_verified: true }).expect(200);
    expect(returning.body.user.id).toBe(ama.id);
  });

  it("refuses to link when Google has not verified the email, leaving the account as it was", async () => {
    const app = createTestApp();
    const ama = await createUser(app, { email: "ama@example.com" });

    const response = await signInWithGoogle(app, { sub: "google-impostor", email: "ama@example.com", email_verified: false });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("GOOGLE_EMAIL_NOT_VERIFIED");
    expect(refreshTokenFrom(response)).toBeUndefined();
    const login = await app.http.post("/api/v1/auth/login").send({ email: "ama@example.com", password: ama.password }).expect(200);
    expect((await profileOf(app, login.body.accessToken)).body.signInMethods).toEqual(["PASSWORD"]);
  });

  it("refuses to link an account that is already linked to a different Google account", async () => {
    const app = createTestApp();
    await signInWithGoogle(app, efua).expect(200);

    const response = await signInWithGoogle(app, { ...efua, sub: "another-google-account" });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("GOOGLE_ACCOUNT_LINKED_ELSEWHERE");
  });

  it("takes over an unverified account for its verified owner: the unproven password and its sessions stop working", async () => {
    // Someone signed up with Ama's address before she did, but never verified it.
    const app = createTestApp();
    const squatter = await signIn(app, { email: "ama@gmail.com", verified: false });

    const response = await signInWithGoogle(app, { sub: "google-ama", email: "ama@gmail.com", email_verified: true }).expect(200);

    expect(response.body.user).toMatchObject({ id: squatter.user.id, verified: true });
    expect((await profileOf(app, response.body.accessToken)).body.signInMethods).toEqual(["GOOGLE"]);
    await app.http.post("/api/v1/auth/login").send({ email: "ama@gmail.com", password: squatter.user.password }).expect(401);
    await app.http.get("/api/v1/me").set(squatter.auth).expect(401);
  });
});

describe("turning Google sign-in on and off", () => {
  it("offers Google, with its client id, when a client id is configured", async () => {
    const app = createTestApp({ env: { GOOGLE_CLIENT_ID: "123-abc.apps.googleusercontent.com" } });

    const { body } = await app.http.get("/api/v1/auth/sign-in-methods").expect(200);

    expect(body).toEqual({ google: { clientId: "123-abc.apps.googleusercontent.com" } });
  });

  it("hides Google and refuses Google tokens when Google sign-in is off", async () => {
    const app = createTestApp({ env: { GOOGLE_CLIENT_ID: "" }, deps: { google: null } });

    const methods = await app.http.get("/api/v1/auth/sign-in-methods").expect(200);
    const response = await signInWithGoogle(app, efua);

    expect(methods.body).toEqual({ google: null });
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("GOOGLE_SIGN_IN_UNAVAILABLE");
  });
});
