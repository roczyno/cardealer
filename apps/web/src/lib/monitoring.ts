import { ApiError } from "@/api/client";

/** Where unexpected errors go: Sentry when VITE_SENTRY_DSN is set at build time. */
export interface ErrorReporter {
  capture(error: unknown, context: { requestId: string | null }): void;
}

declare global {
  interface Window {
    /**
     * A reporter installed before the app starts (Playwright's `page.addInitScript`) replaces Sentry, so
     * journeys can check what would be reported. Nothing sets it in a real browser.
     */
    __cardealerErrorReporter?: ErrorReporter;
  }
}

let reporter: ErrorReporter | null = null;
// Errors raised while Sentry is still loading are sent once it is ready.
const pending: Array<[unknown, { requestId: string | null }]> = [];

/**
 * Starts error reporting. Sentry is loaded on demand, only when configured, so it costs nothing on the
 * first page load (and nothing at all without a DSN).
 */
export function initMonitoring() {
  if (window.__cardealerErrorReporter) {
    reporter = window.__cardealerErrorReporter;
    return;
  }
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  void import("@sentry/react").then((Sentry) => {
    Sentry.init({
      dsn,
      release: import.meta.env.VITE_SENTRY_RELEASE,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE,
      // Only errors: no tracing, replays, cookies, headers or bodies.
      tracesSampleRate: 0,
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    });
    reporter = {
      capture(error, { requestId }) {
        Sentry.withScope((scope) => {
          if (requestId) scope.setTag("request_id", requestId);
          Sentry.captureException(error);
        });
      },
    };
    for (const [error, context] of pending.splice(0)) reporter.capture(error, context);
  });
}

/**
 * Reports an unexpected error: anything but an API answer below 500 (validation, not found, conflicts
 * and the like are part of normal use). API errors carry the response's request id, so a report can be
 * matched with the API's logs and its own Sentry event.
 */
export function reportError(error: unknown) {
  if (error instanceof ApiError && error.status < 500) return;
  const context = { requestId: error instanceof ApiError ? error.requestId : null };
  if (reporter) reporter.capture(error, context);
  else if (import.meta.env.VITE_SENTRY_DSN && pending.length < 20) pending.push([error, context]);
}
