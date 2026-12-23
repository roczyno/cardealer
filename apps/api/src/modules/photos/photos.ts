import { randomUUID } from "node:crypto";
import {
  CommonErrorCode,
  MAX_PHOTO_BYTES,
  PHOTO_CONTENT_TYPES,
  PHOTO_UPLOAD_LIFETIME_HOURS,
  type CreatePhotoUploadRequest,
  type PhotoContentType,
  type PhotoUpload,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Transaction } from "../../db/client.ts";
import { AppError } from "../../http/errors.ts";

/** How long a presigned upload URL works. */
const UPLOAD_URL_LIFETIME_MS = 15 * 60 * 1000;
/** Uploads older than this can no longer be attached; the orphaned-photo cleanup removes them. */
export const UPLOAD_LIFETIME_MS = PHOTO_UPLOAD_LIFETIME_HOURS * 60 * 60 * 1000;

const EXTENSIONS: Record<PhotoContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** A per-field validation problem, reported like a schema error (400 VALIDATION_FAILED). */
export interface FieldProblem {
  path: string;
  message: string;
  code: "custom";
}

const problem = (index: number, message: string): FieldProblem => ({ path: `photoIds.${index}`, message, code: "custom" });
const notFound = (index: number) => problem(index, "This photo was not found or has expired. Upload it again.");
const alreadyUsed = (index: number) => problem(index, "This photo is already used in another Auction.");

/** Uploads created after this instant may still be attached. */
const usableSince = (now: Date) => new Date(now.getTime() - UPLOAD_LIFETIME_MS);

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

    /**
     * Why each photo can't go in a new Auction of `uploaderId`'s: it must be their own upload from the
     * last 24 hours, not in another Auction, and actually in storage with an allowed type and size.
     */
    async problemsWith(uploaderId: string, photoIds: string[], now: Date): Promise<FieldProblem[]> {
      const rows = await db.photo.findMany({ where: { id: { in: photoIds }, uploaderId, createdAt: { gt: usableSince(now) } } });
      const byId = new Map(rows.map((row) => [row.id, row]));
      const stored = await Promise.all(
        photoIds.map((id) => {
          const row = byId.get(id);
          return row && row.auctionId === null ? storage.head(row.key) : null;
        }),
      );
      return photoIds.flatMap((id, index) => {
        const row = byId.get(id);
        const object = stored[index];
        if (!row) return [notFound(index)];
        if (row.auctionId !== null) return [alreadyUsed(index)];
        if (!object) return [problem(index, "This photo has not finished uploading.")];
        const allowedType = (PHOTO_CONTENT_TYPES as readonly string[]).includes(object.contentType);
        if (!allowedType || object.size > MAX_PHOTO_BYTES) {
          return [problem(index, "Upload a JPEG, PNG or WebP image of at most 5 MB.")];
        }
        return [];
      });
    },

    /**
     * Attaches the photos to the new Auction in order (position 0 is the Cover Photo). Each is one
     * conditional update, so an upload raced into two Auctions ends up in exactly one; the other
     * transaction fails with a validation error and rolls back.
     */
    async attach(tx: Transaction, auctionId: string, uploaderId: string, photoIds: string[], now: Date) {
      for (const [position, id] of photoIds.entries()) {
        const { count } = await tx.photo.updateMany({
          where: { id, uploaderId, auctionId: null, createdAt: { gt: usableSince(now) } },
          data: { auctionId, position },
        });
        if (count !== 1) {
          throw new AppError(400, CommonErrorCode.ValidationFailed, "The request is invalid", [alreadyUsed(position)]);
        }
      }
    },
  };
}
