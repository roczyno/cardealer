import { PlanErrorCode, type Plan, type PlanLimitReachedDetails, type PlanOffer } from "@cardealer/contracts";
import type { Config } from "../../config.ts";
import type { Database, Transaction } from "../../db/client.ts";
import type { Prisma, Subscription } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";

/** A Plan that is bought through a Subscription. */
export type PaidPlan = Exclude<Plan, "FREE">;

/** The Plan a user is on at an instant, and when its paid period ends (null on Free). */
export interface CurrentPlan {
  plan: Plan;
  endsAt: Date | null;
}

/** Cheapest first. */
export const PLANS: readonly Plan[] = ["FREE", "STANDARD", "PREMIUM"];

/** How many Auctions a Seller on each Plan may have Scheduled or Active at once; null = unlimited. */
export const AUCTION_LIMITS: Record<Plan, number | null> = { FREE: 1, STANDARD: 5, PREMIUM: null };

/** How many AI requests (all AI features together) a user on each Plan may make per day (UTC, i.e. Ghana time). */
export const AI_DAILY_QUOTAS: Record<Plan, number> = { FREE: 10, STANDARD: 50, PREMIUM: 200 };

export const PLAN_NAMES: Record<Plan, string> = { FREE: "Free", STANDARD: "Standard", PREMIUM: "Premium" };

/** Where the web app lets a user upgrade. */
export const UPGRADE_PATH = "/billing";

/**
 * What one purchase of a paid Plan costs (pesewas) and how many days of Subscription it gives, from
 * config. Checkout (#32) charges exactly this; the client never sends an amount.
 */
export function paidPlanTerms(config: Config, plan: PaidPlan): { price: number; durationDays: number } {
  const price = plan === "STANDARD" ? config.PLAN_STANDARD_PRICE_PESEWAS : config.PLAN_PREMIUM_PRICE_PESEWAS;
  return { price, durationDays: config.PLAN_DURATION_DAYS };
}

/** Every Plan as offered, cheapest first. */
export function planOffers(config: Config): PlanOffer[] {
  return PLANS.map((plan) => ({
    plan,
    auctionLimit: AUCTION_LIMITS[plan],
    ...(plan === "FREE" ? { price: null, durationDays: null } : paidPlanTerms(config, plan)),
  }));
}

/**
 * Prisma filter for a Subscription that puts its user on `plan` at `now`: its paid period has started
 * and not yet ended. Lapse is read from the clock, so nothing needs to run when a Subscription ends.
 * E.g. Featured (#33): `seller: { subscription: { is: onPlanAt("PREMIUM", now) } }`.
 */
export function onPlanAt(plan: PaidPlan, now: Date): Prisma.SubscriptionWhereInput {
  return { plan, ...inEffectAt(now) };
}

function inEffectAt(now: Date) {
  return { startsAt: { lte: now }, endsAt: { gt: now } } satisfies Prisma.SubscriptionWhereInput;
}

/** The parts of a Subscription that say which Plan it gives and when. */
export type SubscriptionPeriod = Pick<Subscription, "plan" | "startsAt" | "endsAt">;

/**
 * The Plan a loaded Subscription (or none) puts its user on at `now`: the same rule as `currentPlan`
 * and `onPlanAt`, for rows already in hand (e.g. the Seller's Subscription included with an Auction).
 */
export function planAt(subscription: SubscriptionPeriod | null, now: Date): Plan {
  if (!subscription || subscription.startsAt > now || subscription.endsAt <= now) return "FREE";
  return subscription.plan;
}

/**
 * The Plan the user is on at `now` (pass `clock.now()`): their Subscription's Plan while its paid period
 * runs, otherwise FREE (no Subscription, not started yet, or lapsed). The one place that answers
 * "which Plan is this user on?": Auction limits, Featured and AI quotas all read it.
 */
export async function currentPlan(db: Database | Transaction, userId: string, now: Date): Promise<CurrentPlan> {
  const subscription = await db.subscription.findFirst({ where: { userId, ...inEffectAt(now) } });
  return subscription ? { plan: subscription.plan, endsAt: subscription.endsAt } : { plan: "FREE", endsAt: null };
}

/** How many of the Seller's Auctions are Scheduled or Active at `now`: what the Plan limit counts. */
export function auctionsInUse(db: Database | Transaction, sellerId: string, now: Date): Promise<number> {
  return db.auction.count({ where: { sellerId, status: { in: ["SCHEDULED", "ACTIVE"] }, endsAt: { gt: now } } });
}

function describeLimit(limit: number | null): string {
  return limit === null ? "unlimited" : `${limit} at a time`;
}

function limitReached(plan: Plan, limit: number, inUse: number): AppError {
  const upgradeTo = PLANS.filter((other) => {
    const otherLimit = AUCTION_LIMITS[other];
    return otherLimit === null || otherLimit > limit;
  });
  const options = upgradeTo.map((other) => `${PLAN_NAMES[other]} (${describeLimit(AUCTION_LIMITS[other])})`);
  const message =
    `Your ${PLAN_NAMES[plan]} Plan allows ${limit} Scheduled or Active Auction${limit === 1 ? "" : "s"} at a time. ` +
    `Upgrade to ${options.join(" or ")} on the Billing page to list more.`;
  const details: PlanLimitReachedDetails = { plan, limit, inUse, upgradeTo, upgradePath: UPGRADE_PATH };
  return new AppError(403, PlanErrorCode.LimitReached, message, details);
}

/**
 * Throws PLAN_LIMIT_REACHED unless the Seller may add one more Scheduled or Active Auction at `now`.
 * Call inside the transaction that inserts the Auction: it locks the Seller's row, so two concurrent
 * creations by one Seller can't both slip under the limit.
 */
export async function assertCanAddAuction(tx: Transaction, sellerId: string, now: Date): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${sellerId}::uuid FOR UPDATE`;
  const { plan } = await currentPlan(tx, sellerId, now);
  const limit = AUCTION_LIMITS[plan];
  if (limit === null) return;
  const inUse = await auctionsInUse(tx, sellerId, now);
  if (inUse >= limit) throw limitReached(plan, limit, inUse);
}
