import type { MyPlan, Payment, PlanOffer } from "@cardealer/contracts";
import { Check, LoaderCircle, ReceiptText } from "lucide-react";
import { Link } from "react-router";
import { describeError } from "@/api/auth";
import { usePayments, usePlanOffers, useStartCheckout } from "@/api/billing";
import { useMyPlan } from "@/api/plans";
import { useSession } from "@/auth/session";
import {
  describeLimit,
  formatAmount,
  formatDay,
  formatDayTime,
  PLAN_ORDER,
  paymentStatusLabels,
  planName,
} from "@/components/billing/billing-format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function Loading({ label }: { label: string }) {
  return (
    <div className="grid place-items-center py-8 text-muted-foreground" role="status" aria-label={label}>
      <LoaderCircle className="size-6 animate-spin" aria-hidden />
    </div>
  );
}

/** The Plan the user is on now, when it ends, and how many Auction places are in use. */
function CurrentPlan({ plan }: { plan: MyPlan }) {
  const full = plan.auctionLimit !== null && plan.auctionsInUse >= plan.auctionLimit;
  return (
    <section aria-labelledby="current-plan" className="grid gap-3 rounded-xl border bg-card p-5">
      <h2 id="current-plan" className="text-sm font-medium text-muted-foreground">
        Current Plan
      </h2>
      <p className="text-2xl font-semibold tracking-tight">{planName(plan.plan)}</p>
      <p className="text-sm text-muted-foreground">
        {plan.endsAt ? `Paid until ${formatDay(plan.endsAt)}. After that you're back on Free.` : "Free forever. Bidding is free on every Plan."}
      </p>
      <p className={cn("text-sm", full && "font-medium text-destructive")}>
        {plan.auctionLimit === null
          ? `${plan.auctionsInUse} Scheduled or Active Auction${plan.auctionsInUse === 1 ? "" : "s"} (no limit)`
          : `${plan.auctionsInUse} of ${plan.auctionLimit} Scheduled or Active Auction${plan.auctionLimit === 1 ? "" : "s"} in use`}
      </p>
    </section>
  );
}

/** What buying `offer` would do for someone on `current`, and whether they can. */
function purchaseOption(offer: PlanOffer, current: MyPlan) {
  const name = planName(offer.plan);
  const rank = PLAN_ORDER.indexOf(offer.plan);
  const currentRank = PLAN_ORDER.indexOf(current.plan);
  if (current.plan === "FREE") return { label: `Buy ${name}`, note: `${offer.durationDays} days from today.`, disabled: false };
  if (rank === currentRank) {
    return {
      label: `Renew ${name}`,
      note: `Adds ${offer.durationDays} days to your current end date${current.endsAt ? ` (${formatDay(current.endsAt)})` : ""}.`,
      disabled: false,
    };
  }
  if (rank > currentRank) {
    return {
      label: `Upgrade to ${name}`,
      note: `Starts a new ${offer.durationDays} days today. Days left on your ${planName(current.plan)} Plan aren't refunded.`,
      disabled: false,
    };
  }
  return {
    label: `Buy ${name}`,
    note: `Available once your ${planName(current.plan)} Plan ends${current.endsAt ? ` on ${formatDay(current.endsAt)}` : ""}.`,
    disabled: true,
  };
}

