import {
  ConversationRealtimeEvent,
  RealtimeRoom,
  type Conversation,
  type ConversationReadMessage,
  type Message,
} from "@cardealer/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { addMessage, conversationKeys } from "@/api/conversations";
import { followRoom, realtimeSocket } from "./socket";

/** Whether the page is following the Conversation live. */
export type ConversationLiveStatus = "connecting" | "joined" | "refused";

/**
 * Keeps a Conversation's caches (`useConversation(id)`, `useMessages(id)`) live: joins its room,
 * adds each MESSAGE_SENT to the messages and applies CONVERSATION_READ (read receipts). After every
 * (re)join it refetches both, to catch up on anything missed while disconnected.
 */
export function useConversationLive(conversationId: string): ConversationLiveStatus {
  const queryClient = useQueryClient();
  const [live, setLive] = useState<{ conversationId: string; status: ConversationLiveStatus } | null>(null);

  useEffect(() => {
    const setStatus = (status: ConversationLiveStatus) => setLive({ conversationId, status });
    const stopFollowing = followRoom(RealtimeRoom.conversation(conversationId), {
      onJoined: () => {
        setStatus("joined");
        void queryClient.invalidateQueries({ queryKey: conversationKeys.detail(conversationId), exact: true });
        void queryClient.invalidateQueries({ queryKey: conversationKeys.messages(conversationId), exact: true });
      },
      onRefused: () => setStatus("refused"),
    });
    const socket = realtimeSocket();
    const onDisconnect = () => setStatus("connecting");
    const onMessage = (message: Message) => {
      if (message.conversationId !== conversationId) return;
      addMessage(queryClient, message);
      // Unread counts and the preview changed.
      void queryClient.invalidateQueries({ queryKey: conversationKeys.detail(conversationId), exact: true });
      void queryClient.invalidateQueries({ queryKey: ["conversations", "inbox"] });
      void queryClient.invalidateQueries({ queryKey: conversationKeys.unread });
    };
    const onRead = (message: ConversationReadMessage) => {
      if (message.conversationId !== conversationId) return;
      queryClient.setQueryData<Conversation>(conversationKeys.detail(conversationId), (conversation) => {
        if (!conversation) return conversation;
        const side = conversation.seller.id === message.userId ? "seller" : "enquirer";
        return { ...conversation, [side]: { ...conversation[side], lastReadAt: message.lastReadAt } };
      });
      // A refetch already in flight (sending a message starts one) may have been answered before the
      // read: restart it so a stale answer can't overwrite the read receipt.
      const detailKey = conversationKeys.detail(conversationId);
      if (queryClient.isFetching({ queryKey: detailKey, exact: true }) > 0) {
        void queryClient.invalidateQueries({ queryKey: detailKey, exact: true });
      }
    };

    socket.on("disconnect", onDisconnect);
    socket.on(ConversationRealtimeEvent.MessageSent, onMessage);
    socket.on(ConversationRealtimeEvent.ConversationRead, onRead);
    return () => {
      socket.off("disconnect", onDisconnect);
      socket.off(ConversationRealtimeEvent.MessageSent, onMessage);
      socket.off(ConversationRealtimeEvent.ConversationRead, onRead);
      stopFollowing();
    };
  }, [conversationId, queryClient]);

  return live?.conversationId === conversationId ? live.status : "connecting";
}
