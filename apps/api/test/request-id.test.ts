import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("request ids", () => {
  it("puts a generated X-Request-Id on every response, errors included", async () => {
    const { http } = createTestApp();

    const ok = await http.get("/api/v1/health/live");
    const missing = await http.get("/api/v1/missing");

    expect(ok.headers["x-request-id"]).toMatch(UUID);
    expect(missing.headers["x-request-id"]).toMatch(UUID);
    expect(ok.headers["x-request-id"]).not.toBe(missing.headers["x-request-id"]);
  });

  it("honours a well-formed incoming X-Request-Id", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/health/live").set("X-Request-Id", "edge-proxy-1234.abc");

    expect(response.headers["x-request-id"]).toBe("edge-proxy-1234.abc");
  });

  it.each([
    ["too short", "abc"],
    ["too long", "a".repeat(129)],
    ["unsafe characters", "id with spaces<script>"],
  ])("replaces a malformed incoming X-Request-Id (%s)", async (_case, incoming) => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/health/live").set("X-Request-Id", incoming);

    expect(response.headers["x-request-id"]).toMatch(UUID);
  });

  it("logs each request with its request id", async () => {
    const { http, logs } = createTestApp();

    const response = await http.get("/api/v1/health/live");

    const line = logs.lines.find((l) => l.msg === "request completed");
    expect(line).toMatchObject({
      requestId: response.headers["x-request-id"],
      req: { method: "GET", url: "/api/v1/health/live" },
      res: { statusCode: 200 },
    });
    expect(line?.responseTimeMs).toEqual(expect.any(Number));
  });

  it("tags log lines written deeper in the request with the same request id", async () => {
    const { http, logs } = createTestApp();

    const response = await http.get("/api/v1/__test__/error").set("X-Request-Id", "trace-me-123456");

    expect(response.status).toBe(500);
    const errorLine = logs.lines.find((l) => l.msg === "unhandled error");
    expect(errorLine?.requestId).toBe("trace-me-123456");
  });

  it("redacts credentials from the logs", async () => {
    const { http, logs } = createTestApp();

    await http
      .get("/api/v1/health/live")
      .set("Authorization", "Bearer super-secret-access-token")
      .set("Cookie", "refresh_token=super-secret-refresh-token");

    const line = logs.lines.find((l) => l.msg === "request completed");
    expect(line).toMatchObject({
      req: { headers: { authorization: "[REDACTED]", cookie: "[REDACTED]" } },
    });
    expect(logs.raw).not.toContain("super-secret");
  });
});
