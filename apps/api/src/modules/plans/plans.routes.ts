import type { MyPlan, PlanCatalogue } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { AUCTION_LIMITS, auctionsInUse, currentPlan, planOffers } from "./plans.ts";

export function planRoutes(deps: Dependencies): Router {
  const { db, clock, config } = deps;
  const router = Router();
  const auth = authGuards(deps);

  router.get("/plans", (_req, res) => {
    res.json({ plans: planOffers(config) } satisfies PlanCatalogue);
  });

  router.get("/me/plan", auth.requireAuth, async (req, res) => {
    const userId = currentUser(req).id;
    const now = clock.now();
    const [{ plan, endsAt }, inUse] = await Promise.all([
      currentPlan(db, userId, now),
      auctionsInUse(db, userId, now),
    ]);
    res.set("Cache-Control", "no-store").json({
      plan,
      endsAt: endsAt?.toISOString() ?? null,
      auctionLimit: AUCTION_LIMITS[plan],
      auctionsInUse: inUse,
    } satisfies MyPlan);
  });

  return router;
}
