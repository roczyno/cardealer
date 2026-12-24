import type { RequestHandler } from "express";
import type { Logger } from "../logger.ts";
import { currentRequestId } from "./request-context.ts";

/** Logs one line per request when its response finishes. Mount after `requestContext`. */
export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    const requestId = currentRequestId();
    res.on("finish", () => {
      const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
      logger[level](
        {
          requestId,
          req: { method: req.method, url: req.originalUrl, headers: req.headers },
          res: { statusCode: res.statusCode },
          responseTimeMs: Math.round((performance.now() - started) * 100) / 100,
        },
        "request completed",
      );
    });
    next();
  };
}
