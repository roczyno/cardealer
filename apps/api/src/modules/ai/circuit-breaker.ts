import type { Clock } from "../../ports/clock.ts";

/** Consecutive failures after which AI is treated as down. */
export const FAILURES_BEFORE_OPEN = 3;
/** How long AI stays "down" before the next request is allowed to try again. */
export const OPEN_FOR_MS = 60_000;

export interface CircuitBreaker {
  /** False while AI is treated as down: features are hidden and calls are refused without trying. */
  isClosed(): boolean;
  recordSuccess(): void;
  recordFailure(): void;
}

/**
 * Stops sending requests to an AI service that keeps failing, so users get a fast "unavailable" (and the
 * web app hides AI features) instead of waiting on timeouts. In memory, per API instance.
 */
export function circuitBreaker(clock: Clock): CircuitBreaker {
  let consecutiveFailures = 0;
  let openUntil = 0;
  return {
    isClosed: () => clock.now().getTime() >= openUntil,
    recordSuccess() {
      consecutiveFailures = 0;
    },
    recordFailure() {
      consecutiveFailures += 1;
      if (consecutiveFailures >= FAILURES_BEFORE_OPEN) {
        openUntil = clock.now().getTime() + OPEN_FOR_MS;
        consecutiveFailures = 0;
      }
    },
  };
}
