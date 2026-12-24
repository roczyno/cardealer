// Process entry point: validate config, compose the app, listen, shut down cleanly.
import type { AddressInfo } from "node:net";
import { InvalidConfigError, loadConfig, type Config } from "./config.ts";
import { buildContainer } from "./container.ts";
import { createLogger } from "./logger.ts";
import { createServer } from "./server.ts";

let config: Config;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (!(error instanceof InvalidConfigError)) throw error;
  createLogger({ LOG_LEVEL: "info" }).fatal({ issues: error.issues }, "refusing to start: invalid configuration");
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

const deps = buildContainer(config);
// Express and Socket.IO share one HTTP server (and port).
const server = createServer(deps);

// Background jobs first: the queue must accept jobs before the first request schedules any. Starting
// also queues the recovery sweep, which finalises Auctions that came due while the API was down.
await deps.jobs.start();

server.listen(config.API_PORT, () => {
  const { port } = server.address() as AddressInfo;
  deps.logger.info({ port, env: config.NODE_ENV }, "API listening");
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  deps.logger.info({ signal }, "shutting down");
  // Disconnects every socket and closes the HTTP server.
  await deps.realtime.close();
  await deps.jobs.stop();
  await deps.db.$disconnect();
  await deps.errorReporter.flush(2000);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
