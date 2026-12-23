import type { Message } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Logger } from "../../logger.ts";

/**
 * A message was posted and has committed (already pushed to the Conversation's room). For #28
 * Notifications ("New message"): notify each of `recipientIds`. A SYSTEM message (e.g. the Sale
 * summary) goes to both participants; a USER message to the participant who did not write it.
 */
export interface MessageSentEvent {
  type: "MESSAGE_SENT";
  conversation: { id: string; auctionId: string; sellerId: string; buyerId: string };
  message: Message;
  recipientIds: string[];
}

export type ConversationEvent = MessageSentEvent;

/** Reacts to a Conversation event, after the change has committed. */
export type ConversationEventSubscriber = (event: ConversationEvent) => void | Promise<void>;

/**
 * The post-commit Conversation hook (see notes/conversations.md). Subscribers are listed in
 * `conversationEventSubscribers` below and subscribed by the composition root. They run in order; one
 * failing is logged and does not stop the others, fail the request, or undo the message.
 */
export class ConversationEventBus {
  readonly #subscribers: ConversationEventSubscriber[] = [];
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  subscribe(subscriber: ConversationEventSubscriber): void {
    this.#subscribers.push(subscriber);
  }

  /** Call only after the change has committed. Never throws. */
  async publish(event: ConversationEvent): Promise<void> {
    for (const subscriber of this.#subscribers) {
      try {
        await subscriber(event);
      } catch (error) {
        this.#logger.error(
          { err: error, conversationId: event.conversation.id, event: event.type },
          "A Conversation event subscriber failed",
        );
      }
    }
  }
}

/**
 * Everything that reacts to Conversation events. Add one line per module:
 *
 * - #28 Notifications: on MESSAGE_SENT, a "New message" notification for each recipient.
 */
export function conversationEventSubscribers(_deps: Dependencies): ConversationEventSubscriber[] {
  return [];
}
