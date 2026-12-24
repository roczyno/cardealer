import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";

const DAY = 24 * 60 * 60 * 1000;

/**
 * How long session rows outlive their last use. A browser drops the refresh cookie when the token
 * expires, so an honest holder can't present a token after that; the grace covers clocks that are off
 * and keeps reuse detection working for tokens rotated just before they expired.
 */
export const SESSION_RETENTION_GRACE_DAYS = 7;

/**
 * Deletes session rows that can never be used again, at least SESSION_RETENTION_GRACE_DAYS after that
 * became so: session families revoked (log out, reuse, ...) that long ago, families whose every refresh
 * token expired that long ago, and refresh tokens (rotated or not) that expired that long ago. A live
 * session keeps its current token and the rotated ones still inside their lifetime, so nobody is logged
 * out and reuse of a recently rotated token still revokes the family. Idempotent.
 */
export async function pruneSessions({ db, clock }: Pick<Dependencies, "db" | "clock">) {
  const cutoff = new Date(clock.now().getTime() - SESSION_RETENTION_GRACE_DAYS * DAY);
  const families = await db.sessionFamily.deleteMany({
    where: { OR: [{ revokedAt: { lte: cutoff } }, { refreshTokens: { none: { expiresAt: { gt: cutoff } } } }] },
  });
  const refreshTokens = await db.refreshToken.deleteMany({ where: { expiresAt: { lte: cutoff } } });
  return { families: families.count, refreshTokens: refreshTokens.count };
}

/** Daily at 03:41 UTC: keeps `session_families` and `refresh_tokens` from growing with every log in and refresh. */
export function sessionJobs(deps: Pick<Dependencies, "db" | "clock" | "logger">): JobDefinition[] {
  return [
    {
      name: "sessions.prune",
      cron: "41 3 * * *",
      handler: async () => {
        const pruned = await pruneSessions(deps);
        if (pruned.families > 0 || pruned.refreshTokens > 0) deps.logger.info(pruned, "Pruned old sessions");
      },
    },
  ];
}
