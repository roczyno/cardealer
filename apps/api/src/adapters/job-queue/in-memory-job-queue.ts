import type { Clock } from "../../ports/clock.ts";
import type { JobData, JobDefinition, JobQueue } from "../../ports/job-queue.ts";

export interface PendingJob {
  name: string;
  data: JobData;
  runAt: Date;
}

/**
 * Keeps jobs in memory and runs them only when a test says so, against the given (test) clock:
 *
 *     app.clock.set(endsAt);
 *     await app.jobs.runDue();            // every job due by now, as pg-boss would run them
 *     await app.jobs.runScheduled();      // one tick of every cron job (e.g. the minute sweep)
 *     await app.jobs.run("auction-close", { auctionId });   // a direct (e.g. duplicate) run
 */
export class InMemoryJobQueue implements JobQueue {
  readonly pending: PendingJob[] = [];
  readonly #definitions = new Map<string, JobDefinition>();
  readonly #clock: Clock;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  define<T extends JobData>(definition: JobDefinition<T>): void {
    if (this.#definitions.has(definition.name)) throw new Error(`Job "${definition.name}" is already defined`);
    this.#definitions.set(definition.name, definition as unknown as JobDefinition);
  }

  async send(name: string, data: JobData, options: { runAt?: Date } = {}): Promise<void> {
    this.#definition(name);
    this.pending.push({ name, data: structuredClone(data), runAt: options.runAt ?? this.#clock.now() });
  }

  async start(): Promise<void> {
    for (const definition of this.#definitions.values()) {
      if (definition.runAtStartup) await this.send(definition.name, {});
    }
  }

  async stop(): Promise<void> {}

  /** Runs the handler of `name` once with `data`, now, outside the queue. */
  async run(name: string, data: JobData = {}): Promise<void> {
    await this.#definition(name).handler(structuredClone(data));
  }

  /**
   * Runs every queued job whose time has come on the clock, earliest first, including jobs those
   * runs queue for now or earlier. Later jobs stay queued. Returns the jobs that ran.
   */
  async runDue(): Promise<PendingJob[]> {
    const ran: PendingJob[] = [];
    for (;;) {
      const now = this.#clock.now().getTime();
      const due = this.pending
        .filter((job) => job.runAt.getTime() <= now)
        .sort((a, b) => a.runAt.getTime() - b.runAt.getTime())[0];
      if (!due) return ran;
      this.pending.splice(this.pending.indexOf(due), 1);
      await this.run(due.name, due.data);
      ran.push(due);
    }
  }

  /** One tick of every cron schedule: runs each job that has a `cron` once. */
  async runScheduled(): Promise<void> {
    for (const definition of this.#definitions.values()) {
      if (definition.cron) await definition.handler({});
    }
  }

  /** Forgets queued jobs matching `predicate`, as if they had been lost. */
  discard(predicate: (job: PendingJob) => boolean): void {
    for (const job of this.pending.filter(predicate)) this.pending.splice(this.pending.indexOf(job), 1);
  }

  #definition(name: string): JobDefinition {
    const definition = this.#definitions.get(name);
    if (!definition) throw new Error(`No job named "${name}" is defined`);
    return definition;
  }
}
