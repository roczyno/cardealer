import { CreatePhotoUploadRequestSchema, type PhotoUpload } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { photoService } from "./photos.ts";

/** Each upload URL lets a user put up to 5 MB in storage, so they are rationed. */
export const photoRateLimits = {
  uploadsPerUser: { name: "photo-uploads:user", limit: 100, windowMs: 60 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

export function photoRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const photos = photoService(deps);
  const rateLimiter = createRateLimiter(deps);

  router.post("/photo-uploads", auth.requireVerified, async (req, res) => {
    const request = CreatePhotoUploadRequestSchema.parse(req.body);
    await rateLimiter.hit(photoRateLimits.uploadsPerUser, currentUser(req).id);
    const upload = await photos.createUpload(currentUser(req).id, request);
    res.status(201).json(upload satisfies PhotoUpload);
  });

  return router;
}
