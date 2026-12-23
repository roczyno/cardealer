import { NoOpAuctionEvents } from "./adapters/auction-events/no-op-auction-events.ts";
import { NoOpAuctionScheduler } from "./adapters/auction-scheduler/no-op-auction-scheduler.ts";
import { SystemClock } from "./adapters/clock/system-clock.ts";
import { ConsoleEmailSender } from "./adapters/email/console-email-sender.ts";
import { RecordingEmailOutbox } from "./adapters/email/recording-email-outbox.ts";
import { ResendEmailSender } from "./adapters/email/resend-email-sender.ts";
import { InMemoryStorage } from "./adapters/storage/in-memory-storage.ts";
import { R2Storage } from "./adapters/storage/r2-storage.ts";
import type { Config } from "./config.ts";
import { createDatabaseClient, type Database } from "./db/client.ts";
import { createLogger, type Logger } from "./logger.ts";
import type { AuctionEvents } from "./ports/auction-events.ts";
import type { AuctionScheduler } from "./ports/auction-scheduler.ts";
import type { Clock } from "./ports/clock.ts";
import type { EmailSender } from "./ports/email-sender.ts";
import type { ObjectStorage } from "./ports/object-storage.ts";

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
  /** Photos: presigned uploads straight from the browser. */
  storage: ObjectStorage;
  /** Post-commit announcements of Bids and closes (Socket.IO in 2.5). */
  auctionEvents: AuctionEvents;
  /** The Auction lifecycle jobs (pg-boss in #22), told when an end time moves. */
  auctionScheduler: AuctionScheduler;
}

/** Composition root: picks an adapter for every port. Tests pass overrides. */
export function buildContainer(config: Config, overrides: Partial<Omit<Dependencies, "config">> = {}): Dependencies {
  const logger = overrides.logger ?? createLogger(config);
  const clock = overrides.clock ?? new SystemClock();
  return {
    config,
    logger,
    db: overrides.db ?? createDatabaseClient(config.DATABASE_URL),
    email: overrides.email ?? emailSender(config, logger),
    clock,
    storage: overrides.storage ?? objectStorage(config, clock),
    auctionEvents: overrides.auctionEvents ?? new NoOpAuctionEvents(),
    auctionScheduler: overrides.auctionScheduler ?? new NoOpAuctionScheduler(),
  };
}

/** Test-mode servers (e.g. for Playwright) record email so tests can read it back; Resend when configured; else the log. */
function emailSender(config: Config, logger: Logger): EmailSender {
  if (config.NODE_ENV === "test") return new RecordingEmailOutbox();
  if (config.RESEND_API_KEY) return new ResendEmailSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM });
  return new ConsoleEmailSender(logger);
}

/** Where `InMemoryStorage` is served (see `createApp`). */
export const IN_MEMORY_STORAGE_PATH = "/api/v1/__storage__";

/** R2 when configured (always in production); otherwise in memory, served by the API itself. */
function objectStorage(config: Config, clock: Clock): ObjectStorage {
  if (config.r2) return new R2Storage(config.r2);
  return new InMemoryStorage({ clock, basePath: IN_MEMORY_STORAGE_PATH });
}
