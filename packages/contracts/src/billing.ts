import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { CommonErrorCode, ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { PesewasSchema, PlatformCurrencySchema } from "./money.ts";
import { PlanSchema } from "./plans.ts";
import { bearerSecurity, protectedResponses, verifiedOnlyResponses } from "./sessions.ts";

// Billing (spec 4.2): Sellers buy or renew a paid Plan through Paystack. Checkout starts a Paystack
// transaction on the server for the configured price; the Paystack webhook (signed) is the source of
// truth, and only it (or the server's own verify call to Paystack) turns a Payment into a Subscription.

/** Billing error codes. */
export const BillingErrorCode = {
  /** 404: no Payment with that reference belongs to you. */
  PaymentNotFound: "PAYMENT_NOT_FOUND",
  /** 409: you can't buy a lower Plan while a higher one is running; buy it once that ends. */
  DowngradeWhileActive: "PLAN_DOWNGRADE_WHILE_ACTIVE",
  /** 502: Paystack could not start or check the payment; try again. */
  PaymentProviderUnavailable: "PAYMENT_PROVIDER_UNAVAILABLE",
  /** 401: the webhook's x-paystack-signature is missing or does not match its body. */
  InvalidSignature: "PAYSTACK_SIGNATURE_INVALID",
} as const;
export type BillingErrorCode = (typeof BillingErrorCode)[keyof typeof BillingErrorCode];

/** A Plan that can be bought. */
export const PaidPlanSchema = PlanSchema.exclude(["FREE"]).meta({ id: "PaidPlan" });
export type PaidPlan = z.infer<typeof PaidPlanSchema>;

export const CheckoutRequestSchema = z
  .object({ plan: PaidPlanSchema })
  .strict()
  .meta({ id: "CheckoutRequest", description: "Only the Plan: its price is set on the server" });
export type CheckoutRequest = z.infer<typeof CheckoutRequestSchema>;

export const CheckoutSchema = z
  .object({
    reference: z.string().meta({ description: "The Payment's reference (also Paystack's)", example: "cd_0196e5a0c1d24c7e9a0b" }),
    authorizationUrl: z.url().meta({ description: "Paystack's checkout page: send the browser here" }),
  })
  .meta({ id: "Checkout" });
export type Checkout = z.infer<typeof CheckoutSchema>;

export const PaymentStatusSchema = z.enum(["PENDING", "SUCCEEDED", "FAILED"]).meta({
  id: "PaymentStatus",
  description:
    "PENDING: waiting for Paystack. SUCCEEDED: paid and verified; the Plan was applied. FAILED: not paid, or " +
    "Paystack's amount or currency did not match (no Plan applied). A declined Payment the payer then retries on " +
    "the same checkout still becomes SUCCEEDED when Paystack confirms it.",
});
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

/** One purchase of a paid Plan; a SUCCEEDED one is also its receipt. */
export const PaymentSchema = z
  .object({
    reference: z.string(),
    plan: PaidPlanSchema,
    amount: PesewasSchema.meta({ description: "In pesewas, set on the server", example: 15_000 }),
    currency: PlatformCurrencySchema,
    status: PaymentStatusSchema,
    failureReason: z.string().nullable().meta({ description: "Why a FAILED payment failed" }),
    channel: z.string().nullable().meta({ description: "How it was paid, from Paystack (e.g. card, mobile_money)" }),
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
    periodStartsAt: z.iso.datetime().nullable().meta({
      description: "Start of the days this purchase paid for (a renewal starts where the previous period ended)",
    }),
    periodEndsAt: z.iso.datetime().nullable().meta({ description: "End of the days this purchase paid for" }),
  })
  .meta({ id: "Payment" });
export type Payment = z.infer<typeof PaymentSchema>;

export const PaymentListSchema = z
  .object({ items: z.array(PaymentSchema).meta({ description: "Your Payments, newest first (at most 100)" }) })
  .meta({ id: "PaymentList" });
export type PaymentList = z.infer<typeof PaymentListSchema>;

export const PaymentReferenceParamsSchema = z.object({ reference: z.string().min(1).max(100) });

/** What the webhook answers Paystack (any 200 stops its retries). */
export const WebhookAckSchema = z.object({ received: z.literal(true) }).meta({ id: "WebhookAck" });

export function registerBillingPaths(registry: OpenAPIRegistry) {
  const paymentNotFound = { 404: jsonContent(ErrorResponseSchema, `${BillingErrorCode.PaymentNotFound}: not one of yours`) };
  const providerDown = {
    502: jsonContent(ErrorResponseSchema, `${BillingErrorCode.PaymentProviderUnavailable}: Paystack did not answer; try again`),
  };

  registry.registerPath({
    method: "post",
    path: "/api/v1/billing/checkout",
    operationId: "startCheckout",
    tags: ["Billing"],
    summary: "Start buying a Plan",
    description:
      "Starts a Paystack transaction for the Plan's configured price and records a PENDING Payment. Send the browser " +
      "to `authorizationUrl`; Paystack returns it to `/billing/callback?reference=...`. Buying the Plan you are on " +
      "renews it (from its current end); a higher Plan starts a new period at once, with no proration. A lower Plan " +
      "can't be bought while a higher one runs.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: CheckoutRequestSchema } } } },
    responses: {
      201: jsonContent(CheckoutSchema, "The Paystack checkout to send the browser to"),
      400: jsonContent(ErrorResponseSchema, CommonErrorCode.ValidationFailed),
      ...verifiedOnlyResponses,
      409: jsonContent(ErrorResponseSchema, `${BillingErrorCode.DowngradeWhileActive}: a higher Plan is running`),
      ...providerDown,
    },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/billing/payments",
    operationId: "listPayments",
    tags: ["Billing"],
    summary: "Your payment history",
    security: bearerSecurity,
    responses: { 200: jsonContent(PaymentListSchema, "Your Payments"), ...protectedResponses },
  });

  registry.registerPath({
    method: "get",
    path: "/api/v1/billing/payments/{reference}",
    operationId: "getPayment",
    tags: ["Billing"],
    summary: "A Payment (its status, and its receipt once paid)",
    description: "The callback page polls this until the Payment is no longer PENDING.",
    security: bearerSecurity,
    request: { params: PaymentReferenceParamsSchema },
    responses: { 200: jsonContent(PaymentSchema, "The Payment"), ...protectedResponses, ...paymentNotFound },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/billing/payments/{reference}/verify",
    operationId: "verifyPayment",
    tags: ["Billing"],
    summary: "Ask Paystack about an unpaid Payment",
    description:
      "The fallback for a late webhook: the server asks Paystack for the transaction and applies it exactly as the " +
      "webhook would (same checks, applied once). A FAILED Payment is asked about again, in case the payer retried " +
        "it. Nothing the client sends decides the outcome.",
    security: bearerSecurity,
    request: { params: PaymentReferenceParamsSchema },
    responses: {
      200: jsonContent(PaymentSchema, "The Payment after the check"),
      ...protectedResponses,
      ...paymentNotFound,
      ...providerDown,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/billing/paystack/webhook",
    operationId: "paystackWebhook",
    tags: ["Billing"],
    summary: "Paystack webhook",
    description:
      "Called by Paystack, not by the web app. The body must be signed: `x-paystack-signature` is the hex HMAC " +
      "SHA-512 of the raw body with the Paystack secret key. `charge.success` applies the Payment once per " +
      "reference, only if its amount and currency match (also after a decline marked it FAILED); a mismatch marks a " +
      "PENDING Payment FAILED. Other events are " +
      "acknowledged and ignored.",
    request: {
      headers: z.object({ "x-paystack-signature": z.string().meta({ description: "Hex HMAC SHA-512 of the raw body" }) }),
      body: { content: { "application/json": { schema: z.object({ event: z.string(), data: z.unknown() }) } } },
    },
    responses: {
      200: jsonContent(WebhookAckSchema, "Received"),
      401: jsonContent(ErrorResponseSchema, `${BillingErrorCode.InvalidSignature}: missing or wrong signature`),
    },
  });
}
