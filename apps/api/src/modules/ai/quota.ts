import { AiErrorCode, type AiFeature, type AiQuotaExceededDetails, type MyAiUsage } from "@cardealer/contracts";
import type { Database, Transaction } from "../../db/client.ts";
import { AppError } from "../../http/errors.ts";
import type { AiEffort } from "../../ports/ai-client.ts";
import { AI_DAILY_QUOTAS, currentPlan, PLAN_NAMES, PLANS, UPGRADE_PATH } from "../plans/plans.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Quotas run per UTC day, which is also the local day in Ghana (GMT all year, no daylight saving). */
const startOfDay = (now: Date) => new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
const nextMidnight = (now: Date) => new Date(startOfDay(now).getTime() + DAY_MS);

/** AI requests the user made today that count against the quota: all but those that failed (AI unavailable). */
function usedToday(db: Database | Transaction, userId: string, now: Date): Promise<number> {
  return db.aiCall.count({ where: { userId, startedAt: { gte: startOfDay(now) }, outcome: { not: "FAILED" } } });
}

export async function myAiUsage(db: Database, userId: string, now: Date): Promise<MyAiUsage> {
  const [{ plan }, used] = await Promise.all([currentPlan(db, userId, now), usedToday(db, userId, now)]);
  const dailyLimit = AI_DAILY_QUOTAS[plan];
  return {
    plan,
    dailyLimit,
    usedToday: used,
    remainingToday: Math.max(0, dailyLimit - used),
    resetsAt: nextMidnight(now).toISOString(),
  };
}

/**
 * Takes one request from the user's daily quota by recording the call as PENDING, or throws 429
 * AI_QUOTA_EXCEEDED. Locks the user's row so concurrent requests can't both take the last one.
 */
export function reserveAiCall(
  db: Database,
  call: { userId: string; feature: AiFeature; effort: AiEffort },
  now: Date,
): Promise<{ id: string }> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${call.userId}::uuid FOR UPDATE`;
    const { plan } = await currentPlan(tx, call.userId, now);
    const limit = AI_DAILY_QUOTAS[plan];
    const used = await usedToday(tx, call.userId, now);
    if (used >= limit) throw quotaExceeded({ plan, limit, used, now });
    return tx.aiCall.create({ data: { ...call, startedAt: now }, select: { id: true } });
  });
}

function quotaExceeded({ plan, limit, used, now }: { plan: AiQuotaExceededDetails["plan"]; limit: number; used: number; now: Date }) {
  const resetsAt = nextMidnight(now);
  const upgradeTo = PLANS.filter((other) => AI_DAILY_QUOTAS[other] > limit);
  const options = upgradeTo.map((other) => `${PLAN_NAMES[other]} (${AI_DAILY_QUOTAS[other]} a day)`);
  const message =
    `You have used all ${limit} AI requests your ${PLAN_NAMES[plan]} Plan gives you today. ` +
    "They reset at midnight (Ghana time)." +
    (options.length > 0 ? ` Upgrade to ${options.join(" or ")} on the Billing page for more.` : "");
  const details: AiQuotaExceededDetails = {
    plan,
    limit,
    used,
    resetsAt: resetsAt.toISOString(),
    upgradeTo,
    upgradePath: UPGRADE_PATH,
  };
  const error = new AppError(429, AiErrorCode.QuotaExceeded, message, details);
  error.headers = { "Retry-After": String(Math.max(1, Math.ceil((resetsAt.getTime() - now.getTime()) / 1000))) };
  return error;
}
