import {
  AuctionErrorCode,
  AuctionIdParamsSchema,
  BrowseAuctionsQuerySchema,
  CreateAuctionRequestSchema,
  type Auction,
  type AuctionPage,
  type FeaturedAuctions,
  type SimilarAuctions,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { queryInput } from "../../http/query.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { auctionViews } from "../dashboards/auction-views.ts";
import { auctionService } from "./auctions.ts";
import { browseService } from "./browse.ts";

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
  const browse = browseService(deps);
  const views = auctionViews(deps);

  router.get("/auctions", async (req, res) => {
    res.json((await browse.browse(queryInput(req.query, BrowseAuctionsQuerySchema))) satisfies AuctionPage);
  });

  router.post("/auctions", auth.requireVerified, async (req, res) => {
    const input = CreateAuctionRequestSchema.parse(req.body);
    const auction = await auctions.create(currentUser(req).id, input);
    res.status(201).location(`/api/v1/auctions/${auction.id}`).json(auction satisfies Auction);
  });

  // Before /auctions/:id, which would take "featured" for an id.
  router.get("/auctions/featured", async (_req, res) => {
    res.json((await browse.featured()) satisfies FeaturedAuctions);
  });

  router.get("/auctions/:id", async (req, res) => {
    const auction = await auctions.get(auctionId(req));
    // A view for the Seller dashboard (once per viewer per day). Never fails the page.
    try {
      const user = await auth.identify(req);
      await views.record(auction.id, user ? { userId: user.id } : { ip: req.ip ?? "", userAgent: req.get("user-agent") ?? "" });
    } catch (error) {
      deps.logger.warn({ err: error, auctionId: auction.id }, "Recording an Auction view failed");
    }
    res.json(auction satisfies Auction);
  });

  router.get("/auctions/:id/similar", async (req, res) => {
    const similar = await browse.similar(auctionId(req));
    if (!similar) throw new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
    res.json(similar satisfies SimilarAuctions);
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
