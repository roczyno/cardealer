import type { AiFeatures, MyAiUsage } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { aiPlatform } from "./ai.ts";
import { myAiUsage } from "./quota.ts";

export function aiRoutes(deps: Dependencies): Router {
  const router = Router();
  const ai = aiPlatform(deps);
  const auth = authGuards(deps);

  router.get("/ai/features", (_req, res) => {
    res.set("Cache-Control", "no-store").json(ai.features() satisfies AiFeatures);
  });

  router.get("/me/ai-usage", auth.requireAuth, async (req, res) => {
    const usage = await myAiUsage(deps.db, currentUser(req).id, deps.clock.now());
    res.set("Cache-Control", "no-store").json(usage satisfies MyAiUsage);
  });

  return router;
}
