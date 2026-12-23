import {
  RealtimeRoom,
  UserRealtimeEvent,
  type MessagesUnreadMessage,
  type NotificationMessage,
  type NotificationsReadMessage,
} from "@cardealer/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { conversationKeys } from "@/api/conversations";
import { markReadInCache, notificationKeys, upsertNotification } from "@/api/notifications";
import { useSession } from "@/auth/session";
import { followRoom, realtimeSocket } from "./socket";

/**
 * While a user is signed in, follows their own room (`user:<id>`) and keeps the header badges and the
 * notification centre live: new and merged notifications, read marks from other tabs or devices, and
 * the unread message total. After every (re)join it refetches them, to catch up on anything missed.
 * Mount once (the header does).
 */
export function useUserLive(): void {
  const session = useSession();
  const queryClient = useQueryClient();
  const userId = session.status === "signed-in" ? session.user.id : null;

  useEffect(() => {
    if (!userId) return;
    const stopFollowing = followRoom(RealtimeRoom.user(userId), {
      onJoined: () => {
        void queryClient.invalidateQueries({ queryKey: notificationKeys.unread });
        void queryClient.invalidateQueries({ queryKey: notificationKeys.list });
        void queryClient.invalidateQueries({ queryKey: conversationKeys.unread });
      },
    });
    const socket = realtimeSocket();
    const onNotification = ({ notification, unreadCount }: NotificationMessage) => {
      upsertNotification(queryClient, notification);
      queryClient.setQueryData(notificationKeys.unread, unreadCount);
    };
    const onRead = ({ ids, readAt, unreadCount }: NotificationsReadMessage) => {
      markReadInCache(queryClient, ids, readAt);
      queryClient.setQueryData(notificationKeys.unread, unreadCount);
    };
    const onMessagesUnread = ({ unreadTotal }: MessagesUnreadMessage) => {
      queryClient.setQueryData(conversationKeys.unread, unreadTotal);
      void queryClient.invalidateQueries({ queryKey: ["conversations", "inbox"] });
    };
    socket.on(UserRealtimeEvent.Notification, onNotification);
    socket.on(UserRealtimeEvent.NotificationsRead, onRead);
    socket.on(UserRealtimeEvent.MessagesUnread, onMessagesUnread);
    return () => {
      socket.off(UserRealtimeEvent.Notification, onNotification);
      socket.off(UserRealtimeEvent.NotificationsRead, onRead);
      socket.off(UserRealtimeEvent.MessagesUnread, onMessagesUnread);
      stopFollowing();
    };
  }, [userId, queryClient]);
}
