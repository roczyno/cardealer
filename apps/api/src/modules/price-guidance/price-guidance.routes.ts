import { PriceGuidanceRequestSchema, type PriceGuidance } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { priceGuidance } from "./price-guidance.ts";

export function priceGuidanceRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);

  // Verified Users only (only they can list): every call costs an AI request from the user's daily quota.
  router.post("/auctions/price-guidance", auth.requireVerified, async (req, res) => {
    const { vehicle } = PriceGuidanceRequestSchema.parse(req.body);
    const guidance = await priceGuidance(deps, currentUser(req).id, vehicle);
    res.json(guidance satisfies PriceGuidance);
  });

  return router;
}
