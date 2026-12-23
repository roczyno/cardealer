import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { SentryErrorReporter } from "../src/adapters/error-reporter/sentry-error-reporter.ts";

// The Sentry adapter talks to the outside world, so it is checked against a stand-in Sentry ingest
// endpoint (the DSN points at it).

let server: Server | undefined;
afterAll(() => server?.close());

/** Every envelope item received, parsed. */
async function fakeSentry() {
  const items: Array<Record<string, unknown>> = [];
  const paths: string[] = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      paths.push(req.url ?? "");
      const raw = Buffer.concat(chunks);
      const text = (req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString();
      // An envelope: a header line, then (item header, item payload) line pairs.
      const lines = text.split("\n").filter(Boolean);
      for (let i = 2; i < lines.length; i += 2) items.push(JSON.parse(lines[i] ?? "{}") as Record<string, unknown>);
      res.writeHead(200).end("{}");
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { dsn: `http://publickey@127.0.0.1:${port}/42`, items, paths };
}

describe("SentryErrorReporter", () => {
  it("sends the error tagged with the request id, the release and the environment", async () => {
    const sentry = await fakeSentry();
    const reporter = new SentryErrorReporter({ dsn: sentry.dsn, release: "cardealer-api@abc123", environment: "production" });

    reporter.capture(new Error("kaboom"), { requestId: "edge-proxy-1234.abc", message: "unhandled error" });
    await reporter.flush(2000);

    expect(sentry.paths.every((path) => path.startsWith("/api/42/envelope/"))).toBe(true);
    const event = sentry.items.find((item) => "exception" in item);
    expect(event).toMatchObject({
      release: "cardealer-api@abc123",
      environment: "production",
      tags: { request_id: "edge-proxy-1234.abc" },
      extra: { log_message: "unhandled error" },
      exception: { values: [{ type: "Error", value: "kaboom" }] },
    });
  });
});
