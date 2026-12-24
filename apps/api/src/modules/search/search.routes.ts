import { InterpretSearchRequestSchema, type SearchInterpretation } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { interpretSearch } from "./natural-language-search.ts";

export function searchRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);

  // Verified Users only: every call costs an AI request from the user's daily quota.
  router.post("/search/interpretations", auth.requireVerified, async (req, res) => {
    const { query } = InterpretSearchRequestSchema.parse(req.body);
    const interpretation = await interpretSearch(deps, currentUser(req).id, query);
    res.json(interpretation satisfies SearchInterpretation);
  });

  return router;
}
