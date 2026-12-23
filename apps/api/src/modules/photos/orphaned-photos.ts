import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { UPLOAD_LIFETIME_MS } from "./photos.ts";

/**
 * Removes orphaned uploads: photos not in any Auction (never used, or their Auction was deleted)
 * whose upload is at least 24 hours old, from storage and then from the database. New Auctions can't
 * take uploads that old, so nothing removed here is still wanted.
 *
 * Idempotent and safe to run concurrently or retry: each photo is removed in its own transaction that
 * deletes its row only while it is still unattached, and commits only once storage has deleted the
 * object (deleting a missing object is fine). If storage fails, the row stays for the next run.
 */
export async function removeOrphanedPhotos(
  deps: Pick<Dependencies, "db" | "clock" | "storage">,
  options: { batchSize?: number } = {},
): Promise<{ removed: number }> {
  const { db, clock, storage } = deps;
  const batchSize = options.batchSize ?? 100;
  const cutoff = new Date(clock.now().getTime() - UPLOAD_LIFETIME_MS);
  let removed = 0;
  let after: string | undefined;

  for (;;) {
    const batch = await db.photo.findMany({
      where: { auctionId: null, createdAt: { lte: cutoff }, ...(after ? { id: { gt: after } } : {}) },
      select: { id: true, key: true },
      orderBy: { id: "asc" },
      take: batchSize,
    });
    for (const photo of batch) {
      await db.$transaction(async (tx) => {
        const { count } = await tx.photo.deleteMany({ where: { id: photo.id, auctionId: null } });
        if (count === 0) return; // attached or removed meanwhile
        await storage.delete(photo.key);
        removed += 1;
      });
    }
    if (batch.length < batchSize) return { removed };
    after = batch.at(-1)?.id;
  }
}

/** Queue names of the photo jobs (ADR-0005). */
export const PhotoJob = {
  /** Hourly, at minute 17: removes orphaned uploads. */
  removeOrphaned: "photos.remove-orphaned",
} as const;

/**
 * The photo jobs, listed in `src/jobs.ts`. Tests can also run the removal through the test-only route
 * POST /api/v1/__test__/jobs/remove-orphaned-photos.
 */
export function photoJobs(deps: Dependencies): JobDefinition[] {
  return [
    {
      name: PhotoJob.removeOrphaned,
      cron: "17 * * * *",
      handler: async () => {
        const { removed } = await removeOrphanedPhotos(deps);
        if (removed > 0) deps.logger.info({ removed }, "Removed orphaned photo uploads");
      },
    },
  ];
}
