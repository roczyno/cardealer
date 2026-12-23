import { CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { describeError } from "@/api/auth";
import { useOnPaymentSettled, usePayment, useVerifyPayment } from "@/api/billing";
import { formatDay, planName } from "@/components/billing/billing-format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** How often the page re-reads the Payment while Paystack's webhook is awaited. */
const POLL_MS = 2_000;
/** After this long without the webhook, the server asks Paystack itself (once). */
const VERIFY_AFTER_MS = 8_000;
/** After this long the page stops saying "confirming" and offers to check again. */
const GIVE_UP_AFTER_MS = 30_000;

/**
 * `/billing/callback?reference=`: where Paystack returns the browser. Polls the Payment until the
 * webhook settles it; if that is slow, asks the server to verify with Paystack. The Plan only ever
 * changes on the server.
 */
export function BillingCallbackPage() {
  const [params] = useSearchParams();
  const reference = params.get("reference") ?? params.get("trxref") ?? "";
  const payment = usePayment(reference, { pollMs: POLL_MS });
  const verify = useVerifyPayment(reference);
  const settled = useOnPaymentSettled();
  const [elapsed, setElapsed] = useState<"waiting" | "verify" | "slow">("waiting");
  const verified = useRef(false);
  const status = payment.data?.status;

  useEffect(() => {
    const toVerify = setTimeout(() => setElapsed("verify"), VERIFY_AFTER_MS);
    const toSlow = setTimeout(() => setElapsed("slow"), GIVE_UP_AFTER_MS);
    return () => {
      clearTimeout(toVerify);
      clearTimeout(toSlow);
    };
  }, []);

  useEffect(() => {
    if (elapsed !== "waiting" && status === "PENDING" && !verified.current) {
      verified.current = true;
      verify.mutate();
    }
  }, [elapsed, status, verify]);

  const data = payment.data;
  useEffect(() => {
    if (data && data.status !== "PENDING") settled(data);
    // Once per outcome: `settled` refreshes the Plan and history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.status]);

  return (
    <div className="mx-auto grid w-full max-w-xl gap-6 px-4 py-12 sm:py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Your payment</h1>
      {!reference ? (
        <Alert role="alert" variant="destructive">
          This page needs a payment reference. Go back to <Link to="/billing" className="font-medium underline">Billing</Link>.
        </Alert>
      ) : payment.isError ? (
        <Alert role="alert" variant="destructive">
          We couldn't find that payment. {describeError(payment.error)}
        </Alert>
      ) : !data || data.status === "PENDING" ? (
        elapsed === "slow" ? (
          <Alert role="status" className="grid gap-3">
            <p>
              Paystack hasn't confirmed this payment yet. If you paid, your Plan is applied as soon as it does; nothing more is
              needed from you.
            </p>
            <Button variant="outline" className="justify-self-start" disabled={verify.isPending} onClick={() => verify.mutate()}>
              {verify.isPending && <LoaderCircle className="animate-spin" aria-hidden />}
              Check again
            </Button>
            {verify.isError && <p className="text-destructive">{describeError(verify.error)}</p>}
          </Alert>
        ) : (
          <div className="flex items-center gap-3 text-muted-foreground" role="status">
            <LoaderCircle className="size-5 animate-spin" aria-hidden />
            Confirming your payment with Paystack…
          </div>
        )
      ) : data.status === "SUCCEEDED" ? (
        <div className="grid gap-4" role="status">
          <p className="flex items-center gap-2 text-lg font-medium">
            <CircleCheck className="size-6 text-brand-ink" aria-hidden />
            Payment received
          </p>
          <p>
            Your {planName(data.plan)} Plan is active
            {data.periodEndsAt ? ` until ${formatDay(data.periodEndsAt)}` : ""}.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="accent" asChild>
              <Link to="/sell">List a car</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to={`/billing/receipts/${encodeURIComponent(data.reference)}`}>View receipt</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link to="/billing">Back to billing</Link>
            </Button>
          </div>
        </div>
      ) : (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>The payment didn't go through. {data.failureReason}</p>
          <Button variant="outline" className="justify-self-start" asChild>
            <Link to="/billing">Back to billing</Link>
          </Button>
        </Alert>
      )}
    </div>
  );
}
