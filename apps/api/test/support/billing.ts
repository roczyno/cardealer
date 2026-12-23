import { createHmac } from "node:crypto";
import type { PaystackChargeEvent } from "../../src/adapters/payments/fake-paystack.ts";
import { TEST_PAYSTACK_SECRET_KEY, type createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = { auth: Record<string, string> };

/** Paystack's webhook signature: the hex HMAC SHA-512 of the raw body with the secret key. */
export const paystackSignature = (body: string, secretKey = TEST_PAYSTACK_SECRET_KEY) =>
  createHmac("sha512", secretKey).update(body).digest("hex");

/** POST /billing/checkout for the user. */
export const checkout = (app: TestApp, user: Party, plan: string) =>
  app.http.post("/api/v1/billing/checkout").set(user.auth).send({ plan });

/**
 * Delivers a webhook as Paystack does: the JSON body, signed (unless `signature` says otherwise; null
 * sends none).
 */
export function deliverWebhook(app: TestApp, event: unknown, options: { signature?: string | null } = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const signature = options.signature === undefined ? paystackSignature(body) : options.signature;
  const sent = app.http.post("/api/v1/billing/paystack/webhook").set("Content-Type", "application/json");
  if (signature !== null) sent.set("x-paystack-signature", signature);
  return sent.send(body);
}

/** Starts checkout for `plan`; returns the Payment's reference. */
export async function startCheckout(app: TestApp, user: Party, plan: "STANDARD" | "PREMIUM"): Promise<string> {
  const response = await checkout(app, user, plan);
  if (response.status !== 201) throw new Error(`Checkout failed: ${response.status} ${JSON.stringify(response.body)}`);
  return response.body.reference as string;
}

/** The user buys `plan` end to end: checkout, pays on Paystack, and Paystack's webhook arrives. */
export async function buyPlan(app: TestApp, user: Party, plan: "STANDARD" | "PREMIUM"): Promise<string> {
  const reference = await startCheckout(app, user, plan);
  const event: PaystackChargeEvent = app.paystack.pay(reference);
  const delivered = await deliverWebhook(app, event);
  if (delivered.status !== 200) throw new Error(`Webhook failed: ${delivered.status} ${JSON.stringify(delivered.body)}`);
  return reference;
}
