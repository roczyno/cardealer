import {
  AuctionErrorCode,
  ModerationErrorCode,
  type CreateReportRequest,
  type Report,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { isUniqueViolation, type Transaction } from "../../db/client.ts";
import type { AdminAction, AuditTargetType, Prisma } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import type { AuctionEvent } from "../../ports/auction-events.ts";
import { afterCommit } from "../auctions/after-commit.ts";
import { auctionStatusAt, OPEN_STATUSES, statusAt } from "../auctions/auction-status.ts";
import { buyNowAvailableAt, minimumBidFor } from "../auctions/auction-view.ts";
import { sessionService } from "../auth/sessions.ts";

// Moderation (spec 6.1). Every admin action runs in one transaction with its audit log entry; side
// effects (events, notifications through their subscribers, socket disconnects) only after commit.

/** What the Seller and Bidders of an Auction removed by a suspension are told. */
export const SELLER_SUSPENDED_REASON = "The Seller's account was suspended.";

const auctionNotFound = () => new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
const auctionRemoved = () => new AppError(409, AuctionErrorCode.Removed, "CarDealer already removed this Auction.");
const userNotFound = () => new AppError(404, ModerationErrorCode.UserNotFound, "There is no such user.");

export interface AuditInput {
  adminId: string;
  action: AdminAction;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel: string;
  reason?: string | null;
  details?: Prisma.InputJsonObject;
}

/** Writes one audit log entry, inside the action's own transaction. */
export async function audit(tx: Transaction, now: Date, entry: AuditInput): Promise<void> {
  await tx.auditLogEntry.create({ data: { ...entry, reason: entry.reason ?? null, details: entry.details ?? {}, createdAt: now } });
}

export function moderationService(deps: Dependencies) {
  const { db, clock, config } = deps;
  const sessions = sessionService(deps);

  /** Resolves the open Reports of these Auctions as AUCTION_REMOVED; returns their ids. */
  async function resolveReportsOf(tx: Transaction, auctionIds: string[], adminId: string, reason: string, now: Date) {
    if (auctionIds.length === 0) return [];
    const resolved = await tx.report.updateManyAndReturn({
      where: { auctionId: { in: auctionIds }, status: "OPEN" },
      data: { status: "AUCTION_REMOVED", resolvedById: adminId, resolvedAt: now, resolutionNote: reason },
      select: { id: true },
    });
    return resolved.map(({ id }) => id);
  }

  /**
   * Voids the user's Bids on one Active Auction and recomputes its bidding state from the valid Bids
   * left: Current Bid and high bidder from the highest one, Bid count from how many there are. The end
   * time (with any Extension a voided Bid caused) is kept: it never moves earlier. Null when the
   * Auction is no longer Active once locked.
   */
  async function voidBidsOn(tx: Transaction, auctionId: string, bidderId: string, now: Date) {
    // The same row lock a Bid's conditional update takes: Bids on this Auction wait for us.
    await tx.$queryRaw`SELECT 1 FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;
    const before = await tx.auction.findUniqueOrThrow({ where: { id: auctionId } });
    if (auctionStatusAt(before, now) !== "ACTIVE") return null;
    const { count } = await tx.bid.updateMany({ where: { auctionId, bidderId, voidedAt: null }, data: { voidedAt: now } });
    if (count === 0) return null;
    const [top, bidCount] = await Promise.all([
      tx.bid.findFirst({ where: { auctionId, voidedAt: null }, orderBy: { amount: "desc" }, select: { amount: true, bidderId: true } }),
      tx.bid.count({ where: { auctionId, voidedAt: null } }),
    ]);
    const after = await tx.auction.update({
      where: { id: auctionId },
      data: { currentBid: top?.amount ?? null, highBidderId: top?.bidderId ?? null, bidCount, updatedAt: now },
    });
    const event: AuctionEvent = {
      type: "BIDS_VOIDED",
      auctionId,
      voidedBidderId: bidderId,
      currentBid: after.currentBid,
      highBidderId: after.highBidderId,
      bidCount: after.bidCount,
      minimumBid: minimumBidFor(after, config),
      buyNowAvailable: buyNowAvailableAt(after, now),
      endsAt: after.endsAt,
    };
    return { voided: count, event };
  }

  return {
    /** A user Reports an Auction (any signed-in user but its Seller; once per Auction). */
    async report(auctionId: string, reporterId: string, input: CreateReportRequest): Promise<Report> {
      const auction = await db.auction.findUnique({ where: { id: auctionId }, select: { sellerId: true, status: true } });
      if (!auction) throw auctionNotFound();
      if (auction.sellerId === reporterId) {
        throw new AppError(403, ModerationErrorCode.OwnAuction, "You can't report your own Auction.");
      }
      if (auction.status === "REMOVED") throw auctionRemoved();
      try {
        const row = await db.report.create({
          data: { auctionId, reporterId, category: input.category, details: input.details, createdAt: clock.now() },
        });
        return {
          id: row.id,
          auctionId: row.auctionId,
          category: row.category,
          details: row.details,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
        };
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError(409, ModerationErrorCode.AlreadyReported, "You have already reported this Auction.");
        }
        throw error;
      }
    },

    /** An Admin dismisses an open Report: the Auction stays up. */
    async dismissReport(reportId: string, adminId: string, note: string | undefined): Promise<void> {
      const now = clock.now();
      await db.$transaction(async (tx) => {
        const [dismissed] = await tx.report.updateManyAndReturn({
          where: { id: reportId, status: "OPEN" },
          data: { status: "DISMISSED", resolvedById: adminId, resolvedAt: now, resolutionNote: note ?? null },
          select: { id: true, auction: { select: { title: true } } },
        });
        if (!dismissed) {
          const exists = await tx.report.findUnique({ where: { id: reportId }, select: { id: true } });
          if (!exists) throw new AppError(404, ModerationErrorCode.NotFound, "There is no such Report.");
          throw new AppError(409, ModerationErrorCode.ReportResolved, "This Report has already been resolved.");
        }
        await audit(tx, now, {
          adminId,
          action: "REPORT_DISMISSED",
          targetType: "REPORT",
          targetId: reportId,
          targetLabel: dismissed.auction.title,
          reason: note,
        });
      });
    },

    /**
     * An Admin removes a Scheduled or Active Auction: Removed, no Winner, no Sale, hidden from lists.
     * One conditional update, so it serialises with Bids, Buy Now and the close job on the row.
     */
    async removeAuction(auctionId: string, adminId: string, reason: string): Promise<void> {
      const now = clock.now();
      const removed = await db.$transaction(async (tx) => {
        const [row] = await tx.auction.updateManyAndReturn({
          where: { id: auctionId, status: { in: [...OPEN_STATUSES] }, endsAt: { gt: now } },
          data: { status: "REMOVED", removedAt: now, removalReason: reason, updatedAt: now },
          select: { id: true, title: true },
        });
        if (!row) {
          const existing = await tx.auction.findUnique({ where: { id: auctionId }, select: { status: true } });
          if (!existing) throw auctionNotFound();
          if (existing.status === "REMOVED") throw auctionRemoved();
          throw new AppError(409, AuctionErrorCode.Closed, "This Auction has closed, so it can't be removed.");
        }
        const resolvedReportIds = await resolveReportsOf(tx, [auctionId], adminId, reason, now);
        await audit(tx, now, {
          adminId,
          action: "AUCTION_REMOVED",
          targetType: "AUCTION",
          targetId: auctionId,
          targetLabel: row.title,
          reason,
          details: { resolvedReportIds },
        });
        return row;
      });
      await afterCommit(deps, { events: [{ type: "AUCTION_REMOVED", auctionId: removed.id, reason, removedAt: now }] });
    },

    /**
     * An Admin suspends a user, all in one transaction: no more log in (sessions revoked); their
     * Scheduled and Active Auctions Removed; their Bids on Active Auctions voided, each Current Bid
     * recomputed. Then, after commit: their sockets are disconnected and everyone affected is told
     * (through the Auction events' notification subscriber).
     */
    async suspendUser(userId: string, adminId: string, reason: string): Promise<void> {
      const now = clock.now();
      const events = await db.$transaction(async (tx) => {
        // Bids, sign-ins and new Auctions take this row FOR SHARE / FOR UPDATE: they serialise with us.
        const [user] = await tx.$queryRaw<Array<{ email: string; role: string; suspendedAt: Date | null }>>`
          SELECT email, role, suspended_at AS "suspendedAt" FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        if (!user) throw userNotFound();
        if (user.role === "ADMIN") {
          throw new AppError(409, ModerationErrorCode.CannotSuspendAdmin, "Admins can't be suspended.");
        }
        if (user.suspendedAt) throw new AppError(409, ModerationErrorCode.AlreadySuspended, "This user is already suspended.");

        await tx.user.update({ where: { id: userId }, data: { suspendedAt: now, suspensionReason: reason, updatedAt: now } });
        await sessions.revokeAll(userId, "SUSPENDED", { tx });

        const removed = await tx.auction.updateManyAndReturn({
          where: { sellerId: userId, status: { in: [...OPEN_STATUSES] }, endsAt: { gt: now } },
          data: { status: "REMOVED", removedAt: now, removalReason: SELLER_SUSPENDED_REASON, updatedAt: now },
          select: { id: true },
        });
        const removedAuctionIds = removed.map(({ id }) => id);
        const resolvedReportIds = await resolveReportsOf(tx, removedAuctionIds, adminId, SELLER_SUSPENDED_REASON, now);

        const bidOn = await tx.auction.findMany({
          where: { ...statusAt("ACTIVE", now), bids: { some: { bidderId: userId, voidedAt: null } } },
          select: { id: true },
          orderBy: { id: "asc" },
        });
        const voidings = [];
        for (const { id } of bidOn) {
          const voiding = await voidBidsOn(tx, id, userId, now);
          if (voiding) voidings.push(voiding);
        }

        await audit(tx, now, {
          adminId,
          action: "USER_SUSPENDED",
          targetType: "USER",
          targetId: userId,
          targetLabel: user.email,
          reason,
          details: {
            removedAuctionIds,
            recomputedAuctionIds: voidings.map(({ event }) => event.auctionId),
            voidedBidCount: voidings.reduce((sum, { voided }) => sum + voided, 0),
            resolvedReportIds,
          },
        });

        return [
          ...removedAuctionIds.map(
            (auctionId): AuctionEvent => ({ type: "AUCTION_REMOVED", auctionId, reason: SELLER_SUSPENDED_REASON, removedAt: now }),
          ),
          ...voidings.map(({ event }) => event),
        ];
      });

      await deps.realtime.disconnectSessions({ userId });
      await afterCommit(deps, { events });
    },

    /** Restores access only: Removed Auctions and Voided Bids stay as they are. */
    async unsuspendUser(userId: string, adminId: string): Promise<void> {
      const now = clock.now();
      await db.$transaction(async (tx) => {
        const [user] = await tx.$queryRaw<Array<{ email: string; suspendedAt: Date | null }>>`
          SELECT email, suspended_at AS "suspendedAt" FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        if (!user) throw userNotFound();
        if (!user.suspendedAt) throw new AppError(409, ModerationErrorCode.NotSuspended, "This user is not suspended.");
        await tx.user.update({ where: { id: userId }, data: { suspendedAt: null, suspensionReason: null, updatedAt: now } });
        await audit(tx, now, {
          adminId,
          action: "USER_UNSUSPENDED",
          targetType: "USER",
          targetId: userId,
          targetLabel: user.email,
        });
      });
    },
  };
}
