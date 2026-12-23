import { Router } from "express";
import { z } from "zod";
import type { Dependencies } from "../../container.ts";

const ProbeBody = z.object({ name: z.string() });

/**
 * Routes that exist only when NODE_ENV is "test", mounted at /api/v1/__test__.
 * Test-only helpers (e.g. reading the email outbox) belong here, never in the OpenAPI document.
 */
export function testingRoutes(_deps: Dependencies): Router {
  const router = Router();

  router.get("/error", () => {
    throw new Error("kaboom");
  });

  router.post("/validate", (req, res) => {
    res.json(ProbeBody.parse(req.body));
  });

  return router;
}
