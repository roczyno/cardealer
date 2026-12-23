import type { BidderDashboard, SellerDashboard } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { dashboardService } from "./dashboards.ts";

/** `GET /me/dashboard/seller` and `GET /me/dashboard/bidder` (spec 6.2). */
export function dashboardRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const dashboards = dashboardService(deps);

  router.get("/me/dashboard/seller", auth.requireAuth, async (req, res) => {
    res.json((await dashboards.seller(currentUser(req).id)) satisfies SellerDashboard);
  });

  router.get("/me/dashboard/bidder", auth.requireAuth, async (req, res) => {
    res.json((await dashboards.bidder(currentUser(req).id)) satisfies BidderDashboard);
  });

  return router;
}
