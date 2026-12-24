import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { R2Storage } from "../src/adapters/storage/r2-storage.ts";

// The R2 adapter talks to the outside world, so it is checked against a stand-in S3 API.

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
}

interface Reply {
  status: number;
  headers?: Record<string, string>;
  body?: Buffer;
}

let server: Server | undefined;
afterEach(() => server?.close());

async function fakeR2(reply: Reply) {
  const received: Received[] = [];
  server = createServer((req, res) => {
    received.push({ method: req.method, url: req.url, headers: req.headers });
    req.resume();
    req.on("end", () => res.writeHead(reply.status, reply.headers ?? {}).end(reply.body));
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { endpoint: `http://127.0.0.1:${port}`, received };
}

const credentials = { accessKeyId: "test-access-key", secretAccessKey: "test-secret-key", bucket: "cardealer-photos" };

describe("R2 storage", () => {
  it("presigns a PUT of exactly the given type and size, valid until the expiry", async () => {
    const storage = new R2Storage({ ...credentials, endpoint: "https://account123.r2.cloudflarestorage.com", publicUrl: "https://photos.example" });

    const upload = await storage.presignUpload({
      key: "photos/abc.jpg",
      contentType: "image/jpeg",
      size: 307_200,
      now: new Date("2026-01-01T09:00:00.000Z"),
      expiresAt: new Date("2026-01-01T09:15:00.000Z"),
    });

    const url = new URL(upload.url);
    expect(url.origin + url.pathname).toBe("https://account123.r2.cloudflarestorage.com/cardealer-photos/photos/abc.jpg");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": "test-access-key/20260101/auto/s3/aws4_request",
      "X-Amz-Date": "20260101T090000Z",
      "X-Amz-Expires": "900",
      "X-Amz-SignedHeaders": "content-length;content-type;host",
      "X-Amz-Signature": expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(upload.headers).toEqual({ "Content-Type": "image/jpeg" });
  });

  it("reads an uploaded object's type and size with a signed HEAD", async () => {
    const r2 = await fakeR2({ status: 200, headers: { "Content-Type": "image/webp", "Content-Length": "4096" } });
    const storage = new R2Storage({ ...credentials, endpoint: r2.endpoint, publicUrl: "https://photos.example" });

    expect(await storage.head("photos/abc.webp")).toEqual({ contentType: "image/webp", size: 4096 });
    expect(r2.received).toEqual([
      expect.objectContaining({
        method: "HEAD",
        url: "/cardealer-photos/photos/abc.webp",
        headers: expect.objectContaining({ authorization: expect.stringMatching(/^AWS4-HMAC-SHA256 Credential=test-access-key\//) }),
      }),
    ]);
  });

  it("reports a missing object as null", async () => {
    const r2 = await fakeR2({ status: 404 });
    const storage = new R2Storage({ ...credentials, endpoint: r2.endpoint, publicUrl: "https://photos.example" });

    expect(await storage.head("photos/missing.jpg")).toBeNull();
  });

  it("reads an object's bytes with a signed GET, null when missing", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const r2 = await fakeR2({ status: 200, headers: { "Content-Type": "image/jpeg" }, body: bytes });
    const storage = new R2Storage({ ...credentials, endpoint: r2.endpoint, publicUrl: "https://photos.example" });

    const object = await storage.read("photos/abc.jpg");

    expect(object?.contentType).toBe("image/jpeg");
    expect(Buffer.from(object?.bytes ?? [])).toEqual(bytes);
    expect(r2.received).toEqual([
      expect.objectContaining({
        method: "GET",
        url: "/cardealer-photos/photos/abc.jpg",
        headers: expect.objectContaining({ authorization: expect.stringMatching(/^AWS4-HMAC-SHA256 /) }),
      }),
    ]);
    server?.close();
    const missing = await fakeR2({ status: 404 });
    const empty = new R2Storage({ ...credentials, endpoint: missing.endpoint, publicUrl: "https://photos.example" });
    expect(await empty.read("photos/missing.jpg")).toBeNull();
  });

  it("deletes an object with a signed DELETE, and fails when R2 errors", async () => {
    const r2 = await fakeR2({ status: 204 });
    const storage = new R2Storage({ ...credentials, endpoint: r2.endpoint, publicUrl: "https://photos.example" });

    await storage.delete("photos/abc.jpg");

    expect(r2.received).toEqual([expect.objectContaining({ method: "DELETE", url: "/cardealer-photos/photos/abc.jpg" })]);
    server?.close();
    const failing = await fakeR2({ status: 500 });
    const broken = new R2Storage({ ...credentials, endpoint: failing.endpoint, publicUrl: "https://photos.example" });
    await expect(broken.delete("photos/abc.jpg")).rejects.toThrow(/500/);
  });

  it("serves photos from the bucket's public URL", () => {
    const storage = new R2Storage({ ...credentials, endpoint: "https://x.r2.cloudflarestorage.com", publicUrl: "https://photos.example/" });

    expect(storage.publicUrl("photos/abc.jpg")).toBe("https://photos.example/photos/abc.jpg");
  });
});
