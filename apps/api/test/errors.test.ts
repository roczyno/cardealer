import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

describe("error shape", () => {
  it("answers unknown routes with 404 in the error shape", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/no-such-route");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({ message: "Route not found: GET /api/v1/no-such-route", code: "NOT_FOUND" });
  });

  it("answers routes outside /api/v1 with 404 in the error shape", async () => {
    const { http } = createTestApp();

    const response = await http.post("/somewhere-else");

    expect(response.status).toBe(404);
    expect(response.body.code).toBe("NOT_FOUND");
  });

  it("rejects a malformed JSON body with 400", async () => {
    const { http } = createTestApp();

    const response = await http
      .post("/api/v1/__test__/validate")
      .set("Content-Type", "application/json")
      .send('{"name": ');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: "The request body is not valid JSON", code: "MALFORMED_JSON" });
  });

  it("rejects an oversized body with 413", async () => {
    const { http } = createTestApp();

    const response = await http.post("/api/v1/__test__/validate").send({ name: "x".repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ message: "The request body is too large", code: "PAYLOAD_TOO_LARGE" });
  });

  it("rejects an invalid body with 400 and lists the problems", async () => {
    const { http } = createTestApp();

    const response = await http.post("/api/v1/__test__/validate").send({ name: 42 });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      message: "The request is invalid",
      code: "VALIDATION_FAILED",
      details: [{ path: "name", code: "invalid_type" }],
    });
  });

  it("hides unexpected errors behind a generic 500 and logs them", async () => {
    const { http, logs } = createTestApp();

    const response = await http.get("/api/v1/__test__/error");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ message: "Something went wrong", code: "INTERNAL_ERROR" });
    expect(JSON.stringify(response.body)).not.toContain("kaboom");
    const logged = logs.lines.find((line) => line.msg === "unhandled error");
    expect(logged).toMatchObject({ level: 50, err: { message: "kaboom" } });
  });

  it("does not expose test-only routes outside the test environment", async () => {
    const { http } = createTestApp({ env: { NODE_ENV: "development" } });

    const response = await http.get("/api/v1/__test__/error");

    expect(response.status).toBe(404);
  });
});
