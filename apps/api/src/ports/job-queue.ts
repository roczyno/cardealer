/** A job's payload: plain JSON, since it is stored in the queue. */
export type JobData = Record<string, unknown>;

export interface JobDefinition<T extends JobData = JobData> {
  /** Unique queue name: letters, digits, `-`, `_`, `.` or `/` (e.g. "auction-close"). */
  name: string;
  /**
   * Does the work. May run more than once for one job (a retry after a crash or an error, a duplicate
   * send), and late: it must be idempotent and re-check the database rather than trust `data`.
   * Throwing fails the attempt; the queue retries it.
   */
  handler: (data: T) => Promise<void>;
  /** Also run it on this cron schedule (UTC), e.g. "* * * * *" for every minute. One run per tick across instances. */
  cron?: string;
  /** Also run it once whenever the queue starts (e.g. a recovery sweep). */
  runAtStartup?: boolean;
}

/**
 * Background jobs (ADR-0005): pg-boss in production, an in-memory queue driven by the test clock in
 * tests. Each module declares its jobs as `JobDefinition`s returned by a `<module>Jobs(deps)` function,
 * listed in `src/jobs.ts`; anything may `send`. See README.md, "Development > API conventions".
 */
export interface JobQueue {
  /** Declares a job. Call before `start`; each name once. */
  define<T extends JobData>(definition: JobDefinition<T>): void;
  /** Queues one run of `name` with `data`, at `runAt` (default: as soon as possible). */
  send(name: string, data: JobData, options?: { runAt?: Date }): Promise<void>;
  /** Begins working jobs, sets up cron schedules and queues the `runAtStartup` jobs. */
  start(): Promise<void>;
  /** Stops taking new jobs and waits briefly for running ones. */
  stop(): Promise<void>;
}
