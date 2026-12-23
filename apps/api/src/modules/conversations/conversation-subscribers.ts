import type { Dependencies } from "../../container.ts";
import type { EventSubscriber } from "../../events/event-bus.ts";
import { notificationConversationSubscriber } from "../notifications/notification-subscribers.ts";
import type { ConversationEvent } from "./conversation-events.ts";

/**
 * Everything that reacts to Conversation events, subscribed to `deps.conversationEvents` by the
 * composition root. Add one line per module:
 *
 * - Notifications: "New message" and the unread message badge on MESSAGE_SENT and CONVERSATION_READ.
 */
export function conversationEventSubscribers(deps: Dependencies): EventSubscriber<ConversationEvent>[] {
  return [notificationConversationSubscriber(deps)];
}
