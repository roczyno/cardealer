import { CommonErrorCode } from "@cardealer/contracts";
import { Router } from "express";
import { z } from "zod";
import { RecordingEmailOutbox } from "../../adapters/email/recording-email-outbox.ts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";

const ProbeBody = z.object({ name: z.string() });
const LastEmailQuery = z.object({ to: z.string().min(1) });

/**
 * Routes that exist only when NODE_ENV is "test", mounted at /api/v1/__test__.
 * Test-only helpers (e.g. reading the email outbox) belong here, never in the OpenAPI document.
 */
export function testingRoutes({ email }: Dependencies): Router {
  const router = Router();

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

  return router;
}
