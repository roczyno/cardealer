import * as Sentry from "@sentry/node";
import type { ErrorReportContext, ErrorReporter } from "../../ports/error-reporter.ts";

export interface SentryOptions {
  dsn: string;
  /** The deployed version, e.g. the git commit; events are grouped by it. */
  release?: string;
  environment: string;
}

/**
 * Reports to Sentry. Each event is tagged `request_id` (when there is one) so it can be matched with
 * the response's X-Request-Id and the logs. Only errors are sent: no tracing, no request bodies or PII.
 */
export class SentryErrorReporter implements ErrorReporter {
  constructor(options: SentryOptions) {
    Sentry.init({
      dsn: options.dsn,
      release: options.release,
      environment: options.environment,
      // Nothing about the user or the request beyond the error: cookies, headers, bodies and query
      // strings can hold tokens and personal data.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
    });
  }

  capture(error: unknown, context: ErrorReportContext): void {
    Sentry.withScope((scope) => {
      if (context.requestId) scope.setTag("request_id", context.requestId);
      if (context.message) scope.setExtra("log_message", context.message);
      Sentry.captureException(error);
    });
  }

  async flush(timeoutMs: number): Promise<void> {
    await Sentry.flush(timeoutMs);
  }
}
