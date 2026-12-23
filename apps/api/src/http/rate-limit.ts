import type { Config } from "../config.ts";
import type { Database } from "../db/client.ts";
import type { Clock } from "../ports/clock.ts";
import type { JobDefinition } from "../ports/job-queue.ts";
import { RateLimitedError } from "./errors.ts";

/** At most `limit` hits per `windowMs` for each subject (an IP, an email, ...). */
export interface RateLimitRule {
  /** Unique name, part of the bucket key, e.g. "register:ip". */
  name: string;
  limit: number;
  windowMs: number;
}

export interface RateLimiter {
  /** Counts one hit for `subject`; throws RateLimitedError (429) once the rule's limit is exceeded. */
  hit(rule: RateLimitRule, subject: string): Promise<void>;
}

/**
 * Fixed-window counters kept in Postgres, so limits hold across restarts and instances and follow
 * the injected clock. Each hit is one atomic upsert.
 */
export function createRateLimiter({ db, clock, config }: { db: Database; clock: Clock; config: Config }): RateLimiter {
  if (config.DISABLE_RATE_LIMITS) return { hit: async () => {} };
  return {
    async hit(rule, subject) {
      const now = clock.now();
      const key = `${rule.name}:${subject}`;
      const windowEnd = new Date(now.getTime() + rule.windowMs);
      const [bucket] = await db.$queryRaw<Array<{ hits: number; resetAt: Date }>>`
        INSERT INTO rate_limit_buckets (key, hits, reset_at) VALUES (${key}, 1, ${windowEnd}::timestamptz)
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE WHEN rate_limit_buckets.reset_at <= ${now}::timestamptz THEN 1 ELSE rate_limit_buckets.hits + 1 END,
          reset_at = CASE WHEN rate_limit_buckets.reset_at <= ${now}::timestamptz
            THEN EXCLUDED.reset_at ELSE rate_limit_buckets.reset_at END
        RETURNING hits, reset_at AS "resetAt"`;
      if (!bucket || bucket.hits <= rule.limit) return;
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt.getTime() - now.getTime()) / 1000));
      throw new RateLimitedError(retryAfterSeconds);
    },
  };
}

/** Deletes buckets whose window has passed; the next hit would start them afresh anyway. Idempotent. */
export async function pruneRateLimitBuckets({ db, clock }: { db: Database; clock: Clock }): Promise<number> {
  const { count } = await db.rateLimitBucket.deleteMany({ where: { resetAt: { lte: clock.now() } } });
  return count;
}

/** Hourly, at minute 23: keeps `rate_limit_buckets` from growing with every IP address and email ever limited. */
export function rateLimitJobs(deps: { db: Database; clock: Clock }): JobDefinition[] {
  return [{ name: "rate-limits.prune", cron: "23 * * * *", handler: async () => void (await pruneRateLimitBuckets(deps)) }];
}
