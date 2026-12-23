import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const currentRequestId = (): string | undefined => storage.getStore()?.requestId;

// Honour a caller's id only if it is safe to echo and to log.
const WELL_FORMED_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/** Assigns the request id, echoes it as `X-Request-Id`, and runs the rest of the request in its context. */
export const requestContext: RequestHandler = (req, res, next) => {
  const incoming = req.get("x-request-id");
  const requestId = incoming && WELL_FORMED_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-Id", requestId);
  storage.run({ requestId }, next);
};
