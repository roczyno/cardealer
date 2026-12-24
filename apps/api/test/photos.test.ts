import { describe, expect, it } from "vitest";
import { auctionInput } from "./support/auctions.ts";
import { uploadPhoto, uploadPhotos } from "./support/photos.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

const KB = 1024;
const HOUR = 60 * 60 * 1000;

type App = ReturnType<typeof createTestApp>;
type Seller = Awaited<ReturnType<typeof signIn>>;

/** POST /auctions with a valid body and these photo ids. */
const createWith = (app: App, seller: Seller, photoIds: unknown) =>
  app.http
    .post("/api/v1/auctions")
    .set(seller.auth)
    .send({ ...auctionInput(app), photoIds });

/** The 400 a create-Auction request gets for a problem with the photo at `index`. */
const photoProblem = (index: number, message: string) => ({
  code: "VALIDATION_FAILED",
  details: [{ path: `photoIds.${index}`, message, code: "custom" }],
});

describe("uploading a photo", () => {
  it("issues a presigned URL the browser PUTs the photo to, after which the photo can be viewed", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const issued = await app.http
      .post("/api/v1/photo-uploads")
      .set(ama.auth)
      .send({ contentType: "image/jpeg", size: 300 * KB });

    expect(issued.status).toBe(201);
    expect(issued.body).toEqual({
      id: expect.any(String),
      uploadUrl: expect.any(String),
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      expiresAt: "2026-01-01T09:15:00.000Z",
      url: expect.any(String),
    });

    const bytes = Buffer.alloc(300 * KB, 7);
    const put = await app.http.put(issued.body.uploadUrl).set(issued.body.headers).send(bytes);
    expect(put.status).toBe(200);

    const viewed = await app.http.get(issued.body.url).buffer(true);
    expect(viewed.status).toBe(200);
    expect(viewed.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.compare(viewed.body as Buffer, bytes)).toBe(0);
  });

  it("accepts JPEG, PNG and WebP photos of up to 5 MB, and refuses other types and sizes", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const ask = (body: object) => app.http.post("/api/v1/photo-uploads").set(ama.auth).send(body);

    for (const contentType of ["image/jpeg", "image/png", "image/webp"]) {
      expect((await ask({ contentType, size: 5 * 1024 * KB })).status).toBe(201);
    }

    const refusals = [
      [{ contentType: "image/gif", size: 1000 }, "contentType", "Upload a JPEG, PNG or WebP image"],
      [{ contentType: "application/pdf", size: 1000 }, "contentType", "Upload a JPEG, PNG or WebP image"],
      [{ contentType: "image/jpeg", size: 5 * 1024 * KB + 1 }, "size", "Upload a photo of at most 5 MB"],
      [{ contentType: "image/jpeg", size: 0 }, "size", "The photo is empty"],
    ] as const;
    for (const [body, path, message] of refusals) {
      const response = await ask(body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: "VALIDATION_FAILED",
        details: [expect.objectContaining({ path, message })],
      });
    }
  });

  it("is only for Verified Users", async () => {
    const app = createTestApp();
    const kofi = await signIn(app, { verified: false });
    const body = { contentType: "image/jpeg", size: 1000 };

    expect((await app.http.post("/api/v1/photo-uploads").send(body)).status).toBe(401);
    const unverified = await app.http.post("/api/v1/photo-uploads").set(kofi.auth).send(body);
    expect(unverified.status).toBe(403);
    expect(unverified.body.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("refuses an upload of another size or type than was signed, or after the URL expires", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const issued = (
      await app.http.post("/api/v1/photo-uploads").set(ama.auth).send({ contentType: "image/jpeg", size: 1000 }).expect(201)
    ).body;
    const put = (contentType: string, size: number) =>
      app.http.put(issued.uploadUrl).set("Content-Type", contentType).send(Buffer.alloc(size));

    const wrongSize = await put("image/jpeg", 1001);
    expect(wrongSize.status).toBe(403);
    expect(wrongSize.body).toEqual({ message: expect.any(String), code: "FORBIDDEN" });
    expect((await put("image/png", 1000)).status).toBe(403);
    const missing = await app.http.get(issued.url);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: expect.any(String), code: "NOT_FOUND" });

    app.clock.advanceBy(15 * 60 * 1000);
    expect((await put("image/jpeg", 1000)).status).toBe(403);
  });

  it("limits how many uploads a user can ask for in an hour", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    let auth = ama.auth;
    const ask = () => app.http.post("/api/v1/photo-uploads").set(auth).send({ contentType: "image/jpeg", size: 1000 });

    for (let i = 0; i < 100; i++) expect((await ask()).status).toBe(201);
    const limited = await ask();
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("RATE_LIMITED");

    app.clock.advanceBy(60 * 60 * 1000);
    auth = (await logInAs(app, ama.user)).auth;
    expect((await ask()).status).toBe(201);
  });
});

