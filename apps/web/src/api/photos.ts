import { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_AUCTION, type Photo, type PhotoUpload } from "@cardealer/contracts";
import { useMutation } from "@tanstack/react-query";
import { api, unwrap } from "./client";

export { MAX_PHOTOS_PER_AUCTION };

/** Longest edge of a photo after resizing, in pixels. */
export const PHOTO_MAX_EDGE_PX = 2048;
/** For `<input type="file" accept=...>`: anything the browser can decode is resized to JPEG. */
export const PHOTO_ACCEPT = "image/*";

/** A photo could not be prepared or uploaded; `message` is fit to show the Seller. */
export class PhotoUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PhotoUploadError";
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Resizes a photo in the browser before upload: at most `maxEdge` pixels on its longest side, turned
 * upright from its EXIF orientation, re-encoded as JPEG (lowering quality if needed to stay under the
 * 5 MB limit). Transparent areas become white.
 */
export async function resizePhoto(file: Blob, { maxEdge = PHOTO_MAX_EDGE_PX, quality = 0.85 } = {}): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PhotoUploadError("This file is not an image we can read. Use a JPEG, PNG or WebP photo.");
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new PhotoUploadError("Your browser could not resize this photo.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (let q = quality; q >= 0.5; q -= 0.1) {
      const blob = await canvasToBlob(canvas, q);
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new PhotoUploadError("This photo is too large, even after resizing.");
  } finally {
    bitmap.close();
  }
}

/** PUTs the bytes to the presigned URL. XMLHttpRequest rather than fetch, for upload progress. */
function putToStorage(upload: PhotoUpload, body: Blob, options: UploadPhotoOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(upload.method, upload.uploadUrl);
    for (const [name, value] of Object.entries(upload.headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new PhotoUploadError("The photo could not be uploaded. Please try again."));
    request.onerror = () => reject(new PhotoUploadError("The photo could not be uploaded. Check your connection."));
    request.onabort = () => reject(new DOMException("The upload was cancelled", "AbortError"));
    options.signal?.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body);
  });
}

export interface UploadPhotoOptions {
  /** Called with the fraction (0 to 1) of the bytes sent to storage. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * Resizes the photo, asks the API for a presigned upload URL, and uploads it straight to storage.
 * Resolves to the photo's id (for `photoIds` when creating the Auction) and the URL to show it at.
 * The upload must be used in an Auction within 24 hours.
 */
export async function uploadPhoto(file: Blob, options: UploadPhotoOptions = {}): Promise<Photo> {
  const resized = await resizePhoto(file);
  options.signal?.throwIfAborted();
  const upload = await unwrap(
    api.POST("/api/v1/photo-uploads", { body: { contentType: "image/jpeg", size: resized.size } }),
  );
  await putToStorage(upload, resized, options);
  return { id: upload.id, url: upload.url };
}

/** `uploadPhoto` as a mutation: `mutateAsync({ file, onProgress })`. */
export function useUploadPhoto() {
  return useMutation({
    mutationFn: ({ file, ...options }: { file: Blob } & UploadPhotoOptions) => uploadPhoto(file, options),
  });
}
