import type { Conversation, InboxGroup } from "@cardealer/contracts";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { Link } from "react-router";
import { describeError } from "@/api/auth";
import { useInbox } from "@/api/conversations";
import { AuctionThumbnail } from "@/components/conversations/auction-thumbnail";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatMessageTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function preview(conversation: Conversation): string {
  const last = conversation.lastMessage;
  if (!last) return "";
  if (last.kind === "SYSTEM") return last.body;
  return last.sender?.id === conversation.otherParty.id ? last.body : `You: ${last.body}`;
}

function ConversationRow({ conversation }: { conversation: Conversation }) {
  const unread = conversation.unreadCount > 0;
  const who = conversation.role === "SELLER" ? conversation.otherParty.displayName : `${conversation.otherParty.displayName} (Seller)`;
  return (
    <li>
      <Link
        to={`/conversations/${conversation.id}`}
        aria-label={`${who}${unread ? `, ${conversation.unreadCount} unread` : ""}`}
        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary"
      >
        <div className="grid min-w-0 flex-1 gap-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}>{who}</p>
            {conversation.lastMessage && (
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={conversation.lastMessage.createdAt}>
                {formatMessageTime(conversation.lastMessage.createdAt)}
              </time>
            )}
          </div>
          <p className={cn("truncate text-sm", unread ? "text-foreground" : "text-muted-foreground")}>{preview(conversation)}</p>
        </div>
        {unread && (
          <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-foreground">
            {conversation.unreadCount}
          </span>
        )}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>
  );
}

function Group({ group }: { group: InboxGroup }) {
  const { auction } = group;
  const headingId = `inbox-${auction.id}`;
  return (
    <section aria-labelledby={headingId} className="overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center gap-3 border-b p-3 sm:p-4">
        <AuctionThumbnail auction={auction} />
        <div className="grid min-w-0 gap-0.5">
          <h2 id={headingId} className="truncate font-medium">
            {auction.title}
          </h2>
          <p className="text-sm text-muted-foreground">
            {auction.vehicle.year} {auction.vehicle.make} {auction.vehicle.model} ·{" "}
            <Link to={`/auctions/${auction.id}`} className="underline underline-offset-4">
              View the Auction
            </Link>
          </p>
        </div>
      </div>
      <ul className="divide-y">
        {group.conversations.map((conversation) => (
          <ConversationRow key={conversation.id} conversation={conversation} />
        ))}
      </ul>
    </section>
  );
}

/** The inbox (behind RequireAuth): every Conversation with messages, grouped by Auction. */
export function ConversationsPage() {
  const inbox = useInbox();
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-12 sm:py-16">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Messages</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your Conversations with Sellers and buyers, by Auction.</p>
      </div>
      {inbox.isPending ? (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Loading your messages">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : inbox.isError ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load your messages. {describeError(inbox.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void inbox.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : inbox.data.groups.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>No messages yet. Use "Ask the Seller" on an Auction to ask about a car.</p>
          <Button variant="outline" className="mt-4" asChild>
            <Link to="/auctions">Browse Auctions</Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4">
          {inbox.data.groups.map((group) => (
            <Group key={group.auction.id} group={group} />
          ))}
        </div>
      )}
    </div>
  );
}
