import {
  AuctionErrorCode,
  AuctionIdParamsSchema,
  BidHistoryQuerySchema,
  PlaceBidRequestSchema,
  type BidHistory,
  type PlaceBidResponse,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { biddingService } from "./bids.ts";

const MINUTE = 60 * 1000;

export const bidRateLimits = {
  /** Bids and Buy Now together, per user: far above any real bidding war, low enough to stop scripts. */
  placePerUser: { name: "bid:user", limit: 20, windowMs: MINUTE },
} satisfies Record<string, RateLimitRule>;

/** The Auction id from the path; anything that is not a UUID names no Auction. */
function auctionId(req: Request): string {
  const params = AuctionIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
  return params.data.id;
}

export function bidRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const limiter = createRateLimiter(deps);
  const bidding = biddingService(deps);

  router.post("/auctions/:id/bids", auth.requireVerified, async (req, res) => {
    const user = currentUser(req);
    await limiter.hit(bidRateLimits.placePerUser, user.id);
    const id = auctionId(req);
    const { amount } = PlaceBidRequestSchema.parse(req.body);
    res.status(201).json((await bidding.place(id, user.id, amount)) satisfies PlaceBidResponse);
  });

  router.get("/auctions/:id/bids", async (req, res) => {
    const id = auctionId(req);
    const { limit } = BidHistoryQuerySchema.parse(req.query);
    res.json({ items: await bidding.history(id, limit) } satisfies BidHistory);
  });

  router.post("/auctions/:id/buy-now", auth.requireVerified, async (req, res) => {
    const user = currentUser(req);
    await limiter.hit(bidRateLimits.placePerUser, user.id);
    res.json((await bidding.buyNow(auctionId(req), user.id)) satisfies PlaceBidResponse);
  });

  return router;
}
