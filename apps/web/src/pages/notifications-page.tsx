import type { Notification, NotificationType } from "@cardealer/contracts";
import {
  Bell,
  CalendarClock,
  CalendarX,
  CheckCheck,
  Gavel,
  Handshake,
  LoaderCircle,
  MessageCircle,
  ShieldAlert,
  Star,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate } from "react-router";
import { describeError } from "@/api/auth";
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from "@/api/notifications";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatMessageTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const icons: Record<NotificationType, LucideIcon> = {
  OUTBID: Gavel,
  WATCHED_AUCTION_ENDING: Bell,
  WATCHED_AUCTION_CLOSED: Bell,
  AUCTION_WON: Trophy,
  AUCTION_CLOSED: Gavel,
  NEW_MESSAGE: MessageCircle,
  SALE_UPDATE: Handshake,
  RATING_RECEIVED: Star,
  AUCTION_REMOVED: ShieldAlert,
  BIDS_VOIDED: ShieldAlert,
  PLAN_EXPIRING: CalendarClock,
  PLAN_LAPSED: CalendarX,
};

function NotificationRow({ notification }: { notification: Notification }) {
  const markRead = useMarkNotificationRead();
  const navigate = useNavigate();
  const unread = notification.readAt === null;
  const Icon = icons[notification.type];
  return (
    <li>
      <Link
        to={notification.link}
        aria-label={`${notification.title}${unread ? ", unread" : ""}`}
        onClick={(event) => {
          if (!unread) return;
          event.preventDefault();
          markRead.mutate(notification.id, { onSettled: () => void navigate(notification.link) });
        }}
        className={cn("flex items-start gap-3 px-4 py-3 transition-colors hover:bg-secondary", unread && "bg-secondary/50")}
      >
        <Icon className="mt-0.5 size-5 shrink-0 text-brand-ink" aria-hidden />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className={cn("text-sm", unread ? "font-semibold" : "font-medium")}>{notification.title}</p>
            <time className="shrink-0 text-xs text-muted-foreground" dateTime={notification.updatedAt}>
              {formatMessageTime(notification.updatedAt)}
            </time>
          </div>
          <p className="text-sm text-muted-foreground">{notification.body}</p>
        </div>
        {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden />}
      </Link>
    </li>
  );
}

/** The notification centre (behind RequireAuth): live through the user's room (`useUserLive`). */
export function NotificationsPage() {
  const notifications = useNotifications();
  const markAll = useMarkAllNotificationsRead();
  const items = notifications.data?.pages.flatMap((page) => page.items) ?? [];
  const anyUnread = items.some((item) => item.readAt === null);

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-12 sm:py-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Outbids, wins, Sales and messages. Choose what we also email you on{" "}
            <Link to="/account#notifications" className="font-medium text-brand-ink underline-offset-4 hover:underline">
              your account
            </Link>
            .
          </p>
        </div>
        {anyUnread && (
          <Button variant="outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            <CheckCheck aria-hidden />
            Mark all read
          </Button>
        )}
      </div>

      {notifications.isPending ? (
        <div className="grid place-items-center py-12 text-muted-foreground" role="status" aria-label="Loading your notifications">
          <LoaderCircle className="size-6 animate-spin" aria-hidden />
        </div>
      ) : notifications.isError ? (
        <Alert role="alert" variant="destructive" className="grid gap-3">
          <p>We couldn't load your notifications. {describeError(notifications.error)}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => void notifications.refetch()}>
            Try again
          </Button>
        </Alert>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>Nothing yet. When you're outbid, win, sell or get a message, it shows up here.</p>
        </div>
      ) : (
        <>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card" aria-label="Notifications">
            {items.map((notification) => (
              <NotificationRow key={notification.id} notification={notification} />
            ))}
          </ul>
          {notifications.hasNextPage && (
            <Button
              variant="outline"
              className="justify-self-center"
              disabled={notifications.isFetchingNextPage}
              onClick={() => void notifications.fetchNextPage()}
            >
              Load more
            </Button>
          )}
        </>
      )}
    </div>
  );
}
