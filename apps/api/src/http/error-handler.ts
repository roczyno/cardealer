import { CommonErrorCode, type ErrorResponse } from "@cardealer/contracts";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import type { Logger } from "../logger.ts";
import { AppError } from "./errors.ts";

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, CommonErrorCode.NotFound, `Route not found: ${req.method} ${req.path}`));
};

function isMalformedJson(error: unknown): boolean {
  return error instanceof SyntaxError && (error as { type?: string }).type === "entity.parse.failed";
}

/** Turns every error into the shared shape. Unknown errors become a generic 500 and are logged. */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    let status: number;
    let body: ErrorResponse;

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
    } else if (isMalformedJson(error)) {
      status = 400;
      body = { message: "The request body is not valid JSON", code: CommonErrorCode.MalformedJson };
    } else {
      logger.error({ err: error }, "unhandled error");
      status = 500;
      body = { message: "Something went wrong", code: CommonErrorCode.Internal };
    }

    if (res.headersSent) return;
    res.status(status).json(body);
  };
}
