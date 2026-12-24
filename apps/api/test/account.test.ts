import { describe, expect, it } from "vitest";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type Session = Awaited<ReturnType<typeof signIn>>;

const getProfile = (app: App, session: Session) => app.http.get("/api/v1/me").set(session.auth);
const updateProfile = (app: App, session: Session, body: unknown) =>
  app.http.patch("/api/v1/me").set(session.auth).send(body as object);

describe("reading your profile", () => {
  it("returns your names, email, phone, role, verification status and sign-in methods", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com", firstName: "Ama", lastName: "Mensah" });

    const response = await getProfile(app, ama);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: ama.user.id,
      email: "ama@example.com",
      firstName: "Ama",
      lastName: "Mensah",
      phone: null,
      role: "USER",
      verified: true,
      emailVerifiedAt: "2026-01-01T09:00:00.000Z",
      signInMethods: ["PASSWORD"],
    });
  });

  it("shows an unverified user as not verified", async () => {
    const app = createTestApp();
    const kofi = await signIn(app, { verified: false });

    const { body } = await getProfile(app, kofi).expect(200);

    expect(body).toMatchObject({ verified: false, emailVerifiedAt: null });
  });

  it("reflects verification as soon as it happens", async () => {
    const app = createTestApp();
    await app.http
      .post("/api/v1/auth/register")
      .send({ firstName: "Esi", lastName: "Owusu", email: "esi@example.com", password: "correct horse battery" })
      .expect(202);
    const login = await app.http.post("/api/v1/auth/login").send({ email: "esi@example.com", password: "correct horse battery" });
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };
    const token = /token=([\w-]+)/.exec(app.outbox.lastTo("esi@example.com")?.text ?? "")?.[1];
    expect(token).toBeDefined();

    expect((await app.http.get("/api/v1/me").set(auth)).body.verified).toBe(false);
    await app.http.post("/api/v1/auth/verify-email").send({ token }).expect(200);

    expect((await app.http.get("/api/v1/me").set(auth)).body.verified).toBe(true);
  });

  it("refuses visitors without a valid access token", async () => {
    const app = createTestApp();

    for (const headers of [{}, { Authorization: "Bearer not-a-token" }]) {
      const response = await app.http.get("/api/v1/me").set(headers);
      expect(response.status).toBe(401);
      expect(response.body.code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("updating your profile", () => {
  it("changes your names and phone, and the change is kept", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });

    const response = await updateProfile(app, ama, { firstName: " Akosua ", lastName: "Boateng", phone: "024 123 4567" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      email: "ama@example.com",
      firstName: "Akosua",
      lastName: "Boateng",
      phone: "+233241234567",
      verified: true,
    });
    expect((await getProfile(app, ama)).body).toEqual(response.body);
  });

  it("leaves out fields unchanged, and clears the phone with an empty value or null", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah" });

    expect((await updateProfile(app, ama, { phone: "0241234567" }).expect(200)).body).toMatchObject({
      firstName: "Ama",
      lastName: "Mensah",
      phone: "+233241234567",
    });
    expect((await updateProfile(app, ama, { lastName: "Asante" }).expect(200)).body).toMatchObject({
      firstName: "Ama",
      lastName: "Asante",
      phone: "+233241234567",
    });
    expect((await updateProfile(app, ama, { phone: "  " }).expect(200)).body.phone).toBeNull();
    await updateProfile(app, ama, { phone: "0241234567" }).expect(200);
    expect((await updateProfile(app, ama, { phone: null }).expect(200)).body.phone).toBeNull();
  });

  it.each([
    ["024 123 4567", "+233241234567"],
    ["0201234567", "+233201234567"],
    ["055-123-4567", "+233551234567"],
    ["+233 24 123 4567", "+233241234567"],
    ["+233 (0) 24 123 4567", "+233241234567"],
    ["00233501234567", "+233501234567"],
    ["233302123456", "+233302123456"],
  ])("accepts the Ghana number %s, stored as %s", async (phone, stored) => {
    const app = createTestApp();
    const ama = await signIn(app);

    const { body } = await updateProfile(app, ama, { phone }).expect(200);

    expect(body.phone).toBe(stored);
  });

  it.each([
    ["too short", "024123456"],
    ["too long", "02412345678"],
    ["not a Ghana number", "+44 20 7946 0958"],
    ["an unknown prefix", "0141234567"],
    ["letters", "024 ABC 4567"],
  ])("rejects a phone number that is %s", async (_reason, phone) => {
    const app = createTestApp();
    const ama = await signIn(app);
    await updateProfile(app, ama, { phone: "0241234567" }).expect(200);

    const response = await updateProfile(app, ama, { phone });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: "VALIDATION_FAILED",
      details: [{ path: "phone", message: "Enter a Ghana phone number, e.g. 024 123 4567" }],
    });
    expect((await getProfile(app, ama)).body.phone).toBe("+233241234567");
  });

  it("rejects empty and overlong names", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah" });

    const response = await updateProfile(app, ama, { firstName: "   ", lastName: "x".repeat(101) });

    expect(response.status).toBe(400);
    expect(response.body.details).toEqual([
      expect.objectContaining({ path: "firstName", message: "Enter your first name" }),
      expect.objectContaining({ path: "lastName", message: "Use at most 100 characters for your last name" }),
    ]);
    expect((await getProfile(app, ama)).body).toMatchObject({ firstName: "Ama", lastName: "Mensah" });
  });

  it("can't change the email or the role", async () => {
    const app = createTestApp();
    const ama = await signIn(app, { email: "ama@example.com" });

    for (const body of [{ email: "mallory@example.com" }, { role: "ADMIN" }, { firstName: "Akosua", role: "ADMIN" }]) {
      const response = await updateProfile(app, ama, body);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
    }

    expect((await getProfile(app, ama)).body).toMatchObject({ email: "ama@example.com", firstName: "Ama", role: "USER" });
    // The account still logs in with its original email.
    await app.http.post("/api/v1/auth/login").send({ email: "ama@example.com", password: ama.user.password }).expect(200);
  });

  it("refuses visitors without a valid access token", async () => {
    const app = createTestApp();

    const response = await app.http.patch("/api/v1/me").send({ firstName: "Mallory" });

    expect(response.status).toBe(401);
    expect(response.body.code).toBe("UNAUTHENTICATED");
  });
});
