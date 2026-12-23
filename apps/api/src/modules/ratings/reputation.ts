import type { Reputation } from "@cardealer/contracts";
import type { Database } from "../../db/client.ts";

/**
 * A user's Reputation (one query): the average and count of the Ratings they received, and their
 * Completion Rate, Completed out of resolved (Completed or Fell Through) Sales, as Seller or Winner.
 * Pending Sales don't count.
 */
export async function reputationOf(db: Pick<Database, "$queryRaw">, userId: string): Promise<Reputation> {
  const [row] = await db.$queryRaw<
    Array<{ averageRating: number | null; ratingCount: number; completedSales: number; resolvedSales: number }>
  >`
    SELECT
      (SELECT round(avg(score), 2)::float8 FROM ratings WHERE ratee_id = ${userId}::uuid) AS "averageRating",
      (SELECT count(*)::int FROM ratings WHERE ratee_id = ${userId}::uuid) AS "ratingCount",
      (SELECT count(*)::int FROM sales
        WHERE (seller_id = ${userId}::uuid OR winner_id = ${userId}::uuid) AND status = 'COMPLETED') AS "completedSales",
      (SELECT count(*)::int FROM sales
        WHERE (seller_id = ${userId}::uuid OR winner_id = ${userId}::uuid) AND status <> 'PENDING') AS "resolvedSales"`;
  const { averageRating = null, ratingCount = 0, completedSales = 0, resolvedSales = 0 } = row ?? {};
  return {
    averageRating,
    ratingCount,
    completionRate: resolvedSales === 0 ? null : Math.round((completedSales * 100) / resolvedSales),
    completedSales,
    resolvedSales,
  };
}
