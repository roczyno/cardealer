import { AiFeatureSchema, CommonErrorCode } from "@cardealer/contracts";
import { Router } from "express";
import { z } from "zod";
import { FakeAiClient } from "../../adapters/ai/fake-ai-client.ts";
import { RecordingEmailOutbox } from "../../adapters/email/recording-email-outbox.ts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { aiPlatform, image, instructions, userWritten } from "../ai/ai.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { removeOrphanedPhotosJob } from "../photos/orphaned-photos.ts";
import { realtimeTransaction } from "../../realtime/realtime-transaction.ts";

const ProbeBody = z.object({ name: z.string() });
const LastEmailQuery = z.object({ to: z.string().min(1) });
const EndInBody = z.object({ seconds: z.number().int().min(1).max(24 * 60 * 60) });
const EmitInTransactionBody = z.object({ room: z.string(), event: z.string(), message: z.unknown(), rollback: z.boolean() });

/** The AI probe: one question (and optional photos) asked through the AI platform as `feature`. */
const AiProbeBody = z.object({
  feature: AiFeatureSchema,
  question: z.string(),
  images: z
    .array(
      z.union([
        z.object({ mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]), data: z.string() }),
        z.object({ url: z.url() }),
      ]),
    )
    .default([]),
  stream: z.boolean().default(false),
});
const AiProbeAnswer = z.object({ answer: z.string(), confidence: z.number().min(0).max(1) });
/** One scripted step for the fake AI client: a reply (any JSON), a refusal, a failure, or forget everything. */
const AiScriptBody = z.union([
  z.object({ reply: z.unknown().refine((value) => value !== undefined, "required"), feature: AiFeatureSchema.optional() }),
  z.object({ refuse: z.literal(true), category: z.string().optional() }),
  z.object({ fail: z.literal(true) }),
  z.object({ reset: z.literal(true) }),
]);
const AI_PROBE_SYSTEM = "You answer test questions about a car. Say how confident you are, from 0 to 1.";

/**
 * Routes that exist only when NODE_ENV is "test", mounted at /api/v1/__test__.
 * Test-only helpers (e.g. reading the email outbox) belong here, never in the OpenAPI document.
 */
export function testingRoutes(deps: Dependencies): Router {
  const { email, db } = deps;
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
   * Runs a request through the AI platform exactly as a feature does, so the platform (quotas, flags,
   * degradation, validation, usage log) can be tested before and independently of the features.
   */
  router.post("/ai/probe", auth.requireAuth, async (req, res) => {
    const body = AiProbeBody.parse(req.body);
    const streamed: string[] = [];
    const output = await aiPlatform(deps).run(currentUser(req).id, {
      feature: body.feature,
      system: AI_PROBE_SYSTEM,
      input: [...body.images.map(image), instructions("Answer this question:"), userWritten("question", body.question)],
      output: AiProbeAnswer,
      onText: body.stream ? (delta) => streamed.push(delta) : undefined,
    });
    res.json({ output, streamed });
  });

  /** Scripts the fake AI client of a test-mode server, e.g. from Playwright: `{ reply: {...} }`, `{ refuse: true }`, ... */
  router.post("/ai/script", (req, res) => {
    const step = AiScriptBody.parse(req.body);
    const fake = deps.ai;
    if (!(fake instanceof FakeAiClient)) throw new AppError(404, CommonErrorCode.NotFound, "AI is not faked");
    if ("reply" in step) fake.replyWith(step.reply, { feature: step.feature });
    else if ("refuse" in step) fake.refuse(step.category ?? null);
    else if ("fail" in step) fake.fail();
    else fake.reset();
    res.status(204).end();
  });

  /**
   * Makes the signed-in user an Admin (Playwright's stand-in for `pnpm admin:create`, which is the only
   * real way). Log in again afterwards: the session's role is read at log in.
   */
  router.post("/me/admin", auth.requireAuth, async (req, res) => {
    await db.user.update({ where: { id: currentUser(req).id }, data: { role: "ADMIN" } });
    res.status(204).end();
  });

  /**
   * Empties every application table (not migrations, not pg-boss's own schema): Playwright's global
   * setup calls it so each e2e run starts from a clean database. Queued jobs for vanished rows no-op.
   */
  router.post("/database/reset", async (_req, res) => {
    const tables = await db.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length > 0) {
      const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(", ");
      await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
    }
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

  /**
   * Moves an open Auction's end time to `seconds` from now and reschedules its close job, as an Extension
   * does. Journeys use it to bid in the final minutes (and see the Extension) and to watch it close at its
   * end time, which the 60-minute minimum duration would otherwise keep an hour away.
   */
  router.post("/auctions/:id/end-in", async (req, res) => {
    const { seconds } = EndInBody.parse(req.body);
    const now = deps.clock.now();
    const endsAt = new Date(now.getTime() + seconds * 1000);
    const moved = await db.auction.updateMany({
      where: { id: String(req.params.id), status: { in: ["SCHEDULED", "ACTIVE"] }, endsAt: { gt: now }, startsAt: { lt: endsAt } },
      data: { endsAt },
    });
    if (moved.count !== 1) throw new AppError(409, "AUCTION_NOT_OPEN", "Only an open Auction's end time can be moved.");
    await deps.auctionScheduler.endTimeChanged(String(req.params.id), endsAt);
    res.json({ endsAt: endsAt.toISOString() });
  });

  // Probe for realtimeTransaction: emits inside a transaction that commits or (rollback) throws.
  router.post("/realtime/emit-in-transaction", async (req, res) => {
    const { room, event, message, rollback } = EmitInTransactionBody.parse(req.body);
    await realtimeTransaction(deps, async (tx, emit) => {
      await tx.$executeRaw`SELECT 1`;
      emit(room, event, message);
      if (rollback) throw new AppError(409, "ROLLED_BACK", "The transaction was rolled back.");
    });
    res.status(204).end();
  });

  return router;
}
