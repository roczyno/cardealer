import type { Notification, NotificationList, NotificationPreference } from "@cardealer/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: ["notifications", "list"] as const,
  unread: ["notifications", "unread"] as const,
  preferences: ["notifications", "preferences"] as const,
};

/** Pages of notifications, latest event first. */
export type NotificationPages = InfiniteData<NotificationList, string | undefined>;

/** The notification centre: latest first, older pages with `fetchNextPage()`. */
export function useNotifications() {
  const session = useSession();
  return useInfiniteQuery({
    queryKey: notificationKeys.list,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/api/v1/notifications", { params: { query: pageParam ? { before: pageParam } : {} } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? page.items.at(-1)?.id : undefined),
    enabled: session.status === "signed-in",
  });
}

/** Unread notifications, for the header badge. Kept live by the user's room (`useUserLive`). */
export function useNotificationUnreadCount() {
  const session = useSession();
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: async () => (await unwrap(api.GET("/api/v1/notifications/unread-count"))).unreadCount,
    enabled: session.status === "signed-in",
  });
}

/** Puts a new or merged notification (pushed live) at the top of the first page, replacing its older copy. */
export function upsertNotification(queryClient: QueryClient, notification: Notification) {
  queryClient.setQueryData<NotificationPages>(notificationKeys.list, (data) => {
    if (!data) return data;
    const pages = data.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== notification.id) }));
    const [first, ...rest] = pages;
    if (!first) return data;
    return { ...data, pages: [{ ...first, items: [notification, ...first.items] }, ...rest] };
  });
}

/** Marks notifications read in the cache: `ids`, or (null) every unread one. */
export function markReadInCache(queryClient: QueryClient, ids: string[] | null, readAt: string) {
  queryClient.setQueryData<NotificationPages>(notificationKeys.list, (data) => {
    if (!data) return data;
    const marks = (item: Notification) => item.readAt === null && (ids === null || ids.includes(item.id));
    return {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.map((item) => (marks(item) ? { ...item, readAt } : item)) })),
    };
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST("/api/v1/notifications/{id}/read", { params: { path: { id } } })),
    onSuccess: (notification) => {
      if (notification.readAt) markReadInCache(queryClient, [notification.id], notification.readAt);
      void queryClient.invalidateQueries({ queryKey: notificationKeys.unread });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/notifications/read-all")),
    onSuccess: ({ unreadCount }) => {
      markReadInCache(queryClient, null, new Date().toISOString());
      queryClient.setQueryData(notificationKeys.unread, unreadCount);
    },
  });
}

/** Whether each notification type is also emailed. */
export function useNotificationPreferences() {
  const session = useSession();
  return useQuery({
    queryKey: notificationKeys.preferences,
    queryFn: async () => (await unwrap(api.GET("/api/v1/notifications/preferences"))).preferences,
    enabled: session.status === "signed-in",
  });
}

/** Switches email for notification types on or off. */
export function useUpdateNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: NotificationPreference[]) =>
      (await unwrap(api.PATCH("/api/v1/notifications/preferences", { body: { preferences: changes } }))).preferences,
    onSuccess: (preferences) => queryClient.setQueryData(notificationKeys.preferences, preferences),
  });
}
