import { LoaderCircle, Printer } from "lucide-react";
import { Link, useParams } from "react-router";
import { describeError } from "@/api/auth";
import { usePayment } from "@/api/billing";
import { useSession } from "@/auth/session";
import { describeChannel, formatAmount, formatDay, formatDayTime, planName } from "@/components/billing/billing-format";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** `/billing/receipts/:reference`: the receipt of a paid Plan purchase, printable. */
export function ReceiptPage() {
  const { reference = "" } = useParams();
  const session = useSession();
  const payment = usePayment(reference);
  if (session.status !== "signed-in") return null;
  const data = payment.data;
  return (
    <div className="mx-auto grid w-full max-w-xl gap-6 px-4 py-12 sm:py-16">
      {payment.isPending ? (
        <div className="grid place-items-center py-8 text-muted-foreground" role="status" aria-label="Loading the receipt">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : payment.isError ? (
        <Alert role="alert" variant="destructive">
          We couldn't load this receipt. {describeError(payment.error)}
        </Alert>
      ) : !data || data.status !== "SUCCEEDED" ? (
        <Alert role="alert">
          There's no receipt for this payment: it hasn't been paid. <Link to="/billing" className="font-medium underline">Back to billing</Link>
        </Alert>
      ) : (
        <article className="grid gap-5 rounded-xl border bg-card p-6" aria-labelledby="receipt-title">
          <header className="flex items-start justify-between gap-4">
            <div>
              <h1 id="receipt-title" className="text-2xl font-semibold tracking-tight">
                Receipt
              </h1>
              <p className="text-sm text-muted-foreground">CarDealer · {data.reference}</p>
            </div>
            <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>
              <Printer aria-hidden />
              Print
            </Button>
          </header>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Billed to</dt>
            <dd>
              {session.user.firstName} {session.user.lastName}, {session.user.email}
            </dd>
            <dt className="text-muted-foreground">Item</dt>
            <dd>{planName(data.plan)} Plan</dd>
            {data.periodStartsAt && data.periodEndsAt && (
              <>
                <dt className="text-muted-foreground">Period</dt>
                <dd>
                  {formatDay(data.periodStartsAt)} to {formatDay(data.periodEndsAt)}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Paid</dt>
            <dd>{data.paidAt ? formatDayTime(data.paidAt) : "—"}</dd>
            {describeChannel(data.channel) && (
              <>
                <dt className="text-muted-foreground">Method</dt>
                <dd>{describeChannel(data.channel)} via Paystack</dd>
              </>
            )}
            <dt className="font-medium">Total</dt>
            <dd className="font-semibold">{formatAmount(data.amount, data.currency)}</dd>
          </dl>
          <Link to="/billing" className="text-sm text-brand-ink underline-offset-4 hover:underline print:hidden">
            Back to billing
          </Link>
        </article>
      )}
    </div>
  );
}
