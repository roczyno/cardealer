import { AuctionErrorCode, type BidderDashboard, type SellerDashboard } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { auctionId } from "../auctions/auctions.routes.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { auctionViews } from "./auction-views.ts";
import { dashboardService } from "./dashboards.ts";

export const dashboardRateLimits = {
  /** A page view records once per Auction page; this only stops floods that would bloat the table. */
  viewsPerIp: { name: "auction-views:ip", limit: 120, windowMs: 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

/** `POST /auctions/:id/views` (the page-view beacon), `GET /me/dashboard/seller` and `/me/dashboard/bidder` (spec 6.2). */
export function dashboardRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const dashboards = dashboardService(deps);
  const views = auctionViews(deps);
  const limiter = createRateLimiter(deps);

  router.post("/auctions/:id/views", async (req, res) => {
    await limiter.hit(dashboardRateLimits.viewsPerIp, req.ip ?? "unknown");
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
