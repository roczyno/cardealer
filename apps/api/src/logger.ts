import { pino, type DestinationStream, type Logger } from "pino";
import type { Config } from "./config.ts";
import { currentRequestId } from "./http/request-context.ts";

export type { Logger };

/** Paths whose values never reach the logs. Extend when you log a new kind of secret. */
export const redactedPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  "*.password",
  "*.newPassword",
  "*.currentPassword",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.secret",
  "*.apiKey",
];

/**
 * JSON logger. Every line written while handling a request carries its `requestId`,
 * wherever in the code it is logged from.
 */
export function createLogger(config: Pick<Config, "LOG_LEVEL">, destination?: DestinationStream): Logger {
  return pino(
    {
      level: config.LOG_LEVEL,
      base: { service: "api" },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: redactedPaths, censor: "[REDACTED]" },
      mixin: () => {
        const requestId = currentRequestId();
        return requestId ? { requestId } : {};
      },
    },
    destination,
  );
}
