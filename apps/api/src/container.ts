import { AnthropicAiClient } from "./adapters/ai/anthropic-ai-client.ts";
import { FakeAiClient } from "./adapters/ai/fake-ai-client.ts";
import { SocketIoAuctionEvents } from "./adapters/auction-events/socket-io-auction-events.ts";
import { SystemClock } from "./adapters/clock/system-clock.ts";
import { NoopErrorReporter } from "./adapters/error-reporter/noop-error-reporter.ts";
import { SentryErrorReporter } from "./adapters/error-reporter/sentry-error-reporter.ts";
import { ConsoleEmailSender } from "./adapters/email/console-email-sender.ts";
import { RecordingEmailOutbox } from "./adapters/email/recording-email-outbox.ts";
import { ResendEmailSender } from "./adapters/email/resend-email-sender.ts";
import { FAKE_PAYSTACK_PATH, FakePaystack } from "./adapters/payments/fake-paystack.ts";
import { PaystackGateway } from "./adapters/payments/paystack-gateway.ts";
import { PgBossJobQueue } from "./adapters/job-queue/pg-boss-job-queue.ts";
import { FakeGoogleIdTokenVerifier } from "./adapters/google/fake-google-verifier.ts";
import { GoogleJwtVerifier } from "./adapters/google/google-jwt-verifier.ts";
import { InMemoryStorage } from "./adapters/storage/in-memory-storage.ts";
import { R2Storage } from "./adapters/storage/r2-storage.ts";
import { readDemoPhoto } from "./modules/demo/demo-photos.ts";
import type { Config } from "./config.ts";
import { createDatabaseClient, type Database } from "./db/client.ts";
import { jobDefinitions } from "./jobs.ts";
import { createLogger, type Logger } from "./logger.ts";
import { EventBus } from "./events/event-bus.ts";
import { auctionJobScheduler } from "./modules/auctions/auction-jobs.ts";
import { auctionEventSubscribers } from "./modules/auctions/auction-subscribers.ts";
import { createConversationEvents, type ConversationEvents } from "./modules/conversations/conversation-events.ts";
import { conversationEventSubscribers } from "./modules/conversations/conversation-subscribers.ts";
import { createRatingEvents, type RatingEvents } from "./modules/ratings/rating-events.ts";
import { ratingEventSubscribers } from "./modules/ratings/rating-subscribers.ts";
import { createSaleEvents, type SaleEvents } from "./modules/sales/sale-events.ts";
import { saleEventSubscribers } from "./modules/sales/sale-subscribers.ts";
import { RealtimeServer } from "./realtime/realtime-server.ts";
import type { AiClient } from "./ports/ai-client.ts";
import type { AuctionEvent, AuctionEvents } from "./ports/auction-events.ts";
import type { AuctionScheduler } from "./ports/auction-scheduler.ts";
import type { Clock } from "./ports/clock.ts";
import type { EmailSender } from "./ports/email-sender.ts";
import type { ErrorReporter } from "./ports/error-reporter.ts";
import type { JobQueue } from "./ports/job-queue.ts";
import type { GoogleIdTokenVerifier } from "./ports/google-id-token-verifier.ts";
import type { ObjectStorage } from "./ports/object-storage.ts";
import type { PaymentGateway } from "./ports/payment-gateway.ts";
import type { Realtime } from "./ports/realtime.ts";

/**
 * Everything the app needs from the outside world. Add each new port here
 * (storage, payments, AI client, ...) with its production adapter below.
 */
export interface Dependencies {
  config: Config;
  /** Error-level lines carrying an `err` also go to `errorReporter`. */
  logger: Logger;
  /** Sentry when SENTRY_DSN is set; otherwise errors are only logged. */
  errorReporter: ErrorReporter;
  db: Database;
  email: EmailSender;
  clock: Clock;
  /** Checks Google ID tokens; null when Google sign-in is off. */
  google: GoogleIdTokenVerifier | null;
  /** Photos: presigned uploads straight from the browser. */
  storage: ObjectStorage;
  /**
   * Socket.IO (2.5, ADR-0003): `emit(room, event, message)` only after commit (`realtimeTransaction`).
   * `createServer` attaches it to the HTTP server; until then emits reach nobody.
   */
  realtime: Realtime;
  /**
   * The post-commit Auction hook: Bids, starts and closes, sent to the Auction's Socket.IO room (the
   * AuctionEvents adapter) and then to `auctionEventSubscribers` (Notifications, ...).
   */
  auctionEvents: AuctionEvents;
  /** Background jobs (pg-boss, ADR-0005). Every job is defined in `src/jobs.ts`; `main.ts` starts it. */
  jobs: JobQueue;
  /** Schedules the Auction lifecycle jobs (on `jobs`) when Auctions are created, extended or closed. */
  auctionScheduler: AuctionScheduler;
  /** Null when AI is not configured: every AI feature is then unavailable (and hidden). */
  ai: AiClient | null;
  /**
   * The post-commit Sale hook: "Sale created / Sale state changed / reminder" for Conversations,
   * Notifications and Ratings. Subscribers are listed in `modules/sales/sale-subscribers.ts`.
   */
  saleEvents: SaleEvents;
  /**
   * The post-commit Conversation hook ("New message" for Notifications). Subscribers are listed in
   * `conversationEventSubscribers` (`modules/conversations/conversation-subscribers.ts`).
   */
  conversationEvents: ConversationEvents;
  /**
   * The post-commit Rating hook ("A Rating was received" for Notifications). Subscribers are listed
   * in `ratingEventSubscribers` (`modules/ratings/rating-subscribers.ts`).
   */
  ratingEvents: RatingEvents;
  /**
   * Paystack (spec 4.2): starts and verifies Plan purchases. A `FakePaystack` (with its own checkout page,
   * served by the API) in tests and whenever no secret key is configured.
   */
  payments: PaymentGateway;
}

