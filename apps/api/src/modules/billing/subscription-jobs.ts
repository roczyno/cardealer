import type { Dependencies } from "../../container.ts";
import type { JobDefinition } from "../../ports/job-queue.ts";
import { notificationService } from "../notifications/notifications.ts";
import { planAt, type PaidPlan } from "../plans/plans.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** The expiry reminder goes out this long before a paid period ends. */
export const EXPIRY_REMINDER_BEFORE_MS = 3 * DAY;
/** The sweep still sends a lapse notice this long after a period ended (its job was lost). */
const LAPSE_NOTICE_WINDOW_MS = 7 * DAY;
const SWEEP_BATCH = 100;

/** Queue names of the Subscription jobs (ADR-0005). */
export const SubscriptionJob = {
  /** `{ userId, endsAt }` 3 days before the paid period ends: "your Plan ends on ...". */
  expiryReminder: "subscription-expiry-reminder",
  /** `{ userId, endsAt }` when the paid period ends: "your Plan has ended". */
  lapse: "subscription-lapse",
  /** Hourly and at startup: sends reminders and lapse notices whose jobs were lost. */
  sweep: "subscriptions-sweep",
} as const;

/**
 * Queues the expiry reminder and the lapse notice for a Subscription that now ends at `endsAt`. Call
 * after commit. Jobs queued for an earlier end (before a renewal or upgrade) no-op when they run.
 */
export async function scheduleSubscriptionNotices(deps: Dependencies, subscription: { userId: string; endsAt: Date }) {
  const { jobs, logger } = deps;
  const data = { userId: subscription.userId, endsAt: subscription.endsAt.toISOString() };
  try {
    await jobs.send(SubscriptionJob.expiryReminder, data, {
      runAt: new Date(subscription.endsAt.getTime() - EXPIRY_REMINDER_BEFORE_MS),
    });
    await jobs.send(SubscriptionJob.lapse, data, { runAt: subscription.endsAt });
  } catch (error) {
    // The sweep sends them anyway, just later.
    logger.error({ err: error, userId: subscription.userId }, "Could not queue the Subscription's notices");
  }
}

/**
 * The Subscription notices, sent through Notifications (in-app and email). Each re-reads the
 * Subscription: a renewal or upgrade since the job was queued moved its end, and the job no-ops.
 * Notifying is idempotent per paid period (dedupe key), so jobs, retries and the sweep can overlap.
 */
export function subscriptionNotices(deps: Dependencies) {
  const { db, clock } = deps;
  const notifications = notificationService(deps);

  async function subscriptionEnding(userId: string, endsAt: string) {
    const subscription = await db.subscription.findUnique({ where: { userId } });
    return subscription && subscription.endsAt.toISOString() === endsAt ? subscription : null;
  }

  /** "Your Plan ends on ..." while the period still runs and ends within 3 days. */
  async function remind(userId: string, endsAt: string): Promise<boolean> {
    const subscription = await subscriptionEnding(userId, endsAt);
    const now = clock.now();
    if (!subscription || planAt(subscription, now) === "FREE") return false;
    if (subscription.endsAt.getTime() - now.getTime() > EXPIRY_REMINDER_BEFORE_MS) return false;
    const sent = await notifications.notify({
      type: "PLAN_EXPIRING",
      userId,
      plan: subscription.plan as PaidPlan,
      endsAt: subscription.endsAt,
    });
    return sent !== null;
  }

  /** "Your Plan has ended" once the period is over (and nothing replaced it). */
  async function lapse(userId: string, endsAt: string): Promise<boolean> {
    const subscription = await subscriptionEnding(userId, endsAt);
    if (!subscription || subscription.endsAt > clock.now()) return false;
    const sent = await notifications.notify({
      type: "PLAN_LAPSED",
      userId,
      plan: subscription.plan as PaidPlan,
      endedAt: subscription.endsAt,
    });
    return sent !== null;
  }

  /** The safety net for lost jobs (and Subscriptions given without a purchase, e.g. by an operator). */
  async function sweep(): Promise<void> {
    const now = clock.now();
    const send = async (
      where: { endsAt: { gt: Date; lte: Date } },
      notice: (userId: string, endsAt: string) => Promise<boolean>,
    ) => {
      let sent = 0;
      let after: string | undefined;
      for (;;) {
        const due = await db.subscription.findMany({
          where: { ...where, ...(after ? { id: { gt: after } } : {}) },
          select: { id: true, userId: true, endsAt: true },
          orderBy: { id: "asc" },
          take: SWEEP_BATCH,
        });
        for (const row of due) if (await notice(row.userId, row.endsAt.toISOString())) sent += 1;
        after = due.at(-1)?.id;
        if (due.length < SWEEP_BATCH) return sent;
      }
    };
    const reminded = await send({ endsAt: { gt: now, lte: new Date(now.getTime() + EXPIRY_REMINDER_BEFORE_MS) } }, remind);
    const lapsed = await send({ endsAt: { gt: new Date(now.getTime() - LAPSE_NOTICE_WINDOW_MS), lte: now } }, lapse);
    if (reminded + lapsed > 0) deps.logger.info({ reminded, lapsed }, "Subscriptions sweep sent Plan notices");
  }

  return { remind, lapse, sweep };
}

/** The Subscription jobs, for `src/jobs.ts`. */
export function subscriptionJobs(deps: Dependencies): JobDefinition[] {
  const notices = subscriptionNotices(deps);
  return [
    {
      name: SubscriptionJob.expiryReminder,
      handler: async (data) => {
        await notices.remind(String(data.userId), String(data.endsAt));
      },
    },
    {
      name: SubscriptionJob.lapse,
      handler: async (data) => {
        await notices.lapse(String(data.userId), String(data.endsAt));
      },
    },
    { name: SubscriptionJob.sweep, handler: notices.sweep, cron: "23 * * * *", runAtStartup: true },
  ];
}
