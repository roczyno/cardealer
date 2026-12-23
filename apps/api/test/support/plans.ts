import type { Plan } from "@cardealer/contracts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;

const DAY = 24 * 60 * 60 * 1000;

export interface SubscriptionOptions {
  /** Start of the paid period (default: now on the test clock). */
  startsAt?: Date;
  /** End of the paid period (default: 30 days after its start). */
  endsAt?: Date;
}

/**
 * Gives the user a Subscription directly, replacing any they had: the "given" for tests that just need
 * a Plan. Tests about buying one go through checkout and Paystack's webhook (`buyPlan` in billing.ts).
 *
 *     await givenSubscription(app, seller.user, "PREMIUM");                          // 30 days from now
 *     await givenSubscription(app, seller.user, "STANDARD", { endsAt: inOneHour });  // lapses in an hour
 */
export async function givenSubscription(
  app: TestApp,
  user: { id: string },
  plan: Exclude<Plan, "FREE">,
  options: SubscriptionOptions = {},
) {
  const startsAt = options.startsAt ?? app.clock.now();
  const endsAt = options.endsAt ?? new Date(startsAt.getTime() + 30 * DAY);
  const period = { plan, startsAt, endsAt };
  await app.deps.db.subscription.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...period },
    update: period,
  });
}
