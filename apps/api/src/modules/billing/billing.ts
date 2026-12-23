import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  BillingErrorCode,
  CommonErrorCode,
  formatMoney,
  PLATFORM_CURRENCY,
  type PaidPlan,
  type Payment as PaymentView,
} from "@cardealer/contracts";
import { z } from "zod";
import type { Config } from "../../config.ts";
import type { Dependencies } from "../../container.ts";
import { FAKE_PAYSTACK_SECRET_KEY } from "../../adapters/payments/fake-paystack.ts";
import type { Payment } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { PaymentGatewayError, type ProviderTransaction } from "../../ports/payment-gateway.ts";
import { currentPlan, paidPlanTerms, PLAN_NAMES, planAt, PLANS, type SubscriptionPeriod } from "../plans/plans.ts";
import { scheduleSubscriptionNotices } from "./subscription-jobs.ts";

/** How many Payments the history shows. */
const PAYMENT_HISTORY_LIMIT = 100;

const DAY = 24 * 60 * 60 * 1000;

/** A date as Ghana (UTC) reads it, e.g. "31 January 2026". */
export const formatDay = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Africa/Accra" }).format(date);
/** An amount Paystack reported, which may (wrongly) be in another currency than the Platform Currency. */
const reported = (amount: number, currency: string) =>
  currency === PLATFORM_CURRENCY ? formatMoney(amount) : `${currency} ${(amount / 100).toFixed(2)}`;

export function toPaymentView(row: Payment): PaymentView {
  return {
    reference: row.reference,
    plan: row.plan as PaidPlan,
    amount: row.amount,
    // Every Payment is created in the Platform Currency (a check constraint keeps it so).
    currency: PLATFORM_CURRENCY,
    status: row.status,
    failureReason: row.failureReason,
    channel: row.channel,
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt?.toISOString() ?? null,
    periodStartsAt: row.periodStartsAt?.toISOString() ?? null,
    periodEndsAt: row.periodEndsAt?.toISOString() ?? null,
  };
}

/**
 * The key Paystack signs webhooks with: the secret key. Without one (fake Paystack on a development or
 * Playwright server), the fake's well-known key.
 */
export function paystackWebhookKey(config: Config): string {
  return config.PAYSTACK_SECRET_KEY ?? FAKE_PAYSTACK_SECRET_KEY;
}

/** Paystack's signature of a webhook body: hex HMAC SHA-512 with the secret key. */
export function paystackSignature(rawBody: Buffer | string, key: string): string {
  return createHmac("sha512", key).update(rawBody).digest("hex");
}

