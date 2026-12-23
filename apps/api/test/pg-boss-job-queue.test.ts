import { afterEach, describe, expect, it } from "vitest";
import { PgBossJobQueue } from "../src/adapters/job-queue/pg-boss-job-queue.ts";
import { createLogger } from "../src/logger.ts";
import { LogCapture } from "./support/test-app.ts";

// The production job queue against this worker's real database. Lifecycle tests use the in-memory
// queue on the test clock; this checks only that pg-boss runs what it is given.

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

describe("PgBossJobQueue", () => {
  let queue: PgBossJobQueue | undefined;
  const logs = new LogCapture();

  function createQueue() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("worker-setup did not set DATABASE_URL");
    queue = new PgBossJobQueue({
      connectionString: url,
      logger: createLogger({ LOG_LEVEL: "info" }, logs.stream),
      pollingIntervalSeconds: 0.5,
    });
    return queue;
  }

  afterEach(async () => {
    await queue?.stop();
    queue = undefined;
  });

  it("runs sent jobs with their data, sets up cron and startup jobs, and retries a failed attempt", async () => {
    const jobs = createQueue();
    const sent = deferred<unknown>();
    const atStartup = deferred<true>();
    const retried = deferred<number>();
    let attempts = 0;
    jobs.define({ name: "test-sent", handler: async (data) => sent.resolve(data) });
    jobs.define({ name: "test-startup", cron: "* * * * *", runAtStartup: true, handler: async () => atStartup.resolve(true) });
    jobs.define({
      name: "test-flaky",
      handler: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("first attempt fails");
        retried.resolve(attempts);
      },
    });

    await jobs.start();
    await jobs.send("test-sent", { auctionId: "a1" }, { runAt: new Date() });
    await jobs.send("test-flaky", {});

    expect(await sent.promise).toEqual({ auctionId: "a1" });
    await atStartup.promise;
    expect(await retried.promise).toBe(2);
    expect(logs.lines).toContainEqual(expect.objectContaining({ msg: "Job failed", job: "test-flaky" }));
  }, 30_000);
});
