import {
  NotificationErrorCode,
  NotificationIdParamsSchema,
  NotificationListQuerySchema,
  UpdateNotificationPreferencesRequestSchema,
  type Notification,
  type NotificationList,
  type NotificationPreferences,
  type NotificationUnreadCount,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { notificationService } from "./notifications.ts";

/** The notification id from the path; anything that is not a UUID names no notification. */
function notificationId(req: Request): string {
  const params = NotificationIdParamsSchema.safeParse(req.params);
  if (!params.success) throw new AppError(404, NotificationErrorCode.NotFound, "There is no such notification.");
  return params.data.id;
}

export function notificationRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const notifications = notificationService(deps);

  router.get("/notifications", auth.requireAuth, async (req, res) => {
    const page = NotificationListQuerySchema.parse(req.query);
    res.json((await notifications.list(currentUser(req).id, page)) satisfies NotificationList);
  });

  router.get("/notifications/unread-count", auth.requireAuth, async (req, res) => {
    res.json({ unreadCount: await notifications.unreadCount(currentUser(req).id) } satisfies NotificationUnreadCount);
  });

  router.post("/notifications/read-all", auth.requireAuth, async (req, res) => {
    res.json({ unreadCount: await notifications.markAllRead(currentUser(req).id) } satisfies NotificationUnreadCount);
  });

  router.get("/notifications/preferences", auth.requireAuth, async (req, res) => {
    res.json({ preferences: await notifications.preferences(currentUser(req).id) } satisfies NotificationPreferences);
  });

  router.patch("/notifications/preferences", auth.requireAuth, async (req, res) => {
    const { preferences } = UpdateNotificationPreferencesRequestSchema.parse(req.body);
    res.json({
      preferences: await notifications.updatePreferences(currentUser(req).id, preferences),
    } satisfies NotificationPreferences);
  });

  router.post("/notifications/:id/read", auth.requireAuth, async (req, res) => {
    res.json((await notifications.markOneRead(currentUser(req).id, notificationId(req))) satisfies Notification);
  });

  return router;
}
