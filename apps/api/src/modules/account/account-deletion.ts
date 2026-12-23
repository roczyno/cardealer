import { AccountErrorCode, DELETED_USER_NAME, type AccountDeletionBlocker } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Transaction } from "../../db/client.ts";
import { AppError } from "../../http/errors.ts";
import { verifyPassword } from "../auth/password.ts";
import { sessionService } from "../auth/sessions.ts";
import { OPEN_STATUSES } from "../auctions/auction-status.ts";

/** Deleted accounts get an address at a reserved domain (RFC 2606): unique, never deliverable. */
export const DELETED_EMAIL_DOMAIN = "deleted.invalid";
export const deletedEmail = (userId: string) => `deleted-${userId}@${DELETED_EMAIL_DOMAIN}`;

const passwordIncorrect = () => new AppError(400, AccountErrorCode.PasswordIncorrect, "Your password is incorrect.");

/**
 * What must be settled before `userId` can leave: Scheduled or Active Auctions they sell (they can close
 * one before its first Bid, or wait for its end), Scheduled or Active Auctions where they hold the
 * Current Bid (a Bid is binding; Removed Auctions count for neither), and Pending Sales they are a party to (including a Closed Auction whose Sale the
 * after-close job has yet to open). Oldest first.
 */
async function openCommitments(tx: Transaction, userId: string): Promise<AccountDeletionBlocker[]> {
  const auctionSelect = { id: true, title: true } as const;
  const [selling, leading, unopenedSales, pendingSales] = await Promise.all([
    tx.auction.findMany({ where: { sellerId: userId, status: { in: [...OPEN_STATUSES] } }, select: auctionSelect, orderBy: { createdAt: "asc" } }),
    tx.auction.findMany({ where: { highBidderId: userId, status: { in: [...OPEN_STATUSES] } }, select: auctionSelect, orderBy: { createdAt: "asc" } }),
    tx.auction.findMany({
      where: { status: "CLOSED", winnerId: { not: null }, sale: null, OR: [{ sellerId: userId }, { winnerId: userId }] },
      select: auctionSelect,
      orderBy: { createdAt: "asc" },
    }),
    tx.sale.findMany({
      where: { status: "PENDING", OR: [{ sellerId: userId }, { winnerId: userId }] },
      select: { id: true, auction: { select: auctionSelect } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const auctionBlocker = (kind: AccountDeletionBlocker["kind"]) => (auction: { id: string; title: string }) =>
    ({ kind, auctionId: auction.id, title: auction.title, saleId: null }) satisfies AccountDeletionBlocker;
  return [
    ...selling.map(auctionBlocker("SELLING")),
    ...leading.map(auctionBlocker("LEADING_BID")),
    ...unopenedSales.map(auctionBlocker("PENDING_SALE")),
    ...pendingSales.map((sale) => ({ kind: "PENDING_SALE" as const, auctionId: sale.auction.id, title: sale.auction.title, saleId: sale.id })),
  ];
}

/**
 * Account deletion (6.3). The user row stays, because Bids, Sales, Ratings and Messages point at it and
 * other people's history must not change; it is anonymised instead.
 */
export function accountDeletion(deps: Dependencies) {
  const { db, clock } = deps;
  const sessions = sessionService(deps);

  return {
    /**
     * Anonymises `userId` to "Deleted user" and ends every session, in one transaction. Accounts with a
     * password must confirm it; open commitments (see `openCommitments`) refuse it with 409.
     */
    async delete(userId: string, currentPassword: string | undefined): Promise<void> {
      const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
      if (user.passwordHash && !(currentPassword && (await verifyPassword(currentPassword, user.passwordHash)))) {
        throw passwordIncorrect();
      }
      const now = clock.now();
      await db.$transaction(async (tx) => {
        // Serialises with a concurrent deletion, and with Bids and new Auctions (they take a share lock in
        // `lockUnlessSuspended` and are refused once this commits), so none slips in after the check.
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const blockers = await openCommitments(tx, userId);
        if (blockers.length > 0) {
          throw new AppError(
            409,
            AccountErrorCode.AccountHasOpenCommitments,
            "Settle your open Auctions, leading Bids and Pending Sales before deleting your account.",
            { blockers },
          );
        }
        await tx.user.update({
          where: { id: userId },
          data: {
            firstName: DELETED_USER_NAME,
            lastName: "",
            email: deletedEmail(userId),
            passwordHash: null,
            phone: null,
            // A deleted Admin keeps no powers (and gets no Admin email).
            role: "USER",
            deletedAt: now,
            updatedAt: now,
          },
        });
        await tx.externalIdentity.deleteMany({ where: { userId } });
        await tx.oneTimeToken.deleteMany({ where: { userId } });
        // Their own inbox, settings and Watchlist mean nothing any more (emails still queued go with them).
        await tx.notification.deleteMany({ where: { userId } });
        await tx.notificationPreference.deleteMany({ where: { userId } });
        await tx.watchlistEntry.deleteMany({ where: { userId } });
        // A checkout left open must not buy a Plan for nobody; paid Payments stay as the record of the sale.
        await tx.payment.updateMany({
          where: { userId, status: "PENDING" },
          data: { status: "FAILED", failureReason: "The account was deleted before the payment completed.", updatedAt: now },
        });
        await sessions.revokeAll(userId, "ACCOUNT_DELETED", { tx });
      });
      await deps.realtime.disconnectSessions({ userId });
    },
  };
}
