import { AuctionErrorCode, AuctionIdParamsSchema, CreateAuctionRequestSchema, type Auction } from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { auctionService } from "./auctions.ts";

/** The Auction id from the path; anything that is not a UUID names no Auction. */
function auctionId(req: Request): string {
  const params = AuctionIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
  return params.data.id;
}

export function auctionRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const auctions = auctionService(deps);

  router.post("/auctions", auth.requireVerified, async (req, res) => {
    const input = CreateAuctionRequestSchema.parse(req.body);
    const auction = await auctions.create(currentUser(req).id, input);
    res.status(201).location(`/api/v1/auctions/${auction.id}`).json(auction satisfies Auction);
  });

  router.get("/auctions/:id", async (req, res) => {
    res.json((await auctions.get(auctionId(req))) satisfies Auction);
  });

  router.post("/auctions/:id/close", auth.requireAuth, async (req, res) => {
    res.json((await auctions.closeBySeller(auctionId(req), currentUser(req).id)) satisfies Auction);
  });

  router.delete("/auctions/:id", auth.requireAuth, async (req, res) => {
    await auctions.deleteBySeller(auctionId(req), currentUser(req).id);
    res.status(204).end();
  });

  return router;
}
