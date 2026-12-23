import {
  MarkFellThroughRequestSchema,
  SaleErrorCode,
  SaleIdParamsSchema,
  type Sale,
  type SaleList,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { saleService } from "./sales.ts";

/** The Sale id from the path; anything that is not a UUID names no Sale. */
function saleId(req: Request): string {
  const params = SaleIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, SaleErrorCode.NotFound, "There is no such Sale.");
  return params.data.id;
}

export function saleRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const sales = saleService(deps);

  router.get("/sales", auth.requireAuth, async (req, res) => {
    res.json({ items: await sales.listFor(currentUser(req).id) } satisfies SaleList);
  });

  router.get("/sales/:id", auth.requireAuth, async (req, res) => {
    res.json((await sales.getFor(saleId(req), currentUser(req).id)) satisfies Sale);
  });

  router.post("/sales/:id/confirm", auth.requireAuth, async (req, res) => {
    res.json((await sales.confirm(saleId(req), currentUser(req).id)) satisfies Sale);
  });

  router.post("/sales/:id/fell-through", auth.requireAuth, async (req, res) => {
    const id = saleId(req);
    const { reason } = MarkFellThroughRequestSchema.parse(req.body);
    res.json((await sales.markFellThrough(id, currentUser(req).id, reason)) satisfies Sale);
  });

  return router;
}
