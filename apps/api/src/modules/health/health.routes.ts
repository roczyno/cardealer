import { CommonErrorCode, type LivenessResponse, type ReadinessResponse } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";

export function healthRoutes({ db, logger }: Dependencies): Router {
  const router = Router();

  router.get("/health/live", (_req, res) => {
    res.json({ status: "ok" } satisfies LivenessResponse);
  });

  router.get("/health/ready", async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
    } catch (error) {
      logger.warn({ err: error }, "readiness check failed: database unavailable");
      throw new AppError(503, CommonErrorCode.NotReady, "The API is not ready to serve traffic", {
        checks: { database: "unavailable" },
      });
    }
    res.json({ status: "ok", checks: { database: "ok" } } satisfies ReadinessResponse);
  });

  return router;
}
