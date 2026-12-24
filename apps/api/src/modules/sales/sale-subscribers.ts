import type { Dependencies } from "../../container.ts";
import type { EventSubscriber } from "../../events/event-bus.ts";
import { conversationService } from "../conversations/conversations.ts";
import { notificationSaleSubscriber } from "../notifications/notification-subscribers.ts";
import type { SaleEvent } from "./sale-events.ts";

/**
 * Everything that reacts to Sale events, subscribed to `deps.saleEvents` by the composition root.
 * Add one line per module:
 *
 * - Conversations (below): on SALE_CREATED, open or reuse the Winner's Conversation and post the Sale summary.
 * - Notifications: on every event (won / sold, confirmed, Completed, Fell Through, reminder).
 */
export function saleEventSubscribers(deps: Dependencies): EventSubscriber<SaleEvent>[] {
  const conversations = conversationService(deps);
  return [
    async (event) => {
      if (event.type === "SALE_CREATED") await conversations.openForSale(event.sale);
    },
    notificationSaleSubscriber(deps),
  ];
}
