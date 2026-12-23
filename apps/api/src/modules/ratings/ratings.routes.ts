import { RateSaleRequestSchema, SaleErrorCode, SaleIdParamsSchema, type Sale } from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { saleService } from "../sales/sales.ts";
import { ratingService } from "./ratings.ts";

/** The Sale id from the path; anything that is not a UUID names no Sale. */
function saleId(req: Request): string {
  const params = SaleIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, SaleErrorCode.NotFound, "There is no such Sale.");
  return params.data.id;
}

export function ratingRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const ratings = ratingService(deps);
  const sales = saleService(deps);

  router.put("/sales/:id/rating", auth.requireAuth, async (req, res) => {
    const id = saleId(req);
    const input = RateSaleRequestSchema.parse(req.body);
    const userId = currentUser(req).id;
    const { created } = await ratings.rate(id, userId, input);
    res.status(created ? 201 : 200).json((await sales.getFor(id, userId)) satisfies Sale);
  });

  return router;
}
