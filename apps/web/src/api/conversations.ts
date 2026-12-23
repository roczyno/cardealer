import type { Conversation, Message, MessageList } from "@cardealer/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/session";
import { api, unwrap } from "./client";

export const conversationKeys = {
  all: ["conversations"] as const,
  /** Every inbox query, whatever its Auction filter. */
  inboxes: ["conversations", "inbox"] as const,
  inbox: (auctionId?: string) => ["conversations", "inbox", auctionId ?? "all"] as const,
  unread: ["conversations", "unread"] as const,
  detail: (id: string) => ["conversations", "detail", id] as const,
  messages: (id: string) => ["conversations", "messages", id] as const,
};

/** Pages of messages, newest page first; each page's items are oldest first. */
export type MessagePages = InfiniteData<MessageList, string | undefined>;

/**
 * The inbox (`GET /conversations`): Conversations with messages, grouped by Auction. Pass `auctionId`
 * for just one Auction's (e.g. to find the Winner's Conversation from the Sale page).
 */
export function useInbox(auctionId?: string) {
  const session = useSession();
  return useQuery({
    queryKey: conversationKeys.inbox(auctionId),
    queryFn: () => unwrap(api.GET("/api/v1/conversations", { params: { query: auctionId ? { auctionId } : {} } })),
    enabled: session.status === "signed-in",
  });
}

/**
 * Unread messages in total, for the header badge. Kept live by the user's room (MESSAGES_UNREAD, see
 * `useUserLive`), which also refetches it after every reconnect.
 */
export function useUnreadMessageCount() {
  const session = useSession();
  return useQuery({
    queryKey: conversationKeys.unread,
    queryFn: async () => (await unwrap(api.GET("/api/v1/conversations/unread-count"))).unreadTotal,
    enabled: session.status === "signed-in",
  });
}

/** One Conversation, as its participant sees it. 404 for anyone else. */
export function useConversation(id: string) {
  const session = useSession();
  return useQuery({
    queryKey: conversationKeys.detail(id),
    queryFn: () => unwrap(api.GET("/api/v1/conversations/{id}", { params: { path: { id } } })),
    enabled: session.status === "signed-in",
    retry: false,
  });
}

/** The Conversation's messages: the latest page first, older pages with `fetchNextPage()`. */
export function useMessages(id: string) {
  const session = useSession();
  return useInfiniteQuery({
    queryKey: conversationKeys.messages(id),
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/api/v1/conversations/{id}/messages", { params: { path: { id }, query: pageParam ? { before: pageParam } : {} } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? page.items[0]?.id : undefined),
    enabled: session.status === "signed-in",
    retry: false,
  });
}

/** Adds a message (sent here, or pushed live) to the newest page, once. */
export function addMessage(queryClient: QueryClient, message: Message) {
  queryClient.setQueryData<MessagePages>(conversationKeys.messages(message.conversationId), (data) => {
    if (!data) return data;
    if (data.pages.some((page) => page.items.some((item) => item.id === message.id))) return data;
    const [newest, ...older] = data.pages;
    if (!newest) return data;
    return { ...data, pages: [{ ...newest, items: [...newest.items, message] }, ...older] };
  });
}

/** Opens (or finds) the caller's Conversation with the Seller of an Auction ("Ask the Seller"). */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (auctionId: string) => unwrap(api.POST("/api/v1/auctions/{id}/conversation", { params: { path: { id: auctionId } } })),
    onSuccess: (conversation) => queryClient.setQueryData(conversationKeys.detail(conversation.id), conversation),
  });
}

/** Sends a message as the signed-in user. */
export function useSendMessage(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => unwrap(api.POST("/api/v1/conversations/{id}/messages", { params: { path: { id } }, body: { body } })),
    onSuccess: (message) => {
      addMessage(queryClient, message);
      void queryClient.invalidateQueries({ queryKey: conversationKeys.detail(id), exact: true });
      void queryClient.invalidateQueries({ queryKey: conversationKeys.inboxes });
    },
  });
}

/** Marks everything in the Conversation read by the signed-in user. */
export function useMarkConversationRead(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST("/api/v1/conversations/{id}/read", { params: { path: { id } } })),
    onSuccess: (conversation: Conversation) => {
      queryClient.setQueryData(conversationKeys.detail(id), conversation);
      void queryClient.invalidateQueries({ queryKey: conversationKeys.unread });
      void queryClient.invalidateQueries({ queryKey: conversationKeys.inboxes });
    },
  });
}