function PlanCard({ offer, current }: { offer: PlanOffer; current: MyPlan }) {
  const checkout = useStartCheckout();
  const option = purchaseOption(offer, current);
  const isCurrent = offer.plan === current.plan;
  const busy = checkout.isPending || checkout.isSuccess;
  return (
    <li className={cn("grid content-start gap-3 rounded-xl border bg-card p-5", isCurrent && "border-brand-ink")} aria-label={`${planName(offer.plan)} Plan`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">{planName(offer.plan)}</h3>
        {isCurrent && <span className="text-xs font-medium text-brand-ink">Your Plan</span>}
      </div>
      <p>
        <span className="text-2xl font-semibold">{formatAmount(offer.price ?? 0)}</span>{" "}
        <span className="text-sm text-muted-foreground">for {offer.durationDays} days</span>
      </p>
      <p className="flex items-center gap-2 text-sm">
        <Check className="size-4 text-brand-ink" aria-hidden />
        {describeLimit(offer.auctionLimit)}
      </p>
      {offer.plan === "PREMIUM" && (
        <p className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-brand-ink" aria-hidden />
          Featured on the home page and in search
        </p>
      )}
      <Button variant={isCurrent ? "outline" : "accent"} disabled={option.disabled || busy} onClick={() => checkout.mutate(offer.plan as "STANDARD" | "PREMIUM")}>
        {busy && <LoaderCircle className="animate-spin" aria-hidden />}
        {option.label}
      </Button>
      <p className="text-xs text-muted-foreground">{option.note}</p>
      {checkout.isError && (
        <Alert role="alert" variant="destructive">
          {describeError(checkout.error)}
        </Alert>
      )}
    </li>
  );
}

function PaymentRow({ payment }: { payment: Payment }) {
  return (
    <tr className="border-t">
      <td className="py-2 pr-3">{formatDayTime(payment.paidAt ?? payment.createdAt)}</td>
      <td className="py-2 pr-3">{planName(payment.plan)}</td>
      <td className="py-2 pr-3">{formatAmount(payment.amount, payment.currency)}</td>
      <td className="py-2 pr-3">
        <span className={cn(payment.status === "FAILED" && "text-destructive")} title={payment.failureReason ?? undefined}>
          {paymentStatusLabels[payment.status]}
        </span>
      </td>
      <td className="py-2 text-right">
        {payment.status === "SUCCEEDED" ? (
          <Link
            to={`/billing/receipts/${encodeURIComponent(payment.reference)}`}
            className="inline-flex items-center gap-1 font-medium text-brand-ink underline-offset-4 hover:underline"
            aria-label={`Receipt for ${planName(payment.plan)}, ${formatDay(payment.paidAt ?? payment.createdAt)}`}
          >
            <ReceiptText className="size-4" aria-hidden />
            Receipt
          </Link>
        ) : payment.status === "PENDING" ? (
          <Link to={`/billing/callback?reference=${encodeURIComponent(payment.reference)}`} className="text-brand-ink underline-offset-4 hover:underline">
            Check status
          </Link>
        ) : null}
      </td>
    </tr>
  );
}

function PaymentHistory() {
  const payments = usePayments();
  return (
    <section aria-labelledby="payment-history" className="grid gap-3">
      <h2 id="payment-history" className="text-lg font-semibold">
        Payment history
      </h2>
      {payments.isPending ? (
        <Loading label="Loading your payments" />
      ) : payments.isError ? (
        <Alert role="alert" variant="destructive">
          We couldn't load your payments. {describeError(payments.error)}
        </Alert>
      ) : payments.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" aria-label="Payments">
            <thead className="text-muted-foreground">
              <tr>
                <th className="pb-2 pr-3 font-medium">Date</th>
                <th className="pb-2 pr-3 font-medium">Plan</th>
                <th className="pb-2 pr-3 font-medium">Amount</th>
                <th className="pb-2 pr-3 font-medium">Status</th>
                <th className="pb-2 font-medium">
                  <span className="sr-only">Receipt</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.data.map((payment) => (
                <PaymentRow key={payment.reference} payment={payment} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** `/billing`: the current Plan, its expiry and usage, buying or renewing a Plan, and payment history. */
export function BillingPage() {
  const session = useSession();
  const plan = useMyPlan();
  const offers = usePlanOffers();
  if (session.status !== "signed-in") return null;
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-8 px-4 py-12 sm:py-16">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Plan and billing</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your Plan sets how many Auctions you can have Scheduled or Active at once. Payments go through Paystack; prices are
          one-off, for 30 days, with no automatic renewal.
        </p>
      </div>
      {plan.isPending || offers.isPending ? (
        <Loading label="Loading your Plan" />
      ) : plan.isError || offers.isError ? (
        <Alert role="alert" variant="destructive">
          We couldn't load your Plan. {describeError(plan.error ?? offers.error)}
        </Alert>
      ) : (
        <>
          <CurrentPlan plan={plan.data} />
          {!session.user.verified && (
            <Alert role="note">Verify your email address before buying a Plan: only Verified Users can sell.</Alert>
          )}
          <section aria-labelledby="buy-plan" className="grid gap-3">
            <h2 id="buy-plan" className="text-lg font-semibold">
              Buy or renew a Plan
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {offers.data
                .filter((offer) => offer.plan !== "FREE")
                .map((offer) => (
                  <PlanCard key={offer.plan} offer={offer} current={plan.data} />
                ))}
            </ul>
          </section>
        </>
      )}
      <PaymentHistory />
    </div>
  );
}
