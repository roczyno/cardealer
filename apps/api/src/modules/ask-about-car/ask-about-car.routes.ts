import { AskAboutAuctionRequestSchema, AuctionErrorCode, AuctionIdParamsSchema, type AuctionAnswer } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { askAboutAuction } from "./ask-about-car.ts";

export function askAboutCarRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);

  // Verified Users only: every question costs an AI request from the user's daily quota.
  router.post("/auctions/:id/questions", auth.requireVerified, async (req, res) => {
    const params = AuctionIdParamsSchema.safeParse(req.params);
    if (!params.success) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
    const { question } = AskAboutAuctionRequestSchema.parse(req.body);
    const answer = await askAboutAuction(deps, currentUser(req).id, params.data.id, question);
    res.json(answer satisfies AuctionAnswer);
  });

  return router;
}
