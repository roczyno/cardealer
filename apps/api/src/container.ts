import { NoOpAuctionEvents } from "./adapters/auction-events/no-op-auction-events.ts";
import { SystemClock } from "./adapters/clock/system-clock.ts";
import { ConsoleEmailSender } from "./adapters/email/console-email-sender.ts";
import { RecordingEmailOutbox } from "./adapters/email/recording-email-outbox.ts";
import { ResendEmailSender } from "./adapters/email/resend-email-sender.ts";
import { PgBossJobQueue } from "./adapters/job-queue/pg-boss-job-queue.ts";
import type { Config } from "./config.ts";
import { createDatabaseClient, type Database } from "./db/client.ts";
import { jobDefinitions } from "./jobs.ts";
import { createLogger, type Logger } from "./logger.ts";
import { auctionJobScheduler } from "./modules/auctions/auction-jobs.ts";
import type { AuctionEvents } from "./ports/auction-events.ts";
import type { AuctionScheduler } from "./ports/auction-scheduler.ts";
import type { Clock } from "./ports/clock.ts";
import type { EmailSender } from "./ports/email-sender.ts";
import type { JobQueue } from "./ports/job-queue.ts";

/**
 * Everything the app needs from the outside world. Add each new port here
 * (storage, payments, AI client, ...) with its production adapter below.
 */
export interface Dependencies {
  config: Config;
  logger: Logger;
  db: Database;
  email: EmailSender;
  clock: Clock;
  /** Post-commit announcements of Bids and closes (Socket.IO in 2.5). */
  auctionEvents: AuctionEvents;
  /** Background jobs (pg-boss, ADR-0005). Every job is defined in `src/jobs.ts`; `main.ts` starts it. */
  jobs: JobQueue;
  /** Schedules the Auction lifecycle jobs (on `jobs`) when Auctions are created, extended or closed. */
  auctionScheduler: AuctionScheduler;
}

/**
 * Composition root: picks an adapter for every port and defines every background job on `jobs`
 * (started separately, by `main.ts`). Tests pass overrides.
 */
export function buildContainer(config: Config, overrides: Partial<Omit<Dependencies, "config">> = {}): Dependencies {
  const logger = overrides.logger ?? createLogger(config);
  const jobs = overrides.jobs ?? new PgBossJobQueue({ connectionString: config.DATABASE_URL, logger });
  const deps: Dependencies = {
    config,
    logger,
    db: overrides.db ?? createDatabaseClient(config.DATABASE_URL),
    email: overrides.email ?? emailSender(config, logger),
    clock: overrides.clock ?? new SystemClock(),
    auctionEvents: overrides.auctionEvents ?? new NoOpAuctionEvents(),
    jobs,
    auctionScheduler: overrides.auctionScheduler ?? auctionJobScheduler(jobs),
  };
  for (const definition of jobDefinitions(deps)) jobs.define(definition);
  return deps;
}

/** Test-mode servers (e.g. for Playwright) record email so tests can read it back; Resend when configured; else the log. */
function emailSender(config: Config, logger: Logger): EmailSender {
  if (config.NODE_ENV === "test") return new RecordingEmailOutbox();
  if (config.RESEND_API_KEY) return new ResendEmailSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM });
  return new ConsoleEmailSender(logger);
}
