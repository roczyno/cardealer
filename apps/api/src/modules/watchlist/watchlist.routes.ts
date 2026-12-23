import {
  AuctionErrorCode,
  AuctionIdParamsSchema,
  WatchlistQuerySchema,
  type WatchlistPage,
  type WatchStatus,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { queryInput } from "../../http/query.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { watchlistService } from "./watchlist.ts";

/** The Auction id from the path; anything that is not a UUID names no Auction. */
function auctionId(req: Request): string {
  const params = AuctionIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
  return params.data.id;
}

/** `GET|PUT|DELETE /auctions/:id/watch` and `GET /me/watchlist`. */
export function watchlistRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const watchlist = watchlistService(deps);

  router.get("/auctions/:id/watch", auth.requireAuth, async (req, res) => {
    res.json((await watchlist.status(auctionId(req), currentUser(req).id)) satisfies WatchStatus);
  });

  router.put("/auctions/:id/watch", auth.requireAuth, async (req, res) => {
    res.json((await watchlist.watch(auctionId(req), currentUser(req).id)) satisfies WatchStatus);
  });

  router.delete("/auctions/:id/watch", auth.requireAuth, async (req, res) => {
    res.json((await watchlist.unwatch(auctionId(req), currentUser(req).id)) satisfies WatchStatus);
  });

  router.get("/me/watchlist", auth.requireAuth, async (req, res) => {
    const page = await watchlist.list(currentUser(req).id, queryInput(req.query, WatchlistQuerySchema));
    res.json(page satisfies WatchlistPage);
  });

  return router;
}
