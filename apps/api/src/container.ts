import { AnthropicAiClient } from "./adapters/ai/anthropic-ai-client.ts";
import { FakeAiClient } from "./adapters/ai/fake-ai-client.ts";
import { NoOpAuctionEvents } from "./adapters/auction-events/no-op-auction-events.ts";
import { NoOpAuctionScheduler } from "./adapters/auction-scheduler/no-op-auction-scheduler.ts";
import { SystemClock } from "./adapters/clock/system-clock.ts";
import { ConsoleEmailSender } from "./adapters/email/console-email-sender.ts";
import { RecordingEmailOutbox } from "./adapters/email/recording-email-outbox.ts";
import { ResendEmailSender } from "./adapters/email/resend-email-sender.ts";
import { FakeGoogleIdTokenVerifier } from "./adapters/google/fake-google-verifier.ts";
import { GoogleJwtVerifier } from "./adapters/google/google-jwt-verifier.ts";
import type { Config } from "./config.ts";
import { createDatabaseClient, type Database } from "./db/client.ts";
import { createLogger, type Logger } from "./logger.ts";
import type { AiClient } from "./ports/ai-client.ts";
import type { AuctionEvents } from "./ports/auction-events.ts";
import type { AuctionScheduler } from "./ports/auction-scheduler.ts";
import type { Clock } from "./ports/clock.ts";
import type { EmailSender } from "./ports/email-sender.ts";
import type { GoogleIdTokenVerifier } from "./ports/google-id-token-verifier.ts";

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
  /** Checks Google ID tokens; null when Google sign-in is off. */
  google: GoogleIdTokenVerifier | null;
  /** Post-commit announcements of Bids and closes (Socket.IO in 2.5). */
  auctionEvents: AuctionEvents;
  /** The Auction lifecycle jobs (pg-boss in #22), told when an end time moves. */
  auctionScheduler: AuctionScheduler;
  /** Null when AI is not configured: every AI feature is then unavailable (and hidden). */
  ai: AiClient | null;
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
    google: overrides.google !== undefined ? overrides.google : googleVerifier(config, clock),
    auctionEvents: overrides.auctionEvents ?? new NoOpAuctionEvents(),
    auctionScheduler: overrides.auctionScheduler ?? new NoOpAuctionScheduler(),
    ai: overrides.ai !== undefined ? overrides.ai : aiClient(config),
  };
}

/**
 * Test-mode servers accept fake Google tokens (Playwright cannot sign in at Google), whether or not a
 * client id is set; otherwise Google's real tokens, when a client id is configured.
 */
function googleVerifier(config: Config, clock: Clock): GoogleIdTokenVerifier | null {
  if (config.NODE_ENV === "test") return new FakeGoogleIdTokenVerifier();
  if (config.GOOGLE_CLIENT_ID) return new GoogleJwtVerifier({ clientId: config.GOOGLE_CLIENT_ID, clock });
  return null;
}

/** Test-mode servers (e.g. for Playwright) get the scriptable fake; otherwise Claude when a key is set. */
function aiClient(config: Config): AiClient | null {
  if (config.NODE_ENV === "test") return new FakeAiClient();
  if (config.ANTHROPIC_API_KEY) {
    return new AnthropicAiClient({ apiKey: config.ANTHROPIC_API_KEY, timeoutMs: config.AI_TIMEOUT_SECONDS * 1000 });
  }
  return null;
}

/** Test-mode servers (e.g. for Playwright) record email so tests can read it back; Resend when configured; else the log. */
function emailSender(config: Config, logger: Logger): EmailSender {
  if (config.NODE_ENV === "test") return new RecordingEmailOutbox();
  if (config.RESEND_API_KEY) return new ResendEmailSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM });
  return new ConsoleEmailSender(logger);
}
