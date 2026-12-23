/** What a report says besides the error itself. */
export interface ErrorReportContext {
  /** The id of the request being handled (its `X-Request-Id`), if any. */
  requestId?: string;
  /** The log message the error was logged with, e.g. "unhandled error" or "Job failed". */
  message?: string;
}

/**
 * Sends unexpected errors to an error tracker. Adapters: Sentry (when SENTRY_DSN is set), a no-op
 * (otherwise), and a recording one (tests). The logger reports every error-level line that carries an
 * `err`, so code reports an error by logging it: `logger.error({ err }, "...")`.
 */
export interface ErrorReporter {
  capture(error: unknown, context: ErrorReportContext): void;
  /** Delivers reports still in flight (on shutdown). */
  flush(timeoutMs: number): Promise<void>;
}
