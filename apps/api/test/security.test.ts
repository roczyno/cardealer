import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

describe("security headers and CORS", () => {
  it("sends helmet security headers and hides the framework", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/health/live");

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["strict-transport-security"]).toBeDefined();
    expect(response.headers["content-security-policy"]).toBeDefined();
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows origins on the configured allowlist", async () => {
    const { http } = createTestApp({ env: { CORS_ORIGINS: "https://cardealer.example, https://preview.example" } });

    const response = await http.get("/api/v1/health/live").set("Origin", "https://preview.example");

    expect(response.headers["access-control-allow-origin"]).toBe("https://preview.example");
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("answers preflight requests from allowed origins", async () => {
    const { http } = createTestApp({ env: { CORS_ORIGINS: "https://cardealer.example" } });

    const response = await http
      .options("/api/v1/health/live")
      .set("Origin", "https://cardealer.example")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,authorization");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe("https://cardealer.example");
    expect(response.headers["access-control-expose-headers"]).toMatch(/X-Request-Id/i);
  });

  it("does not grant CORS to origins outside the allowlist", async () => {
    const { http } = createTestApp({ env: { CORS_ORIGINS: "https://cardealer.example" } });

    const response = await http.get("/api/v1/health/live").set("Origin", "https://evil.example");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
