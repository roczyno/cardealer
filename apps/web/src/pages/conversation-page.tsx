import { MESSAGE_MAX_LENGTH, type Conversation, type Message } from "@cardealer/contracts";
import { ArrowLeft, Info, LoaderCircle, Radio, SendHorizontal } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { describeError } from "@/api/auth";
import { ApiError } from "@/api/client";
import { useConversation, useMarkConversationRead, useMessages, useSendMessage } from "@/api/conversations";
import { AuctionThumbnail } from "@/components/conversations/auction-thumbnail";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatMessageTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useConversationLive, type ConversationLiveStatus } from "@/realtime/use-conversation-live";
import { NotFoundPage } from "./not-found-page";

function LiveIndicator({ status }: { status: ConversationLiveStatus }) {
  if (status === "refused") return null;
  const live = status === "joined";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground" role="status">
      <Radio className={cn("size-3.5", live ? "text-brand-teal" : "animate-pulse")} aria-hidden />
      {live ? "Live" : "Reconnecting…"}
    </span>
  );
}

function Header({ conversation, status }: { conversation: Conversation; status: ConversationLiveStatus }) {
  const { auction, otherParty } = conversation;
  return (
    <div className="flex items-center gap-3 border-b px-3 py-3 sm:px-4">
      <Button variant="ghost" size="icon" className="shrink-0" asChild>
        <Link to="/conversations" aria-label="All messages">
          <ArrowLeft />
        </Link>
      </Button>
      <AuctionThumbnail auction={auction} className="size-11" />
      <div className="grid min-w-0 flex-1">
        <h1 className="truncate font-semibold">
          {otherParty.displayName}
          {conversation.role === "ENQUIRER" && <span className="font-normal text-muted-foreground"> · Seller</span>}
        </h1>
        <Link to={`/auctions/${auction.id}`} className="truncate text-sm text-muted-foreground underline-offset-4 hover:underline">
          {auction.title}
        </Link>
      </div>
      <LiveIndicator status={status} />
    </div>
  );
}

function SystemMessage({ message }: { message: Message }) {
  return (
    <li className="mx-auto flex max-w-md gap-2 rounded-lg border bg-secondary/60 px-4 py-3 text-sm">
      <Info className="mt-0.5 size-4 shrink-0 text-brand-ink" aria-hidden />
      <div className="grid gap-1">
        <p>{message.body}</p>
        {message.saleId && (
          <Link to={`/sales/${message.saleId}`} className="font-medium text-brand-ink underline underline-offset-4">
            Open the Sale
          </Link>
        )}
      </div>
    </li>
  );
}

function MessageBubble({ message, mine, seen }: { message: Message; mine: boolean; seen: boolean }) {
  return (
    <li className={cn("flex flex-col gap-1", mine ? "items-end" : "items-start")}>
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-sm sm:max-w-[70%]",
          mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-secondary",
        )}
      >
        <span className="sr-only">{mine ? "You" : message.sender?.displayName}: </span>
        {message.body}
      </div>
      <span className="px-1 text-xs text-muted-foreground">
        <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
        {seen && " · Seen"}
      </span>
    </li>
  );
}

function MessageList({ conversation }: { conversation: Conversation }) {
  const messages = useMessages(conversation.id);
  const scroller = useRef<HTMLDivElement>(null);
  const items = (messages.data?.pages ?? []).toReversed().flatMap((page) => page.items);
  const lastId = items.at(-1)?.id;
  const me = conversation.role === "SELLER" ? conversation.seller : conversation.enquirer;
  const them = conversation.role === "SELLER" ? conversation.enquirer : conversation.seller;
  const lastMine = items.findLast((message) => message.sender?.id === me.id);
  const theyReadAt = them.lastReadAt ? Date.parse(them.lastReadAt) : null;

  // Keep the newest message in view as messages arrive.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lastId]);

  if (messages.isPending) {
    return (
      <div className="grid flex-1 place-items-center text-muted-foreground" role="status" aria-label="Loading messages">
        <LoaderCircle className="size-6 animate-spin" aria-hidden />
      </div>
    );
  }
  if (messages.isError) {
    return (
      <Alert role="alert" variant="destructive" className="m-4">
        We couldn't load the messages. {describeError(messages.error)}
      </Alert>
    );
  }
  return (
    <div ref={scroller} className="flex-1 overflow-y-auto px-3 py-4 sm:px-4">
      {messages.hasNextPage && (
        <div className="mb-4 text-center">
          <Button variant="ghost" size="sm" disabled={messages.isFetchingNextPage} onClick={() => void messages.fetchNextPage()}>
            {messages.isFetchingNextPage ? "Loading…" : "Show earlier messages"}
          </Button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {conversation.role === "ENQUIRER"
            ? `Ask ${conversation.otherParty.displayName} anything about this car.`
            : "No messages yet."}
        </p>
      ) : (
        <ol className="grid gap-3" aria-label="Messages">
          {items.map((message) =>
            message.kind === "SYSTEM" ? (
              <SystemMessage key={message.id} message={message} />
            ) : (
              <MessageBubble
                key={message.id}
                message={message}
                mine={message.sender?.id === me.id}
                seen={message.id === lastMine?.id && theyReadAt !== null && theyReadAt >= Date.parse(message.createdAt)}
              />
            ),
          )}
        </ol>
      )}
    </div>
  );
}

