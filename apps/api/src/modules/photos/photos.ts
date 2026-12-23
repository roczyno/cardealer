import { randomUUID } from "node:crypto";
import type { CreatePhotoUploadRequest, PhotoContentType, PhotoUpload } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";

/** How long a presigned upload URL works. */
const UPLOAD_URL_LIFETIME_MS = 15 * 60 * 1000;

const EXTENSIONS: Record<PhotoContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function photoService(deps: Pick<Dependencies, "db" | "clock" | "storage">) {
  const { db, clock, storage } = deps;

  return {
    /** Records an upload for `uploaderId` and returns a presigned URL for the browser to PUT the photo to. */
    async createUpload(uploaderId: string, request: CreatePhotoUploadRequest): Promise<PhotoUpload> {
      const now = clock.now();
      const expiresAt = new Date(now.getTime() + UPLOAD_URL_LIFETIME_MS);
      const key = `photos/${randomUUID()}.${EXTENSIONS[request.contentType]}`;
      const photo = await db.photo.create({
        data: { key, uploaderId, contentType: request.contentType, sizeBytes: request.size, createdAt: now },
      });
      const presigned = await storage.presignUpload({ key, contentType: request.contentType, size: request.size, now, expiresAt });
      return {
        id: photo.id,
        uploadUrl: presigned.url,
        method: "PUT",
        headers: presigned.headers,
        expiresAt: expiresAt.toISOString(),
        url: storage.publicUrl(key),
      };
    },
  };
}
