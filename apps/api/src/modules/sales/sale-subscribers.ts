import type { Dependencies } from "../../container.ts";
import type { SaleEventSubscriber } from "./sale-events.ts";

/**
 * Everything that reacts to Sale events, subscribed to `deps.saleEvents` by the composition root.
 * Add one line per module (see notes/sales.md):
 *
 * - #27 Conversations: on SALE_CREATED, open or reuse the Winner's Conversation and post the system message.
 * - #28 Notifications: on every event (created, confirmed, Completed, Fell Through, reminder).
 * - #30 Ratings: on SALE_COMPLETED, if it needs to (eligibility can also just read the Sale).
 */
export function saleEventSubscribers(_deps: Dependencies): SaleEventSubscriber[] {
  return [];
}
