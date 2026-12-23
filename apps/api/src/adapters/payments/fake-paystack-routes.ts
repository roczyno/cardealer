import { CommonErrorCode } from "@cardealer/contracts";
import express, { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { billingService, paystackSignature, paystackWebhookKey } from "../../modules/billing/billing.ts";
import type { FakePaystack, FakeTransaction } from "./fake-paystack.ts";

const ghs = new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" });

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

/**
 * The fake Paystack's hosted checkout page, served by the API wherever Paystack is faked (tests,
 * Playwright, local development without a secret key; never in production). "Pay" marks the transaction
 * paid and delivers Paystack's signed `charge.success` webhook to the app; "Decline" makes it fail.
 * Either way the browser goes back to the callback URL, as with Paystack.
 */
export function fakePaystackRoutes(deps: Dependencies, paystack: FakePaystack): Router {
  const router = Router();
  const billing = billingService(deps);
  const transactionOf = (reference: string): FakeTransaction => {
    const transaction = paystack.transactions.get(reference);
    if (!transaction) throw new AppError(404, CommonErrorCode.NotFound, "There is no such transaction.");
    return transaction;
  };

  router.get("/checkout/:reference", (req, res) => {
    const transaction = transactionOf(req.params.reference);
    const amount = escape(ghs.format(transaction.started.amount / 100));
    const action = escape(req.originalUrl);
    res
      .set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action *")
      .type("html")
      .send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fake Paystack checkout</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#111}
button{font:inherit;padding:.6rem 1rem;margin-right:.5rem;border-radius:.4rem;border:1px solid #999;cursor:pointer}
.pay{background:#0ba4db;color:#fff;border-color:#0ba4db}</style></head>
<body>
<main>
<h1>Fake Paystack checkout</h1>
<p>Stand-in for Paystack's payment page: no money moves.</p>
<dl><dt>Paying</dt><dd>${escape(transaction.started.email)}</dd><dt>Amount</dt><dd>${amount}</dd>
<dt>Reference</dt><dd>${escape(transaction.reference)}</dd></dl>
<form method="post" action="${action}">
<button class="pay" name="outcome" value="pay">Pay ${amount}</button>
<button name="outcome" value="decline">Decline payment</button>
</form>
</main>
</body>
</html>`);
  });

  router.post("/checkout/:reference", express.urlencoded({ extended: false }), async (req, res) => {
    const transaction = transactionOf(req.params.reference);
    const outcome = (req.body as { outcome?: string } | undefined)?.outcome;
    if (outcome === "pay") {
      const body = Buffer.from(JSON.stringify(paystack.pay(transaction.reference)));
      await billing.handleWebhook(body, paystackSignature(body, paystackWebhookKey(deps.config)));
    } else {
      paystack.decline(transaction.reference);
    }
    const callback = new URL(transaction.started.callbackUrl);
    callback.searchParams.set("trxref", transaction.reference);
    callback.searchParams.set("reference", transaction.reference);
    res.redirect(303, callback.toString());
  });

  return router;
}
