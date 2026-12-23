import {
  GoogleSignInRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  REFRESH_COOKIE_NAME,
  REFRESH_PATH,
  RegisterRequestSchema,
  ResendVerificationRequestSchema,
  ResetPasswordRequestSchema,
  VerifyEmailRequestSchema,
  type AcceptedResponse,
  type AvailableSignInMethods,
  type VerifyEmailResponse,
} from "@cardealer/contracts";
import { Router, type CookieOptions, type Request, type Response } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "./authenticate.ts";
import { googleSignInService } from "./google-sign-in.ts";
import { passwordService } from "./passwords.ts";
import { registrationService } from "./registration.ts";
import { sessionExpired, sessionService, type IssuedSession } from "./sessions.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Per-IP limits are generous because many people share one IP (mobile carrier NAT);
 * per-email limits stop anyone flooding one inbox.
 */
export const authRateLimits = {
  registerPerIp: { name: "register:ip", limit: 20, windowMs: HOUR },
  registerPerEmail: { name: "register:email", limit: 5, windowMs: HOUR },
  resendPerIp: { name: "resend-verification:ip", limit: 20, windowMs: HOUR },
  resendPerEmail: { name: "resend-verification:email", limit: 5, windowMs: HOUR },
  loginPerIp: { name: "login:ip", limit: 100, windowMs: HOUR },
  /** Slows password guessing against one account. */
  loginPerEmail: { name: "login:email", limit: 10, windowMs: 15 * MINUTE },
  /** Every page load and every 15 minutes of use refreshes once; this only stops floods. */
  refreshPerIp: { name: "refresh:ip", limit: 600, windowMs: HOUR },
  /** Google checks the account itself; this only stops floods of forged tokens. */
  googlePerIp: { name: "google:ip", limit: 100, windowMs: HOUR },
  forgotPasswordPerIp: { name: "forgot-password:ip", limit: 20, windowMs: HOUR },
  forgotPasswordPerEmail: { name: "forgot-password:email", limit: 5, windowMs: HOUR },
  /** Reset tokens can't be guessed; this only stops floods. */
  resetPasswordPerIp: { name: "reset-password:ip", limit: 30, windowMs: HOUR },
} satisfies Record<string, RateLimitRule>;

// Identical for every outcome, so the response never reveals whether an email is registered.
const REGISTER_ACCEPTED: AcceptedResponse = {
  message: "Check your inbox: we've sent an email to that address with what to do next.",
};
const RESEND_ACCEPTED: AcceptedResponse = {
  message: "If that address has an account waiting for verification, we've sent it a new link.",
};
const FORGOT_PASSWORD_ACCEPTED: AcceptedResponse = {
  message: "If that address has an account, we've sent it a link to reset the password. The link expires in 30 minutes.",
};

const clientIp = (req: Request) => req.ip ?? "unknown";

/** The value of one cookie from the Cookie header. */
function readCookie(req: Request, name: string): string | undefined {
  for (const pair of (req.get("cookie") ?? "").split(";")) {
    const separator = pair.indexOf("=");
    if (separator > 0 && pair.slice(0, separator).trim() === name) return decodeURIComponent(pair.slice(separator + 1).trim());
  }
  return undefined;
}

export function authRoutes(deps: Dependencies): Router {
  const router = Router();
  const limiter = createRateLimiter(deps);
  const registration = registrationService(deps);
  const sessions = sessionService(deps);
  const passwords = passwordService(deps);
  const auth = authGuards(deps);
  const googleSignIn = googleSignInService(deps);

  // The refresh token is only ever sent to the refresh endpoint, and is unreadable by scripts.
  const refreshCookie: CookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: deps.config.REFRESH_COOKIE_SAME_SITE,
    path: REFRESH_PATH,
  };
  function sendSession(res: Response, session: IssuedSession) {
    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, {
      ...refreshCookie,
      maxAge: session.refreshTokenExpiresAt.getTime() - deps.clock.now().getTime(),
    });
    res.set("Cache-Control", "no-store").json(session.body);
  }
  const clearRefreshCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE_NAME, refreshCookie);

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

  router.post("/auth/forgot-password", async (req, res) => {
    await limiter.hit(authRateLimits.forgotPasswordPerIp, clientIp(req));
    const { email } = ForgotPasswordRequestSchema.parse(req.body);
    await limiter.hit(authRateLimits.forgotPasswordPerEmail, email);
    await passwords.requestReset(email);
    res.status(202).json(FORGOT_PASSWORD_ACCEPTED);
  });

  router.post("/auth/reset-password", async (req, res) => {
    await limiter.hit(authRateLimits.resetPasswordPerIp, clientIp(req));
    const { token, password } = ResetPasswordRequestSchema.parse(req.body);
    const { userId } = await passwords.resetPassword(token, password);
    sendSession(res, await sessions.start(userId));
  });

  router.post("/auth/login", async (req, res) => {
    await limiter.hit(authRateLimits.loginPerIp, clientIp(req));
    const { email, password } = LoginRequestSchema.parse(req.body);
    await limiter.hit(authRateLimits.loginPerEmail, email);
    sendSession(res, await sessions.login(email, password));
  });

  router.get("/auth/sign-in-methods", (_req, res) => {
    const clientId = deps.config.GOOGLE_CLIENT_ID;
    res.json({ google: deps.google && clientId ? { clientId } : null } satisfies AvailableSignInMethods);
  });

  router.post("/auth/google", async (req, res) => {
    await limiter.hit(authRateLimits.googlePerIp, clientIp(req));
    const { credential } = GoogleSignInRequestSchema.parse(req.body);
    sendSession(res, await googleSignIn.signIn(credential));
  });

  router.post(REFRESH_PATH.replace("/api/v1", ""), async (req, res) => {
    await limiter.hit(authRateLimits.refreshPerIp, clientIp(req));
    const token = readCookie(req, REFRESH_COOKIE_NAME);
    try {
      if (!token) throw sessionExpired();
      sendSession(res, await sessions.refresh(token));
    } catch (error) {
      // Only a refused token clears the cookie; a transient failure must not sign the user out.
      if (error instanceof AppError && error.status === 401) clearRefreshCookie(res);
      throw error;
    }
  });

  router.post("/auth/logout", auth.requireAuth, async (req, res) => {
    await sessions.revoke(currentUser(req).sessionId, "LOGOUT");
    clearRefreshCookie(res).status(204).end();
  });

  router.post("/auth/logout-everywhere", auth.requireAuth, async (req, res) => {
    await sessions.revokeAll(currentUser(req).id, "LOGOUT_EVERYWHERE");
    clearRefreshCookie(res).status(204).end();
  });

  return router;
}
