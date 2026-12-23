import type { PhotoUpload } from "@cardealer/contracts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Uploader = { auth: Record<string, string> };

export interface UploadOptions {
  contentType?: "image/jpeg" | "image/png" | "image/webp";
  size?: number;
  /** False: ask for the upload URL but never PUT the photo (an upload the browser abandoned). */
  upload?: boolean;
}

/**
 * Does what the browser does: asks the API for a presigned URL, then PUTs the photo's bytes to it
 * (the in-memory storage serves those URLs). Returns the issued upload; pass its `id` in `photoIds`.
 */
export async function uploadPhoto(app: TestApp, uploader: Uploader, options: UploadOptions = {}): Promise<PhotoUpload> {
  const { contentType = "image/jpeg", size = 2048, upload = true } = options;
  const issued = await app.http.post("/api/v1/photo-uploads").set(uploader.auth).send({ contentType, size });
  if (issued.status !== 201) throw new Error(`Asking for an upload failed: ${issued.status} ${JSON.stringify(issued.body)}`);
  const photo = issued.body as PhotoUpload;
  if (upload) {
    const put = await app.http.put(photo.uploadUrl).set(photo.headers).send(Buffer.alloc(size, 1));
    if (put.status !== 200) throw new Error(`Uploading the photo failed: ${put.status}`);
  }
  return photo;
}

/** Uploads `count` photos and returns their ids, in order. */
export async function uploadPhotos(app: TestApp, uploader: Uploader, count: number, options: UploadOptions = {}) {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push((await uploadPhoto(app, uploader, options)).id);
  return ids;
}
