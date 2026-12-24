import type { ErrorReportContext, ErrorReporter } from "../../ports/error-reporter.ts";

export interface ErrorReport extends ErrorReportContext {
  error: unknown;
}

/** Keeps every report in memory. For tests. */
export class RecordingErrorReporter implements ErrorReporter {
  readonly reports: ErrorReport[] = [];

  capture(error: unknown, context: ErrorReportContext): void {
    this.reports.push({ error, ...context });
  }

  async flush(): Promise<void> {}
}
