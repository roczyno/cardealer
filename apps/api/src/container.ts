import { SystemClock } from "./adapters/clock/system-clock.ts";
import { ConsoleEmailSender } from "./adapters/email/console-email-sender.ts";
import { RecordingEmailOutbox } from "./adapters/email/recording-email-outbox.ts";
import type { Config } from "./config.ts";
import { createDatabaseClient, type Database } from "./db/client.ts";
import { createLogger, type Logger } from "./logger.ts";
import type { Clock } from "./ports/clock.ts";
import type { EmailSender } from "./ports/email-sender.ts";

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
}

/** Composition root: picks an adapter for every port. Tests pass overrides. */
export function buildContainer(config: Config, overrides: Partial<Omit<Dependencies, "config">> = {}): Dependencies {
  const logger = overrides.logger ?? createLogger(config);
  return {
    config,
    logger,
    db: overrides.db ?? createDatabaseClient(config.DATABASE_URL),
    // Test-mode servers (e.g. for Playwright) record email so tests can read it back.
    email: overrides.email ?? (config.NODE_ENV === "test" ? new RecordingEmailOutbox() : new ConsoleEmailSender(logger)),
    clock: overrides.clock ?? new SystemClock(),
  };
}
