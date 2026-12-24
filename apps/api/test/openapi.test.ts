import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

const committedDocument = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/openapi.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

describe("API documentation", () => {
  it("serves the OpenAPI 3.1 document generated from the contracts", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/openapi.json");

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.1.0");
    expect(Object.keys(response.body.paths)).toEqual(
      expect.arrayContaining(["/api/v1/health/live", "/api/v1/health/ready"]),
    );
    expect(response.body).toEqual(committedDocument);
  });

  it("serves an interactive docs page", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/docs/").redirects(1);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/text\/html/);
    expect(response.text).toContain("swagger-ui");
  });
});
