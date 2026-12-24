// The demo seed's Vehicle photos: illustrations committed under apps/api/demo/photos (rendered by
// apps/web/media/render-demo-photos.ts). The seed stores them under `photos/demo/<file>`: it uploads them to
// R2 when R2 is configured, and the in-memory storage (development, tests, Playwright) serves them
// straight from the files, so a seeded database shows its photos even after the API restarts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { StoredObjectContent } from "../../ports/object-storage.ts";

export const DEMO_PHOTOS_DIRECTORY = fileURLToPath(new URL("../../../demo/photos/", import.meta.url));
export const DEMO_PHOTO_KEY_PREFIX = "photos/demo/";
const FILE_NAME = /^[a-z0-9-]+\.jpg$/;

/** The storage key of a demo photo file, e.g. `corolla-2019-1.jpg` -> `photos/demo/corolla-2019-1.jpg`. */
export const demoPhotoKey = (file: string) => `${DEMO_PHOTO_KEY_PREFIX}${file}`;

/** Every demo photo file name. */
export function demoPhotoFiles(): string[] {
  return readdirSync(DEMO_PHOTOS_DIRECTORY).filter((file) => FILE_NAME.test(file)).sort();
}

/** The bundled demo photo stored at `key`, or null if `key` is not one. */
export function readDemoPhoto(key: string): StoredObjectContent | null {
  if (!key.startsWith(DEMO_PHOTO_KEY_PREFIX)) return null;
  const file = key.slice(DEMO_PHOTO_KEY_PREFIX.length);
  if (!FILE_NAME.test(file)) return null;
  const path = `${DEMO_PHOTOS_DIRECTORY}${file}`;
  if (!existsSync(path)) return null;
  return { contentType: "image/jpeg", bytes: readFileSync(path) };
}
