import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, verifiedOnlyResponses } from "./sessions.ts";

/** Image types a photo may be uploaded as. The browser resizes photos to JPEG before upload. */
export const PHOTO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Largest photo upload, in bytes (5 MB). Resized photos are far smaller. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** How many photos an Auction has: at least one, at most twenty. The first is the Cover Photo. */
export const MIN_PHOTOS_PER_AUCTION = 1;
export const MAX_PHOTOS_PER_AUCTION = 20;
/** An upload must be used in an Auction within this many hours; after that it is removed. */
export const PHOTO_UPLOAD_LIFETIME_HOURS = 24;

export const PhotoContentTypeSchema = z
  .enum(PHOTO_CONTENT_TYPES, { error: "Upload a JPEG, PNG or WebP image" })
  .meta({ id: "PhotoContentType" });
export type PhotoContentType = z.infer<typeof PhotoContentTypeSchema>;

export const CreatePhotoUploadRequestSchema = z
  .object({
    contentType: PhotoContentTypeSchema,
    size: z
      .number()
      .int("Give the size in whole bytes")
      .positive("The photo is empty")
      .max(MAX_PHOTO_BYTES, "Upload a photo of at most 5 MB")
      .meta({ description: "Exact size in bytes of the file that will be uploaded", example: 412_000 }),
  })
  .meta({ id: "CreatePhotoUploadRequest" });
export type CreatePhotoUploadRequest = z.infer<typeof CreatePhotoUploadRequestSchema>;

export const PhotoUploadSchema = z
  .object({
    id: z.uuid().meta({ description: "Pass this in `photoIds` when creating the Auction" }),
    uploadUrl: z.string().meta({ description: "Presigned URL: PUT the file's bytes here, before `expiresAt`" }),
    method: z.literal("PUT"),
    headers: z
      .record(z.string(), z.string())
      .meta({ description: "Headers to send with the PUT (Content-Type). The body must be exactly `size` bytes." }),
    expiresAt: z.iso.datetime().meta({ description: "When `uploadUrl` stops working" }),
    url: z.string().meta({ description: "Where the photo can be viewed once uploaded" }),
  })
  .meta({ id: "PhotoUpload" });
export type PhotoUpload = z.infer<typeof PhotoUploadSchema>;

/** A photo of an Auction's Vehicle. */
export const PhotoSchema = z
  .object({
    id: z.uuid(),
    url: z.string().meta({ description: "Public URL of the image" }),
  })
  .meta({ id: "Photo" });
export type Photo = z.infer<typeof PhotoSchema>;

/** The photos of a new Auction, in display order. */
export const PhotoIdsSchema = z
  .array(z.uuid("Use the id of an uploaded photo"))
  .min(MIN_PHOTOS_PER_AUCTION, "Add at least one photo")
  .max(MAX_PHOTOS_PER_AUCTION, `Add at most ${MAX_PHOTOS_PER_AUCTION} photos`)
  .refine((ids) => new Set(ids).size === ids.length, "Use each photo once")
  .meta({
    description: `Ids from POST /photo-uploads, in display order; the first is the Cover Photo. ${MIN_PHOTOS_PER_AUCTION} to ${MAX_PHOTOS_PER_AUCTION}.`,
  });

export function registerPhotoPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/photo-uploads",
    operationId: "createPhotoUpload",
    tags: ["Photos"],
    summary: "Get a presigned URL to upload one photo",
    description:
      "The browser resizes the photo, asks for an upload with its type and exact size, then PUTs the bytes " +
      "straight to storage at `uploadUrl` (the API never handles them). Pass the returned `id` in `photoIds` " +
      `when creating the Auction, within ${PHOTO_UPLOAD_LIFETIME_HOURS} hours; uploads never used are removed.`,
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: CreatePhotoUploadRequestSchema } } } },
    responses: {
      201: jsonContent(PhotoUploadSchema, "Upload URL issued"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED: unsupported type or too large"),
      ...verifiedOnlyResponses,
      429: jsonContent(ErrorResponseSchema, "RATE_LIMITED"),
    },
  });
}
