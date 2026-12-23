import { AuctionErrorCode, type BidderDashboard, type SellerDashboard } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { auctionId } from "../auctions/auctions.routes.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { auctionViews } from "./auction-views.ts";
import { dashboardService } from "./dashboards.ts";

/** `POST /auctions/:id/views` (the page-view beacon), `GET /me/dashboard/seller` and `/me/dashboard/bidder` (spec 6.2). */
export function dashboardRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const dashboards = dashboardService(deps);
  const views = auctionViews(deps);

  router.post("/auctions/:id/views", async (req, res) => {
    const id = auctionId(req);
    const user = await auth.identify(req);
    const counted = await views.record(id, user ? { userId: user.id } : { ip: req.ip ?? "", userAgent: req.get("user-agent") ?? "" });
    if (!counted && !(await deps.db.auction.findUnique({ where: { id }, select: { id: true } }))) {
      throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
    }
    res.status(204).end();
  });

  router.get("/me/dashboard/seller", auth.requireAuth, async (req, res) => {
    res.json((await dashboards.seller(currentUser(req).id)) satisfies SellerDashboard);
  });

  router.get("/me/dashboard/bidder", auth.requireAuth, async (req, res) => {
    res.json((await dashboards.bidder(currentUser(req).id)) satisfies BidderDashboard);
  });

  return router;
}
