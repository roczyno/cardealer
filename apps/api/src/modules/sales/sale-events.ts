import type { Logger } from "../../logger.ts";

/** What every Sale event carries: the Sale as it is after the change. */
export interface SaleSnapshot {
  id: string;
  auctionId: string;
  sellerId: string;
  winnerId: string;
  /** The winning amount, in pesewas. */
  amount: number;
  status: "PENDING" | "COMPLETED" | "FELL_THROUGH";
}

export type SalePartyRole = "SELLER" | "WINNER";

/** A Sale was opened for a Closed Auction with a Winner. Published exactly once per Sale. */
export interface SaleCreatedEvent {
  type: "SALE_CREATED";
  sale: SaleSnapshot;
}

/** One party confirmed; the Sale still waits for the other (it needs their action). */
export interface SaleConfirmedEvent {
  type: "SALE_CONFIRMED";
  sale: SaleSnapshot;
  by: SalePartyRole;
}

/** The second party confirmed: the Sale is Completed (final). Ratings open from here (#30). */
export interface SaleCompletedEvent {
  type: "SALE_COMPLETED";
  sale: SaleSnapshot;
  by: SalePartyRole;
}

/** A party marked the Sale Fell Through (final). */
export interface SaleFellThroughEvent {
  type: "SALE_FELL_THROUGH";
  sale: SaleSnapshot;
  by: SalePartyRole;
  reason: string;
}

/** The Sale is still unresolved after `daysUnresolved` days. Notifications reminds both parties (in the app and by email). */
export interface SaleReminderEvent {
  type: "SALE_REMINDER";
  sale: SaleSnapshot;
  daysUnresolved: number;
}

/** "Sale state changed": confirmed by one party, Completed, or Fell Through. */
export type SaleStateChangedEvent = SaleConfirmedEvent | SaleCompletedEvent | SaleFellThroughEvent;

export type SaleEvent = SaleCreatedEvent | SaleStateChangedEvent | SaleReminderEvent;

/** Reacts to a Sale event, after the change has committed. Should be idempotent where it can. */
export type SaleEventSubscriber = (event: SaleEvent) => void | Promise<void>;

/**
 * The post-commit Sale hook (see notes/sales.md). Other modules subscribe in `saleEventSubscribers`
 * (`sale-subscribers.ts`): Conversations (#27) on SALE_CREATED, Notifications (#28) on every event,
 * Ratings (#30) on SALE_COMPLETED. Subscribers run in order; one failing is logged and does not stop
 * the others or undo the change, which has already committed.
 */
export class SaleEventBus {
  readonly #subscribers: SaleEventSubscriber[] = [];
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  subscribe(subscriber: SaleEventSubscriber): void {
    this.#subscribers.push(subscriber);
  }

  /** Call only after the change has committed. Never throws. */
  async publish(event: SaleEvent): Promise<void> {
    for (const subscriber of this.#subscribers) {
      try {
        await subscriber(event);
      } catch (error) {
        this.#logger.error({ err: error, saleId: event.sale.id, event: event.type }, "A Sale event subscriber failed");
      }
    }
  }
}
