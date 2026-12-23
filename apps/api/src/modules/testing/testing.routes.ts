import { CommonErrorCode } from "@cardealer/contracts";
import { Router } from "express";
import { z } from "zod";
import { RecordingEmailOutbox } from "../../adapters/email/recording-email-outbox.ts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { removeOrphanedPhotosJob } from "../photos/orphaned-photos.ts";
import { paidPlanTerms } from "../plans/plans.ts";

const ProbeBody = z.object({ name: z.string() });
const LastEmailQuery = z.object({ to: z.string().min(1) });
const SubscriptionBody = z.object({ plan: z.enum(["STANDARD", "PREMIUM"]) });

/**
 * Routes that exist only when NODE_ENV is "test", mounted at /api/v1/__test__.
 * Test-only helpers (e.g. reading the email outbox) belong here, never in the OpenAPI document.
 */
export function testingRoutes(deps: Dependencies): Router {
  const { email, db, clock, config } = deps;
  const router = Router();
  const auth = authGuards(deps);

  router.get("/error", () => {
    throw new Error("kaboom");
  });

  router.post("/validate", (req, res) => {
    res.json(ProbeBody.parse(req.body));
  });

  /** The last email sent to `?to=` (case-insensitive), so Playwright can follow links in it. */
  router.get("/emails/last", (req, res) => {
    const { to } = LastEmailQuery.parse(req.query);
    const last = email instanceof RecordingEmailOutbox ? email.lastTo(to) : undefined;
    if (!last) throw new AppError(404, CommonErrorCode.NotFound, "No email has been sent to that address");
    res.json(last);
  });

  /**
   * Puts the signed-in user on a paid Plan from now, replacing any Subscription: a stand-in for
   * buying one until Paystack checkout (#32) has a faked flow Playwright can drive.
   */
  router.post("/me/subscription", auth.requireAuth, async (req, res) => {
    const { plan } = SubscriptionBody.parse(req.body);
    const userId = currentUser(req).id;
    const startsAt = clock.now();
    const endsAt = new Date(startsAt.getTime() + paidPlanTerms(config, plan).durationDays * 24 * 60 * 60 * 1000);
    const period = { plan, startsAt, endsAt };
    await db.subscription.upsert({ where: { userId }, create: { userId, ...period }, update: period });
    res.status(204).end();
  });

  // Probes for the auth guards: each answers with the user the request is authenticated as.
  router.get("/auth/signed-in", auth.requireAuth, (req, res) => void res.json(currentUser(req)));
  router.get("/auth/verified", auth.requireVerified, (req, res) => void res.json(currentUser(req)));
  router.get("/auth/admin", auth.requireAdmin, (req, res) => void res.json(currentUser(req)));

  // Scheduled jobs, run on demand so tests can drive them over the clock (pg-boss schedules them, #22).
  router.post("/jobs/remove-orphaned-photos", async (_req, res) => {
    res.json(await removeOrphanedPhotosJob.run(deps));
  });

  return router;
}
