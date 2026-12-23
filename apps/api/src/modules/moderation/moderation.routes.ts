import {
  AdminAuctionsQuerySchema,
  AdminReportsQuerySchema,
  AdminUsersQuerySchema,
  AuctionErrorCode,
  AuditLogQuerySchema,
  CreateReportRequestSchema,
  DismissReportRequestSchema,
  ModerationErrorCode,
  RemoveAuctionRequestSchema,
  SuspendUserRequestSchema,
  type AdminAuction,
  type AdminAuctionPage,
  type AdminReport,
  type AdminReportPage,
  type AdminUserDetail,
  type AdminUserPage,
  type AuditLogPage,
  type Report,
} from "@cardealer/contracts";
import { Router, type Request } from "express";
import { z } from "zod";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { queryInput } from "../../http/query.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { adminViews } from "./admin-views.ts";
import { moderationService } from "./moderation.ts";

const HOUR = 60 * 60 * 1000;

export const moderationRateLimits = {
  /** Reports per user: plenty for honest use, not enough to flood the Admins' queue. */
  reportPerUser: { name: "report:user", limit: 20, windowMs: HOUR },
} satisfies Record<string, RateLimitRule>;

const Uuid = z.uuid();

/** The `:id` path parameter; anything that is not a UUID names nothing, so it is the given 404. */
function idParam(req: Request, notFound: () => AppError): string {
  const parsed = Uuid.safeParse(req.params.id);
  if (!parsed.success) throw notFound();
  return parsed.data;
}

const noAuction = () => new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
const noReport = () => new AppError(404, ModerationErrorCode.NotFound, "There is no such Report.");
const noUser = () => new AppError(404, ModerationErrorCode.UserNotFound, "There is no such user.");

/** `POST /auctions/:id/reports` (any signed-in user) and every `/admin/...` route (Admins only). */
export function moderationRoutes(deps: Dependencies): Router {
  const router = Router();
  const auth = authGuards(deps);
  const limiter = createRateLimiter(deps);
  const moderation = moderationService(deps);
  const views = adminViews(deps);

  router.post("/auctions/:id/reports", auth.requireAuth, async (req, res) => {
    const user = currentUser(req);
    const id = idParam(req, noAuction);
    const input = CreateReportRequestSchema.parse(req.body);
    await limiter.hit(moderationRateLimits.reportPerUser, user.id);
    res.status(201).json((await moderation.report(id, user.id, input)) satisfies Report);
  });

  // Every admin route, including ones that don't exist, is behind the Admin guard: 403 for anyone else.
  router.use("/admin", auth.requireAdmin);

  router.get("/admin/reports", async (req, res) => {
    res.json((await views.reports(queryInput(req.query, AdminReportsQuerySchema))) satisfies AdminReportPage);
  });

  router.post("/admin/reports/:id/dismiss", async (req, res) => {
    const id = idParam(req, noReport);
    const { note } = DismissReportRequestSchema.parse(req.body ?? {});
    await moderation.dismissReport(id, currentUser(req).id, note);
    res.json((await views.report(id)) satisfies AdminReport);
  });

  router.get("/admin/auctions", async (req, res) => {
    res.json((await views.auctions(queryInput(req.query, AdminAuctionsQuerySchema))) satisfies AdminAuctionPage);
  });

  router.post("/admin/auctions/:id/remove", async (req, res) => {
    const id = idParam(req, noAuction);
    const { reason } = RemoveAuctionRequestSchema.parse(req.body);
    await moderation.removeAuction(id, currentUser(req).id, reason);
    res.json((await views.auction(id)) satisfies AdminAuction);
  });

  router.get("/admin/users", async (req, res) => {
    res.json((await views.users(queryInput(req.query, AdminUsersQuerySchema))) satisfies AdminUserPage);
  });

  router.get("/admin/users/:id", async (req, res) => {
    res.json((await views.user(idParam(req, noUser))) satisfies AdminUserDetail);
  });

  router.post("/admin/users/:id/suspend", async (req, res) => {
    const id = idParam(req, noUser);
    const { reason } = SuspendUserRequestSchema.parse(req.body);
    await moderation.suspendUser(id, currentUser(req).id, reason);
    res.json((await views.user(id)) satisfies AdminUserDetail);
  });

  router.post("/admin/users/:id/unsuspend", async (req, res) => {
    const id = idParam(req, noUser);
    await moderation.unsuspendUser(id, currentUser(req).id);
    res.json((await views.user(id)) satisfies AdminUserDetail);
  });

  router.get("/admin/audit-log", async (req, res) => {
    res.json((await views.auditLog(queryInput(req.query, AuditLogQuerySchema))) satisfies AuditLogPage);
  });

  return router;
}
