import type { EventBus } from "../../src/events/event-bus.ts";
import type { SaleEvent } from "../../src/modules/sales/sale-events.ts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Hook = "sale" | "rating";

// Faults on the post-commit hooks that no HTTP request can cause (a subscriber that throws, an event lost
// or delivered twice), so these helpers reach into `app.deps`; tests still observe the outcome over HTTP.

const hookOf = (app: TestApp, hook: Hook): EventBus<{ type: string }> =>
  (hook === "sale" ? app.deps.saleEvents : app.deps.ratingEvents) as unknown as EventBus<{ type: string }>;

/** Adds a subscriber to the hook that always throws `message`, after the real ones. */
export function addFailingSubscriber(app: TestApp, hook: Hook, message: string): void {
  hookOf(app, hook).subscribe(() => {
    throw new Error(message);
  });
}

/** Adds a subscriber after every other (including a failing one) and returns the event types it saw. */
export function recordLaterSubscriber(app: TestApp, hook: Hook): string[] {
  const seen: string[] = [];
  hookOf(app, hook).subscribe((event) => {
    seen.push(event.type);
  });
  return seen;
}

/** Runs `during` with every Sale event lost before any subscriber sees it (as if the process died). */
export async function withSaleEventsLost<T>(app: TestApp, during: () => Promise<T>): Promise<T> {
  const bus = app.deps.saleEvents;
  const publish = bus.publish.bind(bus);
  bus.publish = async () => {};
  try {
    return await during();
  } finally {
    bus.publish = publish;
  }
}

/** Delivers a Sale event again, as an at-least-once redelivery would. */
export function redeliverSaleEvent(app: TestApp, event: SaleEvent): Promise<void> {
  return app.deps.saleEvents.publish(event);
}
