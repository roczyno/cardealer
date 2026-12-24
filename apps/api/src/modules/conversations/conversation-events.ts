import type { Message } from "@cardealer/contracts";
import { EventBus } from "../../events/event-bus.ts";
import type { Logger } from "../../logger.ts";

/**
 * A message was posted and has committed (already pushed to the Conversation's room). Notifications
 * ("New message") notifies each of `recipientIds`. A SYSTEM message (e.g. the Sale
 * summary) goes to both participants; a USER message to the participant who did not write it.
 */
export interface MessageSentEvent {
  type: "MESSAGE_SENT";
  conversation: { id: string; auctionId: string; sellerId: string; enquirerId: string };
  message: Message;
  recipientIds: string[];
}

/** A participant marked the Conversation read (committed; already pushed to its room). */
export interface ConversationReadEvent {
  type: "CONVERSATION_READ";
  conversation: { id: string; auctionId: string; sellerId: string; enquirerId: string };
  userId: string;
}

export type ConversationEvent = MessageSentEvent | ConversationReadEvent;

/**
 * The post-commit Conversation hook. Its subscribers are listed in `conversationEventSubscribers`
 * (`conversation-subscribers.ts`).
 */
export type ConversationEvents = EventBus<ConversationEvent>;

export const createConversationEvents = (logger: Logger): ConversationEvents =>
  new EventBus<ConversationEvent>(logger, {
    failureMessage: "A Conversation event subscriber failed",
    logContext: (event) => ({ conversationId: event.conversation.id }),
  });
