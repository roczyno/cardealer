import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;

// Row counts for the housekeeping jobs, which delete rows no endpoint shows: the only way to see
// that they did their work. Assert behaviour through HTTP as well wherever there is some.

/** How many rate-limit buckets (`rate_limit_buckets`) are stored. */
export const countRateLimitBuckets = (app: TestApp) => app.deps.db.rateLimitBucket.count();

/** How many session families and refresh tokens are stored. */
export async function countSessionRows(app: TestApp) {
  const [families, refreshTokens] = await Promise.all([app.deps.db.sessionFamily.count(), app.deps.db.refreshToken.count()]);
  return { families, refreshTokens };
}
