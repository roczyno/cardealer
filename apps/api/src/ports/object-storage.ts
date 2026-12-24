/** What the browser must send to a presigned upload URL. */
export interface PresignedUpload {
  /** PUT the bytes here. */
  url: string;
  /** Headers the PUT must carry (they are part of the signature). */
  headers: Record<string, string>;
}

export interface StoredObject {
  contentType: string;
  size: number;
}

export interface StoredObjectContent {
  contentType: string;
  bytes: Uint8Array;
}

/**
 * Object storage for user uploads (photos). The browser uploads straight to storage through presigned
 * URLs, so the API never handles the bytes; it keeps only object keys.
 * Adapters: Cloudflare R2 (production), in memory (tests, and development without R2 settings).
 */
export interface ObjectStorage {
  /**
   * A URL that accepts exactly one PUT of `size` bytes of `contentType` at `key`, until `expiresAt`.
   * Storage refuses any other type or size.
   */
  presignUpload(request: {
    key: string;
    contentType: string;
    size: number;
    now: Date;
    expiresAt: Date;
  }): Promise<PresignedUpload>;
  /** The object at `key`, or null if nothing has been uploaded there. */
  head(key: string): Promise<StoredObject | null>;
  /** The object's bytes, e.g. to show a photo to the AI model. Null if nothing has been uploaded there. */
  read(key: string): Promise<StoredObjectContent | null>;
  /** Removes the object at `key`. Removing a missing object is not an error. */
  delete(key: string): Promise<void>;
  /** Where anyone can view the object at `key`. */
  publicUrl(key: string): string;
}
