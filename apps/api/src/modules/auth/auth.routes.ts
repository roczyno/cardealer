import {
  RegisterRequestSchema,
  ResendVerificationRequestSchema,
  VerifyEmailRequestSchema,
  type AcceptedResponse,
  type VerifyEmailResponse,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { registrationService } from "./registration.ts";

const HOUR = 60 * 60 * 1000;

/**
 * Per-IP limits are generous because many people share one IP (mobile carrier NAT);
 * per-email limits stop anyone flooding one inbox.
 */
export const authRateLimits = {
  registerPerIp: { name: "register:ip", limit: 20, windowMs: HOUR },
  registerPerEmail: { name: "register:email", limit: 5, windowMs: HOUR },
  resendPerIp: { name: "resend-verification:ip", limit: 20, windowMs: HOUR },
  resendPerEmail: { name: "resend-verification:email", limit: 5, windowMs: HOUR },
} satisfies Record<string, RateLimitRule>;

// Identical for every outcome, so the response never reveals whether an email is registered.
const REGISTER_ACCEPTED: AcceptedResponse = {
  message: "Check your inbox: we've sent an email to that address with what to do next.",
};
const RESEND_ACCEPTED: AcceptedResponse = {
  message: "If that address has an account waiting for verification, we've sent it a new link.",
};

const clientIp = (req: Request) => req.ip ?? "unknown";

export function authRoutes(deps: Dependencies): Router {
  const router = Router();
  const limiter = createRateLimiter(deps);
  const registration = registrationService(deps);

  router.post("/auth/register", async (req, res) => {
    await limiter.hit(authRateLimits.registerPerIp, clientIp(req));
    const input = RegisterRequestSchema.parse(req.body);
    await limiter.hit(authRateLimits.registerPerEmail, input.email);
    await registration.register(input);
    res.status(202).json(REGISTER_ACCEPTED);
  });

  router.post("/auth/verify-email", async (req, res) => {
    const { token } = VerifyEmailRequestSchema.parse(req.body);
    const { email } = await registration.verifyEmail(token);
    res.json({ status: "verified", email } satisfies VerifyEmailResponse);
  });

  router.post("/auth/resend-verification", async (req, res) => {
    await limiter.hit(authRateLimits.resendPerIp, clientIp(req));
    const { email } = ResendVerificationRequestSchema.parse(req.body);
    await limiter.hit(authRateLimits.resendPerEmail, email);
    await registration.resendVerification(email);
    res.status(202).json(RESEND_ACCEPTED);
  });

  return router;
}
