import type { Dependencies } from "../../container.ts";
import { aiBudgetAlarmTemplate } from "../../emails/templates.ts";
import { microUsdToUsd } from "./pricing.ts";

/** "YYYY-MM" of the UTC calendar month. */
const monthOf = (now: Date) => now.toISOString().slice(0, 7);
const startOfMonth = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/**
 * The monthly budget alarm. Call after recording a call's cost: once the month's AI spend reaches
 * AI_MONTHLY_BUDGET_USD it logs an error and emails every Admin, at most once per calendar month (UTC).
 * Never throws: a problem with the alarm must not fail the user's request.
 */
export async function checkMonthlyBudget({ db, clock, config, email, logger }: Dependencies): Promise<void> {
  try {
    const now = clock.now();
    const month = monthOf(now);
    const budgetMicroUsd = Math.round(config.AI_MONTHLY_BUDGET_USD * 1_000_000);
    const { _sum } = await db.aiCall.aggregate({
      _sum: { costMicroUsd: true },
      where: { startedAt: { gte: startOfMonth(now) } },
    });
    const spentMicroUsd = _sum.costMicroUsd ?? 0;
    if (spentMicroUsd < budgetMicroUsd) return;

    const raised = await db.aiBudgetAlarm.createMany({
      data: [{ month, spentMicroUsd, budgetMicroUsd, raisedAt: now }],
      skipDuplicates: true,
    });
    if (raised.count === 0) return;

    const spentUsd = microUsdToUsd(spentMicroUsd);
    const budgetUsd = config.AI_MONTHLY_BUDGET_USD;
    logger.error({ month, spentUsd, budgetUsd }, "AI monthly budget reached");
    const admins = await db.user.findMany({ where: { role: "ADMIN" }, select: { email: true, firstName: true } });
    await Promise.all(
      admins.map((admin) =>
        email.send({ to: admin.email, ...aiBudgetAlarmTemplate({ firstName: admin.firstName, month, spentUsd, budgetUsd }) }),
      ),
    );
  } catch (error) {
    logger.error({ err: error }, "AI budget check failed");
  }
}
