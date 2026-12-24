import { afterEach, describe, expect, it } from "vitest";
import { createDatabaseClient, type Database } from "../src/db/client.ts";
import { createTestApp } from "./support/test-app.ts";

describe("health", () => {
  it("reports the API as live", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/health/live");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("reports ready when the database is reachable", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/health/ready");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", checks: { database: "ok" } });
  });

  describe("when the database is unreachable", () => {
    let unreachable: Database;
    afterEach(() => unreachable.$disconnect());

    it("reports not ready with 503 in the error shape", async () => {
      unreachable = createDatabaseClient("postgresql://nobody:wrong@127.0.0.1:1/nowhere");
      const { http } = createTestApp({ deps: { db: unreachable } });

      const response = await http.get("/api/v1/health/ready");

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        message: "The API is not ready to serve traffic",
        code: "NOT_READY",
        details: { checks: { database: "unavailable" } },
      });
    });
  });
});
