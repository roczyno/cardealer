import { describe, expect, it } from "vitest";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type App = ReturnType<typeof createTestApp>;
type User = Awaited<ReturnType<typeof signIn>>;

/**
 * Asks a question through the test-only probe route, which runs a call through the AI platform like any
 * AI feature does. Its output schema is `{ answer: string, confidence: number from 0 to 1 }`.
 */
const ask = (app: App, user: User, body: Record<string, unknown> = {}) =>
  app.http
    .post("/api/v1/__test__/ai/probe")
    .set(user.auth)
    .send({ feature: "ASK_ABOUT_CAR", question: "Does it have air conditioning?", ...body });

/** The structured log line written for each AI call. */
const aiCallLogs = (app: App) => app.logs.lines.filter((line) => line.msg === "ai call");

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

describe("Calling AI through the platform", () => {
  it("returns the model's reply once it matches the feature's output schema, and logs the call's usage", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.ai.replyWith({ answer: "Yes, it has working air conditioning.", confidence: 0.9 });

    const response = await ask(app, ama);

    expect(response.status).toBe(200);
    expect(response.body.output).toEqual({ answer: "Yes, it has working air conditioning.", confidence: 0.9 });
    expect(aiCallLogs(app)).toEqual([
      expect.objectContaining({
        userId: ama.user.id,
        feature: "ASK_ABOUT_CAR",
        outcome: "SUCCEEDED",
        model: "claude-opus-5-5",
        effort: "medium",
        inputTokens: 1_000,
        outputTokens: 200,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        // 1,000 input tokens at $4/M + 200 output tokens at $20/M
        costUsd: 0.008,
        latencyMs: expect.any(Number),
      }),
    ]);
  });

  it("sends the feature's fixed system prompt, effort and output schema to the model", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.ai.replyWith({ answer: "SUV", confidence: 1 }).replyWith({ answer: "Toyota", confidence: 1 });

    await ask(app, ama, { feature: "NATURAL_LANGUAGE_SEARCH" });
    const search = app.ai.lastRequest;
    await ask(app, ama, { feature: "LISTING_ASSISTANT" });
    const listing = app.ai.lastRequest;

    expect(search).toMatchObject({ feature: "NATURAL_LANGUAGE_SEARCH", effort: "low" });
    expect(listing).toMatchObject({ feature: "LISTING_ASSISTANT", effort: "high" });
    expect(listing?.system).toContain("You answer test questions about a car.");
    expect(listing?.system).toBe(search?.system);
    expect(listing?.outputSchema.safeParse({ answer: "x", confidence: 2 }).success).toBe(false);
  });

  it("gives the model the photos it is asked about, before the text", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.ai.replyWith({ answer: "A red sedan", confidence: 0.8 });

    await ask(app, ama, {
      feature: "LISTING_ASSISTANT",
      images: [{ mediaType: "image/jpeg", data: "aGVsbG8=" }, { url: "https://photos.example.com/2.jpg" }],
    });

    expect(app.ai.lastRequest?.content.slice(0, 2)).toEqual([
      { type: "image", source: { kind: "base64", mediaType: "image/jpeg", data: "aGVsbG8=" } },
      { type: "image", source: { kind: "url", url: "https://photos.example.com/2.jpg" } },
    ]);
    expect(app.ai.lastRequest?.content.slice(2).every((block) => block.type === "text")).toBe(true);
  });

  it("streams the reply's text to a feature that asks for it", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.ai.replyWith({ answer: "A long answer about the service history of this car", confidence: 0.7 });

    const response = await ask(app, ama, { stream: true });

    expect(response.body.streamed.length).toBeGreaterThan(1);
    expect(JSON.parse(response.body.streamed.join(""))).toEqual(response.body.output);
  });
});