function Composer({ conversation, initialDraft }: { conversation: Conversation; initialDraft: string }) {
  const [body, setBody] = useState(initialDraft);
  const send = useSendMessage(conversation.id);
  const box = useRef<HTMLTextAreaElement>(null);
  const trimmed = body.trim();

  useEffect(() => {
    // A pre-filled question: put the cursor at its end, ready to edit or send.
    const element = box.current;
    if (element && initialDraft) {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }
  }, [initialDraft]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!trimmed || send.isPending) return;
    send.mutate(trimmed, { onSuccess: () => setBody("") });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter starts a new line.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  };

  return (
    <form onSubmit={submit} className="grid gap-2 border-t bg-background p-3 sm:p-4">
      {send.isError && (
        <Alert role="alert" variant="destructive">
          {describeError(send.error)}
        </Alert>
      )}
      <div className="flex items-end gap-2">
        <label htmlFor="message-body" className="sr-only">
          Message
        </label>
        <textarea
          id="message-body"
          ref={box}
          rows={Math.min(5, Math.max(1, body.split("\n").length))}
          maxLength={MESSAGE_MAX_LENGTH}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Write a message"
          className="min-h-10 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm"
        />
        <Button type="submit" size="icon" aria-label="Send" disabled={!trimmed || send.isPending}>
          {send.isPending ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
        </Button>
      </div>
    </form>
  );
}

/** Marks the Conversation read on open and whenever a message from the other participant arrives. */
function useMarkReadWhileOpen(conversation: Conversation | undefined) {
  const markRead = useMarkConversationRead(conversation?.id ?? "");
  const unread = conversation?.unreadCount ?? 0;
  const lastMessageId = conversation?.lastMessage?.id;
  const { mutate } = markRead;
  useEffect(() => {
    if (unread > 0 && document.visibilityState === "visible") mutate();
  }, [unread, lastMessageId, mutate]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && unread > 0) mutate();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [unread, mutate]);
}

/**
 * One Conversation (behind RequireAuth), live over Socket.IO. Fills the screen below the header so it
 * works like a messaging app on a phone. `?draft=` pre-fills the message box (Ask the Seller, #38).
 */
export function ConversationPage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const conversation = useConversation(id);
  const status = useConversationLive(id);
  useMarkReadWhileOpen(conversation.data);

  if (conversation.isError && conversation.error instanceof ApiError && conversation.error.status === 404) return <NotFoundPage />;

  return (
    <div className="mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-3xl flex-col sm:py-6">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card sm:rounded-xl sm:border">
        {conversation.isPending ? (
          <div className="grid flex-1 place-items-center text-muted-foreground" role="status" aria-label="Loading the Conversation">
            <LoaderCircle className="size-6 animate-spin" aria-hidden />
          </div>
        ) : conversation.isError ? (
          <Alert role="alert" variant="destructive" className="m-4 grid gap-3">
            <p>We couldn't load this Conversation. {describeError(conversation.error)}</p>
            <Button variant="outline" className="justify-self-start" onClick={() => void conversation.refetch()}>
              Try again
            </Button>
          </Alert>
        ) : (
          <>
            <Header conversation={conversation.data} status={status} />
            <MessageList conversation={conversation.data} />
            <Composer key={id} conversation={conversation.data} initialDraft={searchParams.get("draft") ?? ""} />
          </>
        )}
      </div>
    </div>
  );
}
