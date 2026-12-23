import type { AiFeatures } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { aiPlatform } from "./ai.ts";

export function aiRoutes(deps: Dependencies): Router {
  const router = Router();
  const ai = aiPlatform(deps);

  router.get("/ai/features", (_req, res) => {
    res.set("Cache-Control", "no-store").json(ai.features() satisfies AiFeatures);
  });

  return router;
}
