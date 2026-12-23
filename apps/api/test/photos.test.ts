import { describe, expect, it } from "vitest";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

const KB = 1024;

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

    expect((await put("image/jpeg", 1001)).status).toBe(403);
    expect((await put("image/png", 1000)).status).toBe(403);
    expect((await app.http.get(issued.url)).status).toBe(404);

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
