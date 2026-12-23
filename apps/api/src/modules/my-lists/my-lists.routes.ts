import { MyListQuerySchema, type MyAuctionsPage, type MyBidsPage } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { queryInput } from "../../http/query.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { myListsService } from "./my-lists.ts";

/** `GET /me/auctions` ("My Auctions", as Seller) and `GET /me/bids` ("My Bids", as Bidder). */
export function myListRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const lists = myListsService(deps);

  router.get("/me/auctions", auth.requireAuth, async (req, res) => {
    const page = await lists.auctions(currentUser(req).id, queryInput(req.query, MyListQuerySchema));
    res.json(page satisfies MyAuctionsPage);
  });

  router.get("/me/bids", auth.requireAuth, async (req, res) => {
    const page = await lists.bids(currentUser(req).id, queryInput(req.query, MyListQuerySchema));
    res.json(page satisfies MyBidsPage);
  });

  return router;
}
