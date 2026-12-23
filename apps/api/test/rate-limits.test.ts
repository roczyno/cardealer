import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { countRateLimitBuckets } from "./support/housekeeping.ts";
import { createTestApp } from "./support/test-app.ts";

const MINUTE = 60 * 1000;

describe("rate-limit housekeeping", () => {
  it("deletes buckets whose window has passed and keeps the ones still counting", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const view = () => app.http.post(`/api/v1/auctions/${auction.id}/views`);
    for (let i = 0; i < 120; i++) await view().expect(204);
    await view().expect(429);
    const before = await countRateLimitBuckets(app);

    await app.jobs.runScheduled();
    await view().expect(429);
    expect(await countRateLimitBuckets(app)).toBe(before);

    app.clock.advanceBy(MINUTE);
    await app.jobs.runScheduled();
    await app.jobs.runScheduled();

    expect(await countRateLimitBuckets(app)).toBe(before - 1);
    await view().expect(204);
  });
});