/**
 * Composition root: picks an adapter for every port and defines every background job on `jobs`
 * (started separately, by `main.ts`). Tests pass overrides.
 */
export type DependencyOverrides = Partial<Omit<Dependencies, "config" | "auctionEvents">> & {
  /** The AuctionEvents adapter: the Auction hook's first subscriber (default: Socket.IO rooms). */
  auctionEvents?: AuctionEvents;
};

export function buildContainer(config: Config, overrides: DependencyOverrides = {}): Dependencies {
  const errorReporter = overrides.errorReporter ?? errorReporterFor(config);
  const logger = overrides.logger ?? createLogger(config, undefined, errorReporter);
  const clock = overrides.clock ?? new SystemClock();
  const jobs = overrides.jobs ?? new PgBossJobQueue({ connectionString: config.DATABASE_URL, logger });
  const realtime = overrides.realtime ?? new RealtimeServer({ config, logger });
  const auctionEvents = new EventBus<AuctionEvent>(logger, {
    failureMessage: "Could not publish an Auction event",
    logContext: (event) => ({ auctionId: event.auctionId }),
  });
  const auctionEventsAdapter = overrides.auctionEvents ?? new SocketIoAuctionEvents({ realtime, clock });
  auctionEvents.subscribe((event) => auctionEventsAdapter.publish(event));
  const deps: Dependencies = {
    config,
    logger,
    errorReporter,
    db: overrides.db ?? createDatabaseClient(config.DATABASE_URL),
    email: overrides.email ?? emailSender(config, logger),
    clock,
    google: overrides.google !== undefined ? overrides.google : googleVerifier(config, clock),
    storage: overrides.storage ?? objectStorage(config, clock),
    realtime,
    auctionEvents,
    jobs,
    auctionScheduler: overrides.auctionScheduler ?? auctionJobScheduler(jobs),
    ai: overrides.ai !== undefined ? overrides.ai : aiClient(config),
    saleEvents: overrides.saleEvents ?? createSaleEvents(logger),
    conversationEvents: overrides.conversationEvents ?? createConversationEvents(logger),
    ratingEvents: overrides.ratingEvents ?? createRatingEvents(logger),
    payments: overrides.payments ?? paymentGateway(config, clock),
  };
  for (const definition of jobDefinitions(deps)) jobs.define(definition);
  for (const subscriber of auctionEventSubscribers(deps)) auctionEvents.subscribe(subscriber);
  for (const subscriber of saleEventSubscribers(deps)) deps.saleEvents.subscribe(subscriber);
  for (const subscriber of conversationEventSubscribers(deps)) deps.conversationEvents.subscribe(subscriber);
  for (const subscriber of ratingEventSubscribers(deps)) deps.ratingEvents.subscribe(subscriber);
  return deps;
}

/** Sentry when a DSN is configured (outside tests), tagged with the release and environment. */
function errorReporterFor(config: Config): ErrorReporter {
  if (config.NODE_ENV === "test" || !config.sentry) return new NoopErrorReporter();
  return new SentryErrorReporter({ ...config.sentry, environment: config.sentry.environment ?? config.NODE_ENV });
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

/**
 * Paystack when a secret key is configured (always in production), except on test-mode servers; otherwise
 * the fake, whose checkout page the API serves at FAKE_PAYSTACK_PATH (reached through the web origin).
 */
function paymentGateway(config: Config, clock: Clock): PaymentGateway {
  if (config.NODE_ENV !== "test" && config.PAYSTACK_SECRET_KEY) {
    return new PaystackGateway({ secretKey: config.PAYSTACK_SECRET_KEY, baseUrl: config.PAYSTACK_BASE_URL });
  }
  return new FakePaystack({ checkoutUrl: `${config.WEB_APP_URL}${FAKE_PAYSTACK_PATH}`, now: () => clock.now() });
}

/** Where `InMemoryStorage` is served (see `createApp`). */
export const IN_MEMORY_STORAGE_PATH = "/api/v1/__storage__";

/** R2 when configured (always in production); otherwise in memory, served by the API itself. */
function objectStorage(config: Config, clock: Clock): ObjectStorage {
  if (config.r2) return new R2Storage(config.r2);
  return new InMemoryStorage({ clock, basePath: IN_MEMORY_STORAGE_PATH, bundled: readDemoPhoto });
}
