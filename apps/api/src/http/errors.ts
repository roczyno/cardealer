import { CommonErrorCode } from "@cardealer/contracts";

/**
 * Throw an AppError for any expected failure; the error handler turns it into
 * `{ message, code, details? }` with its status (and `headers`, if any). Business errors are always 4xx.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  /** Extra response headers, e.g. Retry-After. */
  headers?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 429 with a `Retry-After` header (whole seconds) and `details.retryAfterSeconds`. */
export class RateLimitedError extends AppError {
  constructor(retryAfterSeconds: number) {
    super(429, CommonErrorCode.RateLimited, "Too many requests. Please wait and try again.", { retryAfterSeconds });
    this.name = "RateLimitedError";
    this.headers = { "Retry-After": String(retryAfterSeconds) };
  }
}
