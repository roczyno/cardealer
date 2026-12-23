import type { Dependencies } from "../../container.ts";
import { conversationService } from "../conversations/conversations.ts";
import { notificationSaleSubscriber } from "../notifications/notification-subscribers.ts";
import type { SaleEventSubscriber } from "./sale-events.ts";

/**
 * Everything that reacts to Sale events, subscribed to `deps.saleEvents` by the composition root.
 * Add one line per module (see notes/sales.md):
 *
 * - #27 Conversations (below): on SALE_CREATED, open or reuse the Winner's Conversation and post the Sale summary.
 * - #28 Notifications (below): on every event (won / sold, confirmed, Completed, Fell Through, reminder).
 * - #30 Ratings: on SALE_COMPLETED, if it needs to (eligibility can also just read the Sale).
 */
export function saleEventSubscribers(deps: Dependencies): SaleEventSubscriber[] {
  const conversations = conversationService(deps);
  return [
    async (event) => {
      if (event.type === "SALE_CREATED") await conversations.openForSale(event.sale);
    },
    notificationSaleSubscriber(deps),
  ];
}