function signatureMatches(rawBody: Buffer, signature: string | undefined, key: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(paystackSignature(rawBody, key), "hex");
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Any Paystack event: only its name matters until it is a `charge.success`. */
const PaystackEventSchema = z.object({ event: z.string(), data: z.unknown() });

/** The parts of a `charge.success` event's data the app reads. */
const ChargeDataSchema = z.object({
  reference: z.string().min(1),
  status: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  paid_at: z.string().nullish(),
  channel: z.string().nullish(),
});

/** What a purchase does to the user's Subscription, and the days it paid for. */
interface Purchase {
  subscription: SubscriptionPeriod;
  periodStartsAt: Date;
  periodEndsAt: Date;
}

/**
 * Applies one purchase of `plan` to the user's Subscription at `now` (spec 4.2):
 * - the same Plan while it runs (renewing early) adds the days to its current end;
 * - a higher Plan, or any Plan with none running (Free or lapsed), starts a new period now, with no proration;
 * - a lower Plan while a higher one runs can't be bought at checkout; if one is paid anyway (two checkouts
 *   in flight), its days are added to the running higher Plan, so the Seller never gets less than they paid for.
 */
export function purchase(current: SubscriptionPeriod | null, plan: PaidPlan, now: Date, durationDays: number): Purchase {
  const duration = durationDays * DAY;
  if (current && planAt(current, now) !== "FREE" && PLANS.indexOf(plan) <= PLANS.indexOf(current.plan)) {
    const endsAt = new Date(current.endsAt.getTime() + duration);
    return {
      subscription: { plan: current.plan, startsAt: current.startsAt, endsAt },
      periodStartsAt: current.endsAt,
      periodEndsAt: endsAt,
    };
  }
  const endsAt = new Date(now.getTime() + duration);
  return { subscription: { plan, startsAt: now, endsAt }, periodStartsAt: now, periodEndsAt: endsAt };
}

const paymentNotFound = () => new AppError(404, BillingErrorCode.PaymentNotFound, "There is no such payment.");
const providerUnavailable = (what: string) =>
  new AppError(502, BillingErrorCode.PaymentProviderUnavailable, `Paystack could not ${what} right now. Try again in a moment.`);

/**
 * Buying Plans through Paystack (spec 4.2). Checkout records a PENDING Payment and starts the Paystack
 * transaction; the signed webhook (or, if it is late, the server's own verify call) settles it. Settling
 * is idempotent per reference and applies the Subscription only if Paystack's amount and currency match.
 */
export function billingService(deps: Dependencies) {
  const { db, clock, config, payments: gateway, logger } = deps;

  /** Starts buying `plan` for the user; returns where to send their browser. */
  async function checkout(userId: string, plan: PaidPlan): Promise<{ reference: string; authorizationUrl: string }> {
    const now = clock.now();
    const running = await currentPlan(db, userId, now);
    if (PLANS.indexOf(plan) < PLANS.indexOf(running.plan)) {
      throw new AppError(
        409,
        BillingErrorCode.DowngradeWhileActive,
        `You're on the ${PLAN_NAMES[running.plan]} Plan until ${running.endsAt ? formatDay(running.endsAt) : "it ends"}. Renew it, or buy the ` +
          `${PLAN_NAMES[plan]} Plan once it ends.`,
      );
    }
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    const { price } = paidPlanTerms(config, plan);
    const reference = `cd-${randomUUID()}`;
    await db.payment.create({
      data: { reference, userId, plan, amount: price, currency: PLATFORM_CURRENCY, createdAt: now, updatedAt: now },
    });
    try {
      const { authorizationUrl } = await gateway.startTransaction({
        reference,
        email: user.email,
        amount: price,
        currency: PLATFORM_CURRENCY,
        callbackUrl: `${config.WEB_APP_URL}/billing/callback`,
        // cancel_action: where Paystack's "Cancel payment" returns the payer.
        metadata: { userId, plan, cancel_action: `${config.WEB_APP_URL}/billing` },
      });
      return { reference, authorizationUrl };
    } catch (error) {
      if (!(error instanceof PaymentGatewayError)) throw error;
      logger.error({ err: error, reference }, "Paystack could not start a transaction");
      await db.payment.update({
        where: { reference },
        data: { status: "FAILED", failureReason: "Paystack could not start the payment." },
      });
      throw providerUnavailable("start the payment");
    }
  }

  async function ownPayment(userId: string, reference: string): Promise<Payment> {
    const payment = await db.payment.findUnique({ where: { reference } });
    if (!payment || payment.userId !== userId) throw paymentNotFound();
    return payment;
  }

  /** The user's Payment (status, and receipt details once paid). */
  async function get(userId: string, reference: string): Promise<PaymentView> {
    return toPaymentView(await ownPayment(userId, reference));
  }

  /** The user's payment history, newest first. */
  async function list(userId: string): Promise<PaymentView[]> {
    const rows = await db.payment.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAYMENT_HISTORY_LIMIT,
    });
    return rows.map(toPaymentView);
  }

  /**
   * Settles a Payment from what Paystack reports, at most once: "success" with the expected amount and
   * currency applies the Plan (even after an earlier decline marked it FAILED); a mismatch or "failed"
   * marks a PENDING one FAILED; anything else changes nothing.
   * Returns the Payment as it stands, or null if the reference is not ours.
   */
  async function settle(transaction: ProviderTransaction): Promise<Payment | null> {
    const now = clock.now();
    const matches = (payment: Payment) =>
      transaction.amount === payment.amount && transaction.currency === payment.currency;
    const outcome = await db.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM payments WHERE reference = ${transaction.reference} FOR UPDATE`;
      if (!locked) return null;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: locked.id }, include: { user: true } });
      if (payment.status === "SUCCEEDED") return { payment, applied: null };
      if (payment.status === "FAILED") {
        // The payer may retry a declined charge on the same checkout: Paystack's success still buys the
        // Plan. Nothing else reopens a Failed Payment, and a deleted account's checkout stays cancelled.
        const retriedAndPaid = transaction.status === "success" && matches(payment) && payment.user.deletedAt === null;
        if (!retriedAndPaid) return { payment, applied: null };
      }

      if (transaction.status === "failed") {
        const failed = await tx.payment.update({
          where: { id: payment.id },
          data: { status: "FAILED", failureReason: "Paystack declined the payment.", channel: transaction.channel },
        });
        return { payment: failed, applied: null };
      }
      if (transaction.status !== "success") return { payment, applied: null };

      if (!matches(payment)) {
        logger.error(
          {
            reference: payment.reference,
            expected: { amount: payment.amount, currency: payment.currency },
            charged: { amount: transaction.amount, currency: transaction.currency },
          },
          "Paystack payment did not match its Payment record",
        );
        const rejected = await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: "FAILED",
            channel: transaction.channel,
            failureReason:
              `Paystack reported ${reported(transaction.amount, transaction.currency)} instead of ` +
              `${formatMoney(payment.amount)}, so no Plan was applied. Contact support for a refund.`,
          },
        });
        return { payment: rejected, applied: null };
      }

      // Serialises purchases (and Auction creation's limit check) per user.
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${payment.userId}::uuid FOR UPDATE`;
      const current = await tx.subscription.findUnique({ where: { userId: payment.userId } });
      const plan = payment.plan as PaidPlan;
      const bought = purchase(current, plan, now, paidPlanTerms(config, plan).durationDays);
      await tx.subscription.upsert({
        where: { userId: payment.userId },
        create: { userId: payment.userId, ...bought.subscription },
        update: bought.subscription,
      });
      const paid = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "SUCCEEDED",
          failureReason: null,
          paidAt: transaction.paidAt ?? now,
          channel: transaction.channel,
          periodStartsAt: bought.periodStartsAt,
          periodEndsAt: bought.periodEndsAt,
        },
      });
      return { payment: paid, applied: { userId: payment.userId, endsAt: bought.subscription.endsAt } };
    });
    if (!outcome) return null;
    if (outcome.applied) {
      logger.info({ reference: outcome.payment.reference, plan: outcome.payment.plan }, "Plan purchase applied");
      await scheduleSubscriptionNotices(deps, outcome.applied);
    }
    return outcome.payment;
  }

  /**
   * Paystack's webhook (the source of truth). Rejects a body whose signature doesn't match; settles a
   * `charge.success`; acknowledges anything else (other events, references that aren't ours) so
   * Paystack stops retrying.
   */
  async function handleWebhook(rawBody: Buffer, signature: string | undefined): Promise<void> {
    if (!signatureMatches(rawBody, signature, paystackWebhookKey(config))) {
      logger.warn("Rejected a Paystack webhook with a bad signature");
      throw new AppError(401, BillingErrorCode.InvalidSignature, "The webhook signature is missing or wrong.");
    }
    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new AppError(400, CommonErrorCode.MalformedJson, "The webhook body is not JSON.");
    }
    const parsed = PaystackEventSchema.safeParse(body);
    if (!parsed.success) throw new AppError(400, CommonErrorCode.ValidationFailed, "The webhook body is not a Paystack event.");
    if (parsed.data.event !== "charge.success") {
      logger.info({ event: parsed.data.event }, "Ignored a Paystack webhook event");
      return;
    }
    const charge = ChargeDataSchema.safeParse(parsed.data.data);
    if (!charge.success) throw new AppError(400, CommonErrorCode.ValidationFailed, "The charge.success event has no usable data.");
    const data = charge.data;
    const settled = await settle({
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      currency: data.currency,
      paidAt: data.paid_at ? new Date(data.paid_at) : null,
      channel: data.channel ?? null,
    });
    if (!settled) logger.warn({ reference: data.reference }, "Paystack webhook for an unknown reference");
  }

  /**
   * The fallback for a late webhook: asks Paystack about the user's unpaid Payment (Pending, or Failed and
   * perhaps retried since) and settles it the same way. A Paid one is returned as it is.
   */
  async function verify(userId: string, reference: string): Promise<PaymentView> {
    const payment = await ownPayment(userId, reference);
    if (payment.status === "SUCCEEDED") return toPaymentView(payment);
    let transaction: ProviderTransaction | null;
    try {
      transaction = await gateway.fetchTransaction(reference);
    } catch (error) {
      if (!(error instanceof PaymentGatewayError)) throw error;
      logger.error({ err: error, reference }, "Paystack could not verify a transaction");
      throw providerUnavailable("check the payment");
    }
    if (!transaction) return toPaymentView(payment);
    // Settle under our reference: Paystack's answer is about the transaction we asked for.
    const settled = await settle({ ...transaction, reference });
    return toPaymentView(settled ?? payment);
  }

  return { checkout, get, list, settle, handleWebhook, verify };
}
