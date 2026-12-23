import { PgBoss } from "pg-boss";
import type { Logger } from "../../logger.ts";
import type { JobData, JobDefinition, JobQueue } from "../../ports/job-queue.ts";

export interface PgBossJobQueueOptions {
  connectionString: string;
  logger: Logger;
  /** Postgres schema pg-boss installs its tables into (created on first start). */
  schema?: string;
  /** How often idle workers look for due jobs (default 2 seconds). */
  pollingIntervalSeconds?: number;
}

/**
 * Jobs kept in Postgres by pg-boss (ADR-0005), in the app's own database under the `pgboss` schema,
 * which pg-boss creates and migrates itself on start. A failed handler is retried (pg-boss default:
 * 2 retries) and logged; jobs survive restarts, and a cron schedule fires once per tick across instances.
 */
export class PgBossJobQueue implements JobQueue {
  readonly #boss: PgBoss;
  readonly #logger: Logger;
  readonly #pollingIntervalSeconds: number | undefined;
  readonly #definitions = new Map<string, JobDefinition>();

  constructor({ connectionString, logger, schema = "pgboss", pollingIntervalSeconds }: PgBossJobQueueOptions) {
    this.#boss = new PgBoss({ connectionString, schema, application_name: "cardealer-jobs" });
    this.#logger = logger;
    this.#pollingIntervalSeconds = pollingIntervalSeconds;
    this.#boss.on("error", (error) => logger.error({ err: error }, "Job queue error"));
  }

  define<T extends JobData>(definition: JobDefinition<T>): void {
    if (this.#definitions.has(definition.name)) throw new Error(`Job "${definition.name}" is already defined`);
    this.#definitions.set(definition.name, definition as unknown as JobDefinition);
  }

  async send(name: string, data: JobData, options: { runAt?: Date } = {}): Promise<void> {
    await this.#boss.send(name, data, options.runAt ? { startAfter: options.runAt } : {});
  }

  async start(): Promise<void> {
    await this.#boss.start();
    for (const definition of this.#definitions.values()) {
      await this.#ensureQueue(definition.name);
      await this.#boss.work<JobData>(
        definition.name,
        { pollingIntervalSeconds: this.#pollingIntervalSeconds },
        async (jobs) => {
          for (const job of jobs) {
            try {
              await definition.handler(job.data);
            } catch (error) {
              this.#logger.error({ err: error, job: definition.name, jobId: job.id, attempt: job.retryCount }, "Job failed");
              throw error;
            }
          }
        },
      );
      if (definition.cron) await this.#boss.schedule(definition.name, definition.cron, {}, { tz: "UTC" });
      if (definition.runAtStartup) await this.send(definition.name, {});
    }
  }

  async stop(): Promise<void> {
    await this.#boss.stop({ graceful: true, timeout: 10_000 });
  }

  /** Queues must exist before jobs are sent to them; `createQueue` is not idempotent, so check first. */
  async #ensureQueue(name: string): Promise<void> {
    if (await this.#boss.getQueue(name)) return;
    try {
      await this.#boss.createQueue(name);
    } catch (error) {
      // Another instance may have created it at the same moment.
      if (!(await this.#boss.getQueue(name))) throw error;
    }
  }
}
