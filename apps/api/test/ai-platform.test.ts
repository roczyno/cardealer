import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;

/** GET /ai/features as `{ FEATURE: available }`. */
async function availability(app: App) {
  const response = await app.http.get("/api/v1/ai/features");
  expect(response.status).toBe(200);
  return Object.fromEntries(
    (response.body.features as Array<{ feature: string; available: boolean }>).map((f) => [f.feature, f.available]),
  );
}

describe("AI feature availability", () => {
  it("lists every AI feature as available when AI is configured and every flag is on", async () => {
    const app = createTestApp();

    expect(await availability(app)).toEqual({
      LISTING_ASSISTANT: true,
      NATURAL_LANGUAGE_SEARCH: true,
      PRICE_GUIDANCE: true,
      ASK_ABOUT_CAR: true,
    });
  });

  it("reports a feature whose flag is off as unavailable, leaving the others on", async () => {
    const app = createTestApp({ env: { AI_FEATURE_PRICE_GUIDANCE: "off" } });

    expect(await availability(app)).toMatchObject({ PRICE_GUIDANCE: false, LISTING_ASSISTANT: true });
  });

  it("reports every feature as unavailable when no AI client is configured", async () => {
    const app = createTestApp({ deps: { ai: null } });

    expect(Object.values(await availability(app))).toEqual([false, false, false, false]);
  });
});
