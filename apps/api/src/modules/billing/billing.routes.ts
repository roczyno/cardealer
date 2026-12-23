import { CheckoutRequestSchema, PaymentReferenceParamsSchema, type Checkout, type PaymentList } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { billingService } from "./billing.ts";

/** Where Paystack posts webhooks. `createApp` gives this path the raw body (the signature covers its bytes). */
export const PAYSTACK_WEBHOOK_PATH = "/api/v1/billing/paystack/webhook";

export function billingRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const billing = billingService(deps);

  router.post("/billing/checkout", auth.requireVerified, async (req, res) => {
    const { plan } = CheckoutRequestSchema.parse(req.body);
    const started = await billing.checkout(currentUser(req).id, plan);
    res.status(201).json(started satisfies Checkout);
  });

  router.get("/billing/payments", auth.requireAuth, async (req, res) => {
    res.set("Cache-Control", "no-store").json({ items: await billing.list(currentUser(req).id) } satisfies PaymentList);
  });

  router.get("/billing/payments/:reference", auth.requireAuth, async (req, res) => {
    const { reference } = PaymentReferenceParamsSchema.parse(req.params);
    res.set("Cache-Control", "no-store").json(await billing.get(currentUser(req).id, reference));
  });

  router.post("/billing/payments/:reference/verify", auth.requireAuth, async (req, res) => {
    const { reference } = PaymentReferenceParamsSchema.parse(req.params);
    res.json(await billing.verify(currentUser(req).id, reference));
  });

  router.post("/billing/paystack/webhook", async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await billing.handleWebhook(raw, req.get("x-paystack-signature"));
    res.json({ received: true });
  });

  return router;
}
