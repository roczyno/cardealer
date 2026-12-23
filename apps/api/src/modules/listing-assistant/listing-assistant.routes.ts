import { ListingSuggestionsRequestSchema, type ListingSuggestions } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { suggestListing } from "./listing-assistant.ts";

export function listingAssistantRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);

  // Verified Users only (they alone can list): every call costs an AI request from the daily quota.
  router.post("/listing-suggestions", auth.requireVerified, async (req, res) => {
    const request = ListingSuggestionsRequestSchema.parse(req.body);
    const suggestions = await suggestListing(deps, currentUser(req).id, request);
    res.json(suggestions satisfies ListingSuggestions);
  });

  return router;
}
