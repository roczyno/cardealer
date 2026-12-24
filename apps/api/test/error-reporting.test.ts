import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

// Sentry sits behind the ErrorReporter port; tests read what was reported from `app.errors`.
describe("error reporting", () => {
  it("reports an unexpected error tagged with the request id the response carries", async () => {
    const { http, errors } = createTestApp();

    const response = await http.get("/api/v1/__test__/error").set("X-Request-Id", "edge-proxy-1234.abc");

    expect(response.status).toBe(500);
    expect(errors.reports).toEqual([
      { error: expect.objectContaining({ message: "kaboom" }), requestId: "edge-proxy-1234.abc", message: "unhandled error" },
    ]);
  });

  it("tags each report with its own generated request id", async () => {
    const { http, errors } = createTestApp();

    const first = await http.get("/api/v1/__test__/error");
    const second = await http.get("/api/v1/__test__/error");

    expect(errors.reports.map((report) => report.requestId)).toEqual([
      first.headers["x-request-id"],
      second.headers["x-request-id"],
    ]);
  });

  it("does not report client errors", async () => {
    const { http, errors } = createTestApp();

    await http.get("/api/v1/no-such-route").expect(404);
    await http.post("/api/v1/__test__/validate").send({ name: 42 }).expect(400);
    await http.get("/api/v1/me").expect(401);

    expect(errors.reports).toEqual([]);
  });

  it("reports errors logged outside a request, without a request id", async () => {
    const { deps, errors } = createTestApp();

    deps.logger.error({ err: new Error("job exploded"), job: "sales-sweep" }, "Job failed");
    deps.logger.warn({ err: new Error("only a warning") }, "retrying");

    expect(errors.reports).toEqual([
      { error: expect.objectContaining({ message: "job exploded" }), requestId: undefined, message: "Job failed" },
    ]);
  });
});
