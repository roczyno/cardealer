import { Writable } from "node:stream";
import request from "supertest";
import { createApp } from "../../src/app.ts";
import { FakeAiClient } from "../../src/adapters/ai/fake-ai-client.ts";
import { RecordingAuctionEvents } from "../../src/adapters/auction-events/recording-auction-events.ts";
import { SocketIoAuctionEvents } from "../../src/adapters/auction-events/socket-io-auction-events.ts";
import { ControllableClock } from "../../src/adapters/clock/controllable-clock.ts";
import { RecordingEmailOutbox } from "../../src/adapters/email/recording-email-outbox.ts";
import { RecordingErrorReporter } from "../../src/adapters/error-reporter/recording-error-reporter.ts";
import { FAKE_PAYSTACK_PATH, FakePaystack } from "../../src/adapters/payments/fake-paystack.ts";
import { InMemoryJobQueue } from "../../src/adapters/job-queue/in-memory-job-queue.ts";
import { InMemoryStorage } from "../../src/adapters/storage/in-memory-storage.ts";
import { readDemoPhoto } from "../../src/modules/demo/demo-photos.ts";
import { loadConfig } from "../../src/config.ts";
import { buildContainer, IN_MEMORY_STORAGE_PATH, type DependencyOverrides } from "../../src/container.ts";
import { createDatabaseClient, type Database } from "../../src/db/client.ts";
import { createLogger } from "../../src/logger.ts";
import type { RatingEvent } from "../../src/modules/ratings/rating-events.ts";
import type { SaleEvent } from "../../src/modules/sales/sale-events.ts";
import { RealtimeServer } from "../../src/realtime/realtime-server.ts";

let sharedDb: Database | undefined;

/** The Paystack secret key test apps are configured with: webhooks must be signed with it. */
export const TEST_PAYSTACK_SECRET_KEY = "sk_test_0123456789abcdef0123456789abcdef";

/** One Prisma client per test file, pointed at this worker's own database. */
export function testDatabase(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("worker-setup did not set DATABASE_URL");
  sharedDb ??= createDatabaseClient(url);
  return sharedDb;
}

/** Empties every table (keeping the schema) so each test starts from a clean database. */
export async function resetTestDatabase() {
  const db = testDatabase();
  const tables = await db.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(", ");
  await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export async function closeTestDatabase() {
  await sharedDb?.$disconnect();
  sharedDb = undefined;
}

/** Captures every pino line the app writes, parsed as JSON. */
export class LogCapture {
  readonly lines: Array<Record<string, unknown>> = [];
  readonly stream = new Writable({
    write: (chunk: Buffer, _encoding, done) => {
      for (const line of chunk.toString().split("\n")) {
        if (line.trim()) this.lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  get raw() {
    return this.lines.map((line) => JSON.stringify(line)).join("\n");
  }
}

export interface TestAppOptions {
  /** Extra or overriding environment variables for the app's config. */
  env?: Record<string, string>;
  /** Replace any adapter, e.g. a database that cannot be reached. */
  deps?: DependencyOverrides;
}

/**
 * Builds the real app through the composition root, with the outside world replaced by
 * test adapters: a recording email outbox, a controllable clock, in-memory photo storage (served by the
 * app, so tests PUT to presigned URLs like the browser), a scriptable AI client, a fake Paystack (`paystack`), captured logs, recorded Auction events (what
 * was announced after commit) and an in-memory job queue that runs jobs only when the test says so,
 * against the clock (`app.jobs.runDue()`, `runScheduled()`, `run(name, data)`). `errors` records what would go to Sentry. `saleEvents` records every
 * Sale event published on the real hook (its real subscribers still run); `ratingEvents` likewise for Ratings.
 */
export function createTestApp(options: TestAppOptions = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    API_PORT: "0",
    DATABASE_URL: process.env.DATABASE_URL,
    CORS_ORIGINS: "http://localhost:5173",
    LOG_LEVEL: "info",
    // Lowest bcrypt cost: hashing stays real but fast.
    PASSWORD_HASH_ROUNDS: "4",
    // Signs (and checks) Paystack webhooks; Paystack itself is the fake below.
    PAYSTACK_SECRET_KEY: TEST_PAYSTACK_SECRET_KEY,
    ...options.env,
  });
  const logs = new LogCapture();
  const outbox = new RecordingEmailOutbox();
  const clock = new ControllableClock(new Date("2026-01-01T09:00:00.000Z"));
  const ai = new FakeAiClient();
  const storage = new InMemoryStorage({ clock, basePath: IN_MEMORY_STORAGE_PATH, bundled: readDemoPhoto });
  const errors = new RecordingErrorReporter();
  const logger = createLogger(config, logs.stream, errors);
  const realtime = new RealtimeServer({ config, logger });
  const auctionEvents = new RecordingAuctionEvents(new SocketIoAuctionEvents({ realtime, clock }));
  const jobs = new InMemoryJobQueue(clock);
  const paystack = new FakePaystack({ checkoutUrl: `${config.WEB_APP_URL}${FAKE_PAYSTACK_PATH}`, now: () => clock.now() });
  const deps = buildContainer(config, {
    db: testDatabase(),
    email: outbox,
    clock,
    ai,
    storage,
    auctionEvents,
    jobs,
    logger,
    errorReporter: errors,
    realtime,
    payments: paystack,
    ...options.deps,
  });
  const saleEvents: SaleEvent[] = [];
  deps.saleEvents.subscribe((event) => {
    saleEvents.push(event);
  });
  const ratingEvents: RatingEvent[] = [];
  deps.ratingEvents.subscribe((event) => {
    ratingEvents.push(event);
  });
  const app = createApp(deps);
  return {
    app,
    http: request(app),
    deps,
    outbox,
    clock,
    storage,
    ai,
    logs,
    errors,
    auctionEvents,
    jobs,
    saleEvents,
    ratingEvents,
    paystack,
  };
}
