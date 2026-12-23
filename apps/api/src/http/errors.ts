/**
 * Throw an AppError for any expected failure; the error handler turns it into
 * `{ message, code, details? }` with its status. Business errors are always 4xx.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
