import {
  AdminAuctionsQuerySchema,
  AdminReportsQuerySchema,
  AdminUsersQuerySchema,
  AuditLogQuerySchema,
  ModerationErrorCode,
  type AdminAuction,
  type AdminAuctionPage,
  type AdminAuctionsQuery,
  type AdminReport,
  type AdminReportPage,
  type AdminReportsQuery,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserPage,
  type AdminUsersQuery,
  type AdminUserRef,
  type AuditLogPage,
  type AuditLogQuery,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Prisma, User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { auctionStatusAt, statusAt } from "../auctions/auction-status.ts";

// What the admin screens read (spec 6.1): the Reports queue, Auctions (Removed included), users and the
// audit log. Admins see full names and emails; nothing here is ever public.

const refSelect = { id: true, firstName: true, lastName: true, email: true } as const;
const toRef = (user: Pick<User, "id" | "firstName" | "lastName" | "email">): AdminUserRef => ({
  id: user.id,
  name: `${user.firstName} ${user.lastName}`.trim(),
  email: user.email,
});

const adminAuctionInclude = {
  seller: { select: refSelect },
  _count: { select: { reports: { where: { status: "OPEN" } } } },
} as const;
type AdminAuctionRow = Prisma.AuctionGetPayload<{ include: typeof adminAuctionInclude }>;

function toAdminAuction(row: AdminAuctionRow, now: Date): AdminAuction {
  return {
    id: row.id,
    title: row.title,
    status: auctionStatusAt(row, now),
    seller: toRef(row.seller),
    startingBid: row.startingBid,
    currentBid: row.currentBid,
    bidCount: row.bidCount,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    openReportCount: row._count.reports,
    removedAt: row.removedAt?.toISOString() ?? null,
    removalReason: row.removalReason,
  };
}

const reportInclude = {
  reporter: { select: refSelect },
  resolvedBy: { select: refSelect },
  auction: { include: adminAuctionInclude },
} as const;
type ReportRow = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

function toAdminReport(row: ReportRow, now: Date): AdminReport {
  return {
    id: row.id,
    category: row.category,
    details: row.details,
    status: row.status,
    reporter: toRef(row.reporter),
    auction: toAdminAuction(row.auction, now),
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: row.resolvedBy ? toRef(row.resolvedBy) : null,
    resolutionNote: row.resolutionNote,
  };
}

function toAdminUser(user: User): AdminUser {
  return {
    id: user.id,
    name: `${user.firstName} ${user.lastName}`.trim(),
    email: user.email,
    isAdmin: user.role === "ADMIN",
    verified: user.emailVerifiedAt !== null,
    suspendedAt: user.suspendedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

const paging = (page: number, pageSize: number, total: number) => ({
  page,
  pageSize,
  total,
  totalPages: Math.ceil(total / pageSize),
});

const contains = (text: string) => ({ contains: text, mode: "insensitive" as const });

export function adminViews(deps: Dependencies) {
  const { db, clock } = deps;

  return {
    async reports(query: AdminReportsQuery | Record<string, unknown>): Promise<AdminReportPage> {
      const { status, page, pageSize } = AdminReportsQuerySchema.parse(query);
      const now = clock.now();
      const where = { status };
      const [total, rows] = await Promise.all([
        db.report.count({ where }),
        db.report.findMany({
          where,
          include: reportInclude,
          // The queue is worked oldest first; resolved Reports read most recent first.
          orderBy: status === "OPEN" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ resolvedAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return { items: rows.map((row) => toAdminReport(row, now)), ...paging(page, pageSize, total) };
    },

    async report(id: string): Promise<AdminReport> {
      const row = await db.report.findUnique({ where: { id }, include: reportInclude });
      if (!row) throw new AppError(404, ModerationErrorCode.NotFound, "There is no such Report.");
      return toAdminReport(row, clock.now());
    },

    async auctions(query: AdminAuctionsQuery | Record<string, unknown>): Promise<AdminAuctionPage> {
      const { q, status, reported, page, pageSize } = AdminAuctionsQuerySchema.parse(query);
      const now = clock.now();
      const conditions: Prisma.AuctionWhereInput[] = [];
      if (q) {
        conditions.push({
          OR: [{ title: contains(q) }, { make: contains(q) }, { model: contains(q) }, { seller: { email: contains(q) } }],
        });
      }
      if (status) conditions.push(statusAt(status, now));
      if (reported !== undefined) {
        conditions.push(reported ? { reports: { some: { status: "OPEN" } } } : { reports: { none: { status: "OPEN" } } });
      }
      const where = { AND: conditions };
      const [total, rows] = await Promise.all([
        db.auction.count({ where }),
        db.auction.findMany({
          where,
          include: adminAuctionInclude,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return { items: rows.map((row) => toAdminAuction(row, now)), ...paging(page, pageSize, total) };
    },

    async auction(id: string): Promise<AdminAuction> {
      const row = await db.auction.findUniqueOrThrow({ where: { id }, include: adminAuctionInclude });
      return toAdminAuction(row, clock.now());
    },

    async users(query: AdminUsersQuery | Record<string, unknown>): Promise<AdminUserPage> {
      const { q, suspended, page, pageSize } = AdminUsersQuerySchema.parse(query);
      const conditions: Prisma.UserWhereInput[] = [];
      if (q) {
        const [first, ...rest] = q.split(/\s+/);
        conditions.push({
          OR: [
            { email: contains(q) },
            { firstName: contains(q) },
            { lastName: contains(q) },
            ...(rest.length ? [{ firstName: contains(first ?? ""), lastName: contains(rest.join(" ")) }] : []),
          ],
        });
      }
      if (suspended !== undefined) conditions.push({ suspendedAt: suspended ? { not: null } : null });
      const where = { AND: conditions };
      const [total, rows] = await Promise.all([
        db.user.count({ where }),
        db.user.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
      ]);
      return { items: rows.map(toAdminUser), ...paging(page, pageSize, total) };
    },

    async user(id: string): Promise<AdminUserDetail> {
      const user = await db.user.findUnique({ where: { id } });
      if (!user) throw new AppError(404, ModerationErrorCode.UserNotFound, "There is no such user.");
      const now = clock.now();
      const [auctions, auctionCount, bidCount, voidedBidCount, reportsMade, openReportsAgainst] = await Promise.all([
        db.auction.findMany({
          where: { sellerId: id },
          include: adminAuctionInclude,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        }),
        db.auction.count({ where: { sellerId: id } }),
        db.bid.count({ where: { bidderId: id } }),
        db.bid.count({ where: { bidderId: id, voidedAt: { not: null } } }),
        db.report.count({ where: { reporterId: id } }),
        db.report.count({ where: { status: "OPEN", auction: { sellerId: id } } }),
      ]);
      return {
        ...toAdminUser(user),
        phone: user.phone,
        suspensionReason: user.suspensionReason,
        auctions: auctions.map((row) => toAdminAuction(row, now)),
        auctionCount,
        bidCount,
        voidedBidCount,
        reportsMade,
        openReportsAgainst,
      };
    },

    async auditLog(query: AuditLogQuery | Record<string, unknown>): Promise<AuditLogPage> {
      const { action, targetId, page, pageSize } = AuditLogQuerySchema.parse(query);
      const where = { ...(action ? { action } : {}), ...(targetId ? { targetId } : {}) };
      const [total, rows] = await Promise.all([
        db.auditLogEntry.count({ where }),
        db.auditLogEntry.findMany({
          where,
          include: { admin: { select: refSelect } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return {
        items: rows.map((row) => ({
          id: row.id,
          action: row.action,
          admin: toRef(row.admin),
          target: { type: row.targetType, id: row.targetId, label: row.targetLabel },
          reason: row.reason,
          details: (row.details ?? {}) as Record<string, unknown>,
          createdAt: row.createdAt.toISOString(),
        })),
        ...paging(page, pageSize, total),
      };
    },
  };
}
