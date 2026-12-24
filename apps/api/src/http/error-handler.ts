import { CommonErrorCode, type ErrorResponse } from "@cardealer/contracts";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import type { Logger } from "../logger.ts";
import { AppError } from "./errors.ts";

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, CommonErrorCode.NotFound, `Route not found: ${req.method} ${req.path}`));
};

/** Errors raised by express.json() (body-parser) carry a `type` and a 4xx `status`. */
function bodyParserError(error: unknown): { status: number; body: ErrorResponse } | undefined {
  const { type, status } = (error ?? {}) as { type?: unknown; status?: unknown };
  if (typeof type !== "string" || typeof status !== "number" || status < 400 || status >= 500) return undefined;
  if (type === "entity.parse.failed") {
    return { status, body: { message: "The request body is not valid JSON", code: CommonErrorCode.MalformedJson } };
  }
  if (type === "entity.too.large") {
    return { status, body: { message: "The request body is too large", code: CommonErrorCode.PayloadTooLarge } };
  }
  return { status, body: { message: "The request could not be read", code: CommonErrorCode.BadRequest } };
}

/** Turns every error into the shared shape. Unknown errors become a generic 500 and are logged. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    let status: number;
    let body: ErrorResponse;
    const unreadableBody = bodyParserError(error);

    if (error instanceof AppError) {
      status = error.status;
      body = { message: error.message, code: error.code };
      if (error.details !== undefined) body.details = error.details;
    } else if (error instanceof ZodError) {
      status = 400;
      body = {
        message: "The request is invalid",
        code: CommonErrorCode.ValidationFailed,
        details: error.issues.map(({ path, message, code }) => ({ path: path.join("."), message, code })),
      };
    } else if (unreadableBody) {
      ({ status, body } = unreadableBody);
    } else {
      logger.error({ err: error }, "unhandled error");
      status = 500;
      body = { message: "Something went wrong", code: CommonErrorCode.Internal };
    }

    if (res.headersSent) return;
    if (error instanceof AppError && error.headers) res.set(error.headers);
    res.status(status).json(body);
  };
}
