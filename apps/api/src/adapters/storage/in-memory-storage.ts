import { randomBytes } from "node:crypto";
import { CommonErrorCode } from "@cardealer/contracts";
import express, { Router, type Request } from "express";
import { AppError } from "../../http/errors.ts";
import type { ObjectStorage, PresignedUpload, StoredObject, StoredObjectContent } from "../../ports/object-storage.ts";
import type { Clock } from "../../ports/clock.ts";

interface Grant {
  key: string;
  contentType: string;
  size: number;
  expiresAt: Date;
}

/**
 * Object storage kept in memory, served by the API itself (see `inMemoryStorageRoutes`), so tests,
 * Playwright and development without R2 settings get the real browser flow: presigned PUT, then GET.
 * Like R2, an upload URL only accepts the signed type and size until it expires. Objects are lost
 * when the process stops, except `bundled` ones (the demo seed's photos), which are read from files.
 */
export class InMemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, StoredObject & { bytes: Buffer }>();
  private readonly grants = new Map<string, Grant>();
  private readonly clock: Clock;
  private readonly basePath: string;
  private readonly bundled: (key: string) => StoredObjectContent | null;

  /**
   * `basePath` is where `inMemoryStorageRoutes` are mounted, e.g. "/api/v1/__storage__". `bundled` serves
   * objects that ship with the app (read-only), for keys nothing has been uploaded to.
   */
  constructor(options: { clock: Clock; basePath: string; bundled?: (key: string) => StoredObjectContent | null }) {
    this.clock = options.clock;
    this.basePath = options.basePath;
    this.bundled = options.bundled ?? (() => null);
  }

  /** The object at `key`: uploaded, or bundled with the app. */
  find(key: string): (StoredObject & { bytes: Uint8Array }) | null {
    const uploaded = this.objects.get(key);
    if (uploaded) return uploaded;
    const bundled = this.bundled(key);
    return bundled ? { ...bundled, size: bundled.bytes.length } : null;
  }

  async presignUpload({ key, contentType, size, expiresAt }: Parameters<ObjectStorage["presignUpload"]>[0]): Promise<PresignedUpload> {
    const token = randomBytes(16).toString("base64url");
    this.grants.set(token, { key, contentType, size, expiresAt });
    return { url: `${this.publicUrl(key)}?upload=${token}`, headers: { "Content-Type": contentType } };
  }

  async head(key: string): Promise<StoredObject | null> {
    const object = this.find(key);
    return object ? { contentType: object.contentType, size: object.size } : null;
  }

  async read(key: string): Promise<StoredObjectContent | null> {
    const object = this.find(key);
    return object ? { contentType: object.contentType, bytes: object.bytes } : null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  publicUrl(key: string): string {
    return `${this.basePath}/${key}`;
  }

  /** Stores a PUT to a presigned URL, or says why storage refuses it. */
  receive(key: string, token: unknown, contentType: string | undefined, bytes: Buffer): "ok" | "refused" {
    const grant = typeof token === "string" ? this.grants.get(token) : undefined;
    if (!grant || grant.key !== key || this.clock.now() >= grant.expiresAt) return "refused";
    if (contentType !== grant.contentType || bytes.length !== grant.size) return "refused";
    this.objects.set(key, { contentType, size: bytes.length, bytes });
    return "ok";
  }
}

function objectKey(req: Request): string {
  const segments = (req.params as { key?: string[] }).key ?? [];
  return segments.join("/");
}

/** Plays the storage service for `InMemoryStorage`: accepts presigned PUTs and serves objects. */
export function inMemoryStorageRoutes(storage: InMemoryStorage): Router {
  const router = Router();

  router.put("/*key", express.raw({ type: () => true, limit: "50mb" }), (req, res) => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const outcome = storage.receive(objectKey(req), req.query.upload, req.get("Content-Type"), bytes);
    if (outcome === "refused") {
      throw new AppError(403, CommonErrorCode.Forbidden, "Upload refused: the URL has expired, or the type or size differs.");
    }
    res.status(200).end();
  });

  router.get("/*key", (req, res) => {
    const object = storage.find(objectKey(req));
    if (!object) throw new AppError(404, CommonErrorCode.NotFound, "There is no such photo.");
    res.status(200).type(object.contentType).send(Buffer.from(object.bytes));
  });

  return router;
}
