import {
  NOTIFICATION_TYPES,
  NotificationErrorCode,
  RealtimeRoom,
  UserRealtimeEvent,
  type Notification,
  type NotificationList,
  type NotificationMessage,
  type NotificationPreference,
  type NotificationsReadMessage,
  type NotificationType,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { notificationEmailTemplate } from "../../emails/templates.ts";
import type { Notification as NotificationRow } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { realtimeTransaction } from "../../realtime/realtime-transaction.ts";
import { emailActionLabel, renderNotification, type NotificationEvent } from "./notification-content.ts";

/** Queue name of the email copy job: `{ notificationId }`, queued when a notification is created. */
export const NOTIFICATION_EMAIL_JOB = "notification-email";

export function toNotificationView(row: NotificationRow): Notification {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    count: row.count,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const notFound = () => new AppError(404, NotificationErrorCode.NotFound, "There is no such notification.");

/**
 * Notifications (spec 3.3): stored for the notification centre, pushed to the user's room after commit,
 * and copied by email (a job, per the user's preference for the type). Other modules don't call this
 * directly: the subscribers in `notification-subscribers.ts` react to their post-commit hooks. Modules
 * without a hook of their own (Watchlist #29, Ratings #30) call `notify`.
 */
export function notificationService(deps: Dependencies) {
  const { db, clock, jobs, logger, email, config } = deps;

  const unreadCount = (client: Pick<typeof db, "notification">, userId: string) =>
    client.notification.count({ where: { userId, readAt: null } });

  /** Whether `userId` wants email for `type` (on unless they switched it off). */
  async function emailEnabled(userId: string, type: NotificationType): Promise<boolean> {
    const preference = await db.notificationPreference.findUnique({ where: { userId_type: { userId, type } } });
    return preference?.email ?? true;
  }

  /**
   * Notifies `event.userId` of `event`: stores the notification (or merges a repeat into their latest
   * unread one of the same group while it is recent), pushes it to their room after commit, and queues
   * its email copy if they want one. A repeat of an event with a dedupe key creates nothing, and a
   * deleted account gets nothing. Returns the notification, or null when none was stored.
   */
  async function notify(event: NotificationEvent): Promise<Notification | null> {
    const { userId, type } = event;
    const recipient = await db.user.findUnique({ where: { id: userId }, select: { deletedAt: true } });
    if (!recipient || recipient.deletedAt) return null;
    const rendered = renderNotification(event);
    const now = clock.now();
    const result = await realtimeTransaction(deps, async (tx, emit) => {
      let row: NotificationRow | undefined;
      let created = false;
      if (rendered.group) {
        const { key, windowMs } = rendered.group;
        // Serialises notifications of one group for one user, so two repeats can't both start a new one.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`notification:${userId}:${key}`}, 0))`;
        const latest = await tx.notification.findFirst({
          where: { userId, groupKey: key, readAt: null, createdAt: { gt: new Date(now.getTime() - windowMs) } },
          orderBy: { createdAt: "desc" },
        });
        if (latest) {
          const merged = renderNotification(event, latest.count + 1);
          row = await tx.notification.update({
            where: { id: latest.id },
            data: { title: merged.title, body: merged.body, link: merged.link, count: { increment: 1 }, updatedAt: now },
          });
        }
      }
      if (!row) {
        [row] = await tx.notification.createManyAndReturn({
          data: [
            {
              userId,
              type,
              title: rendered.title,
              body: rendered.body,
              link: rendered.link,
              dedupeKey: rendered.dedupeKey ?? null,
              groupKey: rendered.group?.key ?? null,
              createdAt: now,
              updatedAt: now,
            },
          ],
          skipDuplicates: true,
        });
        if (!row) return null;
        created = true;
      }
      const notification = toNotificationView(row);
      emit(RealtimeRoom.user(userId), UserRealtimeEvent.Notification, {
        notification,
        unreadCount: await unreadCount(tx, userId),
      } satisfies NotificationMessage);
      return { notification, created };
    });
    if (!result) return null;
    // A merged repeat was already emailed (or not) as the notification it joined.
    if (result.created && (await emailEnabled(userId, type))) {
      try {
        await jobs.send(NOTIFICATION_EMAIL_JOB, { notificationId: result.notification.id });
      } catch (error) {
        logger.error({ err: error, notificationId: result.notification.id }, "Could not queue a notification email");
      }
    }
    return result.notification;
  }

  /**
   * The email job: sends the copy of a notification at most once, if the user still wants email for
   * its type. Claims it before sending and releases the claim if sending fails, so a retry sends it.
   */
  async function sendEmail(notificationId: string): Promise<void> {
    const row = await db.notification.findUnique({
      where: { id: notificationId },
      include: { user: { select: { email: true, firstName: true } } },
    });
    if (!row || row.emailedAt || !(await emailEnabled(row.userId, row.type))) return;
    const { count } = await db.notification.updateMany({
      where: { id: notificationId, emailedAt: null },
      data: { emailedAt: clock.now() },
    });
    if (count !== 1) return;
    try {
      await email.send({
        to: row.user.email,
        ...notificationEmailTemplate({
          firstName: row.user.firstName,
          title: row.title,
          body: row.body,
          action: emailActionLabel[row.type],
          url: `${config.WEB_APP_URL}${row.link}`,
          settingsUrl: `${config.WEB_APP_URL}/account#notifications`,
        }),
      });
    } catch (error) {
      await db.notification.updateMany({ where: { id: notificationId }, data: { emailedAt: null } });
      throw error;
    }
  }

  /** A page of `userId`'s notifications, latest event first. */
  async function list(userId: string, page: { before?: string; limit: number }): Promise<NotificationList> {
    let after = {};
    if (page.before) {
      const anchor = await db.notification.findFirst({ where: { id: page.before, userId }, select: { id: true, updatedAt: true } });
      if (!anchor) return { items: [], hasMore: false, unreadCount: await unreadCount(db, userId) };
      after = { OR: [{ updatedAt: { lt: anchor.updatedAt } }, { updatedAt: anchor.updatedAt, id: { lt: anchor.id } }] };
    }
    const [rows, unread] = await Promise.all([
      db.notification.findMany({
        where: { userId, ...after },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: page.limit + 1,
      }),
      unreadCount(db, userId),
    ]);
    return { items: rows.slice(0, page.limit).map(toNotificationView), hasMore: rows.length > page.limit, unreadCount: unread };
  }

  /** Marks `ids` (or, with null, every unread one) of `userId`'s notifications read, and tells their room. */
  async function markRead(userId: string, ids: string[] | null): Promise<number> {
    const now = clock.now();
    return realtimeTransaction(deps, async (tx, emit) => {
      const { count } = await tx.notification.updateMany({
        where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
        data: { readAt: now },
      });
      const unread = await unreadCount(tx, userId);
      if (count > 0) {
        emit(RealtimeRoom.user(userId), UserRealtimeEvent.NotificationsRead, {
          ids,
          readAt: now.toISOString(),
          unreadCount: unread,
        } satisfies NotificationsReadMessage);
      }
      return unread;
    });
  }

  /** Marks one notification read (again: no change). 404 unless it is `userId`'s. */
  async function markOneRead(userId: string, notificationId: string): Promise<Notification> {
    const owned = await db.notification.findFirst({ where: { id: notificationId, userId }, select: { id: true } });
    if (!owned) throw notFound();
    await markRead(userId, [notificationId]);
    return toNotificationView(await db.notification.findUniqueOrThrow({ where: { id: notificationId } }));
  }

  /** Marks read `userId`'s unread notifications of one group, e.g. a Conversation's messages once they read it. */
  async function markGroupRead(userId: string, groupKey: string): Promise<void> {
    const unread = await db.notification.findMany({ where: { userId, groupKey, readAt: null }, select: { id: true } });
    if (unread.length > 0) await markRead(userId, unread.map(({ id }) => id));
  }

  async function preferences(userId: string): Promise<NotificationPreference[]> {
    const rows = await db.notificationPreference.findMany({ where: { userId } });
    const chosen = new Map(rows.map((row) => [row.type, row.email]));
    return NOTIFICATION_TYPES.map((type) => ({ type, email: chosen.get(type) ?? true }));
  }

  async function updatePreferences(userId: string, changes: NotificationPreference[]): Promise<NotificationPreference[]> {
    await db.$transaction(
      changes.map(({ type, email: wanted }) =>
        db.notificationPreference.upsert({
          where: { userId_type: { userId, type } },
          create: { userId, type, email: wanted },
          update: { email: wanted },
        }),
      ),
    );
    return preferences(userId);
  }

  return {
    notify,
    sendEmail,
    list,
    unreadCount: (userId: string) => unreadCount(db, userId),
    markOneRead,
    markAllRead: (userId: string) => markRead(userId, null),
    markGroupRead,
    preferences,
    updatePreferences,
  };
}
