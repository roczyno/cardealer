import type { Dependencies } from "../../container.ts";
import type { AiImageMediaType } from "../../ports/ai-client.ts";

/** Larger photos are skipped: the model accepts at most 5 MB per image once base64-encoded. */
const MAX_PHOTO_BYTES = 3_750_000;
const PHOTO_MEDIA_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** A photo for the model: its number in the photos asked for (from 1) and its bytes, base64-encoded. */
export interface AiPhoto {
  number: number;
  mediaType: AiImageMediaType;
  data: string;
}

/**
 * Reads photos (in order, numbered by their position) from storage and base64-encodes them, so the model
 * sees them even where storage isn't public (in-memory storage in development and tests). A photo that
 * can't be read, has another type or is too large is left out; the numbers of the others don't change.
 */
export async function readAiPhotos(
  deps: Pick<Dependencies, "storage" | "logger">,
  keys: string[],
  purpose: string,
): Promise<AiPhoto[]> {
  const read = await Promise.all(
    keys.map(async (key, index): Promise<AiPhoto | null> => {
      const object = await deps.storage.read(key).catch((error: unknown) => {
        deps.logger.warn({ err: error, key }, `Could not read a photo for ${purpose}`);
        return null;
      });
      if (!object || !PHOTO_MEDIA_TYPES.includes(object.contentType) || object.bytes.length > MAX_PHOTO_BYTES) return null;
      return {
        number: index + 1,
        mediaType: object.contentType as AiImageMediaType,
        data: Buffer.from(object.bytes).toString("base64"),
      };
    }),
  );
  return read.filter((photo) => photo !== null);
}