describe("photos of an Auction", () => {
  it("keeps the order the Seller gave, so the first photo is the cover", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const [first, second, third] = [await uploadPhoto(app, ama), await uploadPhoto(app, ama), await uploadPhoto(app, ama)];

    const created = await createWith(app, ama, [third.id, first.id, second.id]);

    expect(created.status).toBe(201);
    const expected = [third, first, second].map(({ id, url }) => ({ id, url }));
    expect(created.body.photos).toEqual(expected);
    const read = await app.http.get(`/api/v1/auctions/${created.body.id}`).expect(200);
    expect(read.body.photos).toEqual(expected);
    expect((await app.http.get(read.body.photos[0].url)).status).toBe(200);
    const browsed = await app.http.get("/api/v1/auctions").expect(200);
    expect(browsed.body.items[0].coverPhoto).toEqual(expected[0]);
  });

  it("needs 1 to 20 different photos", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const twenty = await uploadPhotos(app, ama, 20);
    const extra = await uploadPhoto(app, ama);

    const refusals = [
      [undefined, "Invalid input: expected array, received undefined"],
      [[], "Add at least one photo"],
      [[...twenty, extra.id], "Add at most 20 photos"],
      [[extra.id, extra.id], "Use each photo once"],
    ] as const;
    for (const [photoIds, message] of refusals) {
      const response = await createWith(app, ama, photoIds);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: "VALIDATION_FAILED",
        details: [expect.objectContaining({ path: "photoIds", message })],
      });
    }

    const created = await createWith(app, ama, twenty);
    expect(created.status).toBe(201);
    expect(created.body.photos.map((photo: { id: string }) => photo.id)).toEqual(twenty);
  });

  it("only takes the Seller's own uploads", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app, { email: "kofi@example.com" });
    const kofis = await uploadPhoto(app, kofi);
    const mine = await uploadPhoto(app, ama);

    const response = await createWith(app, ama, [mine.id, kofis.id]);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject(photoProblem(1, "This photo was not found or has expired. Upload it again."));
    const unknown = await createWith(app, ama, ["0193f0a0-0000-7000-8000-000000000000"]);
    expect(unknown.body).toMatchObject(photoProblem(0, "This photo was not found or has expired. Upload it again."));
  });

  it("refuses a photo that never finished uploading", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const abandoned = await uploadPhoto(app, ama, { upload: false });

    const response = await createWith(app, ama, [abandoned.id]);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject(photoProblem(0, "This photo has not finished uploading."));
  });

  it("uses each upload in one Auction only", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const [cover, shared] = await uploadPhotos(app, ama, 2);
    await createWith(app, ama, [shared]).expect(201);

    const response = await createWith(app, ama, [cover, shared]);

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject(photoProblem(1, "This photo is already used in another Auction."));
  });

  it("lets two Auctions race for one upload, and gives it to exactly one", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM"); // no Plan limit in the way
    const [shared] = await uploadPhotos(app, ama, 1);

    const responses = await Promise.all(Array.from({ length: 5 }, () => createWith(app, ama, [shared])));

    expect(responses.map((response) => response.status).sort()).toEqual([201, 400, 400, 400, 400]);
    const winner = responses.find((response) => response.status === 201);
    expect(winner?.body.photos).toEqual([expect.objectContaining({ id: shared })]);
  });

  it("refuses uploads not used within 24 hours", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const [stale] = await uploadPhotos(app, ama, 1);
    app.clock.advanceBy(24 * HOUR - 1);
    const seller = await logInAs(app, ama.user);
    const [fresh] = await uploadPhotos(app, seller, 1);

    expect((await createWith(app, seller, [fresh])).status).toBe(201);
    app.clock.advanceBy(1);
    const response = await createWith(app, seller, [stale]);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject(photoProblem(0, "This photo was not found or has expired. Upload it again."));
  });
});

describe("removing orphaned uploads", () => {
  const runCleanup = async (app: App) =>
    (await app.http.post("/api/v1/__test__/jobs/remove-orphaned-photos").expect(200)).body as { removed: number };
  const viewable = async (app: App, url: string) => (await app.http.get(url)).status === 200;

  it("removes uploads never used in an Auction once they are 24 hours old, and keeps the rest", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const used = await uploadPhoto(app, ama);
    const orphan = await uploadPhoto(app, ama);
    const abandoned = await uploadPhoto(app, ama, { upload: false });
    await createWith(app, ama, [used.id]).expect(201);
    app.clock.advanceBy(HOUR);
    const seller = await logInAs(app, ama.user);
    const recent = await uploadPhoto(app, seller);

    app.clock.advanceBy(23 * HOUR - 1);
    expect(await runCleanup(app)).toEqual({ removed: 0 });
    expect(await viewable(app, orphan.url)).toBe(true);

    app.clock.advanceBy(1);
    expect(await runCleanup(app)).toEqual({ removed: 2 });
    expect(await viewable(app, orphan.url)).toBe(false);
    expect(await viewable(app, used.url)).toBe(true);
    expect(await viewable(app, recent.url)).toBe(true);
    const later = await logInAs(app, ama.user);
    expect((await createWith(app, later, [abandoned.id])).body).toMatchObject(
      photoProblem(0, "This photo was not found or has expired. Upload it again."),
    );

    app.clock.advanceBy(HOUR);
    expect(await runCleanup(app)).toEqual({ removed: 1 });
    expect(await viewable(app, recent.url)).toBe(false);
    expect(await viewable(app, used.url)).toBe(true);
  });

  it("changes nothing when run again", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await uploadPhotos(app, ama, 3);
    app.clock.advanceBy(24 * HOUR);

    expect(await runCleanup(app)).toEqual({ removed: 3 });
    expect(await runCleanup(app)).toEqual({ removed: 0 });
  });

  it("removes the photos of a deleted Auction", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const photo = await uploadPhoto(app, ama);
    const created = await createWith(app, ama, [photo.id]).expect(201);
    await app.http.delete(`/api/v1/auctions/${created.body.id}`).set(ama.auth).expect(204);

    app.clock.advanceBy(24 * HOUR);
    expect(await runCleanup(app)).toEqual({ removed: 1 });
    expect(await viewable(app, photo.url)).toBe(false);
  });

  it("runs as an hourly scheduled job", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const orphan = await uploadPhoto(app, ama);
    app.clock.advanceBy(24 * HOUR);

    await app.jobs.runScheduled();

    expect(await viewable(app, orphan.url)).toBe(false);
    expect(app.logs.lines).toContainEqual(expect.objectContaining({ msg: "Removed orphaned photo uploads", removed: 1 }));
  });
});
