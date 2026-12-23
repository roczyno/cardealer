import { AwsClient, AwsV4Signer } from "aws4fetch";
import type { ObjectStorage, PresignedUpload, StoredObject, StoredObjectContent } from "../../ports/object-storage.ts";

export interface R2Options {
  /** S3 API endpoint, `https://<account id>.r2.cloudflarestorage.com`. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public origin of the bucket (r2.dev subdomain or custom domain), where photos are viewed. */
  publicUrl: string;
}

const TIMEOUT_MS = 10_000;

/**
 * Production adapter: Cloudflare R2 through its S3-compatible API, signed with SigV4 (aws4fetch).
 * Upload URLs sign Content-Type and Content-Length, so R2 refuses any other type or size. The bucket
 * needs public read access (for `publicUrl`) and a CORS rule allowing PUT with Content-Type from the
 * web app's origin.
 */
export class R2Storage implements ObjectStorage {
  private readonly options: R2Options;
  private readonly client: AwsClient;

  constructor(options: R2Options) {
    this.options = { ...options, endpoint: options.endpoint.replace(/\/+$/, ""), publicUrl: options.publicUrl.replace(/\/+$/, "") };
    this.client = new AwsClient({
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      service: "s3",
      region: "auto",
      retries: 2,
    });
  }

  private objectUrl(key: string): string {
    const path = key.split("/").map(encodeURIComponent).join("/");
    return `${this.options.endpoint}/${encodeURIComponent(this.options.bucket)}/${path}`;
  }

  async presignUpload({ key, contentType, size, now, expiresAt }: Parameters<ObjectStorage["presignUpload"]>[0]): Promise<PresignedUpload> {
    const url = new URL(this.objectUrl(key));
    const expiresInSeconds = Math.max(1, Math.round((expiresAt.getTime() - now.getTime()) / 1000));
    url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
    const signed = await new AwsV4Signer({
      method: "PUT",
      url: url.toString(),
      headers: { "Content-Type": contentType, "Content-Length": String(size) },
      accessKeyId: this.options.accessKeyId,
      secretAccessKey: this.options.secretAccessKey,
      service: "s3",
      region: "auto",
      datetime: now.toISOString().replace(/[:-]|\.\d{3}/g, ""),
      signQuery: true,
      allHeaders: true,
    }).sign();
    return { url: signed.url.toString(), headers: { "Content-Type": contentType } };
  }

  async head(key: string): Promise<StoredObject | null> {
    const response = await this.client.fetch(this.objectUrl(key), { method: "HEAD", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`R2 HEAD ${key} failed: ${response.status}`);
    return {
      contentType: response.headers.get("Content-Type") ?? "",
      size: Number(response.headers.get("Content-Length") ?? 0),
    };
  }

  async read(key: string): Promise<StoredObjectContent | null> {
    const response = await this.client.fetch(this.objectUrl(key), { method: "GET", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`R2 GET ${key} failed: ${response.status}`);
    return { contentType: response.headers.get("Content-Type") ?? "", bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  async delete(key: string): Promise<void> {
    const response = await this.client.fetch(this.objectUrl(key), { method: "DELETE", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok && response.status !== 404) {
      const detail = (await response.text().catch(() => "")).slice(0, 500);
      throw new Error(`R2 DELETE ${key} failed: ${response.status} ${detail}`);
    }
  }

  publicUrl(key: string): string {
    return `${this.options.publicUrl}/${key}`;
  }
}
