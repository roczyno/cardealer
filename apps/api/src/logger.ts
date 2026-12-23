import { pino, type DestinationStream, type Logger } from "pino";
import type { Config } from "./config.ts";
import { currentRequestId } from "./http/request-context.ts";
import type { ErrorReporter } from "./ports/error-reporter.ts";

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

const ERROR_LEVEL = 50;

/** The error an error-level log call carries: `logger.error({ err }, msg)` or `logger.error(err, msg)`. */
function loggedError(args: unknown[]): { error: unknown; message?: string } | undefined {
  const [first, second] = args;
  const message = typeof second === "string" ? second : undefined;
  if (first instanceof Error) return { error: first, message: message ?? first.message };
  if (first && typeof first === "object" && "err" in first && first.err !== undefined) return { error: first.err, message };
  return undefined;
}

/**
 * JSON logger. Every line written while handling a request carries its `requestId`,
 * wherever in the code it is logged from. With an `errorReporter`, every error-level (or fatal) line
 * that carries an error is also reported, tagged with the request id.
 */
export function createLogger(
  config: Pick<Config, "LOG_LEVEL">,
  destination?: DestinationStream,
  errorReporter?: ErrorReporter,
): Logger {
  return pino(
    {
      hooks: {
        logMethod(args, method, level) {
          const logged = errorReporter && level >= ERROR_LEVEL ? loggedError(args) : undefined;
          if (logged) {
            try {
              errorReporter?.capture(logged.error, { requestId: currentRequestId(), message: logged.message });
            } catch {
              // Reporting must never break logging.
            }
          }
          method.apply(this, args);
        },
      },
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
