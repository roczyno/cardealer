import type { Logger } from "../logger.ts";

/** Reacts to an event, after the change it describes has committed. Should be idempotent where it can. */
export type EventSubscriber<E> = (event: E) => void | Promise<void>;

interface EventBusOptions<E> {
  /** Logged (as an error) when a subscriber throws. */
  failureMessage: string;
  /** What identifies the event in that log line, e.g. `{ saleId }`. */
  logContext: (event: E) => Record<string, unknown>;
}

/**
 * A post-commit hook: the module that made a change publishes an event here, and other modules react
 * without the first one knowing them. Subscribers run in order; one failing is logged and does not stop
 * the others, fail the request, or undo the change, which has already committed. The composition root
 * subscribes each hook's list (`<module>EventSubscribers(deps)`).
 */
export class EventBus<E extends { type: string }> {
  readonly #subscribers: EventSubscriber<E>[] = [];
  readonly #logger: Logger;
  readonly #options: EventBusOptions<E>;

  constructor(logger: Logger, options: EventBusOptions<E>) {
    this.#logger = logger;
    this.#options = options;
  }

  subscribe(subscriber: EventSubscriber<E>): void {
    this.#subscribers.push(subscriber);
  }

  /** Call only after the change has committed. Never throws. */
  async publish(event: E): Promise<void> {
    for (const subscriber of this.#subscribers) {
      try {
        await subscriber(event);
      } catch (error) {
        this.#logger.error(
          { err: error, ...this.#options.logContext(event), event: event.type },
          this.#options.failureMessage,
        );
      }
    }
  }
}
