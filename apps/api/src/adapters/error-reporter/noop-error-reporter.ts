import type { ErrorReporter } from "../../ports/error-reporter.ts";

/** Without SENTRY_DSN errors are only logged. */
export class NoopErrorReporter implements ErrorReporter {
  capture(): void {}

  async flush(): Promise<void> {}
}
