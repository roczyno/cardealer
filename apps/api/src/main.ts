// Process entry point: validate config, compose the app, listen, shut down cleanly.
import type { AddressInfo } from "node:net";
import { createApp } from "./app.ts";
import { InvalidConfigError, loadConfig, type Config } from "./config.ts";
import { buildContainer } from "./container.ts";
import { createLogger } from "./logger.ts";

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
const app = createApp(deps);

const server = app.listen(config.API_PORT, () => {
  const { port } = server.address() as AddressInfo;
  deps.logger.info({ port, env: config.NODE_ENV }, "API listening");
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  deps.logger.info({ signal }, "shutting down");
  server.close();
  await deps.db.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
