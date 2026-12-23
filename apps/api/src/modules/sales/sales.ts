import { SaleErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import type { SaleEvent } from "./sale-events.ts";
import { roleOf, saleViewInclude, toSaleSnapshot, toSaleView } from "./sale-view.ts";

const saleNotFound = () => new AppError(404, SaleErrorCode.NotFound, "There is no such Sale.");
const saleResolved = (status: string) =>
  new AppError(
    409,
    SaleErrorCode.Resolved,
    status === "COMPLETED" ? "This Sale is already Completed." : "This Sale has already Fell Through.",
  );

interface LockedSale {
  id: string;
  sellerId: string;
  winnerId: string;
  status: "PENDING" | "COMPLETED" | "FELL_THROUGH";
  sellerConfirmedAt: Date | null;
  winnerConfirmedAt: Date | null;
}

/** Sales (ADR-0006): opened when an Auction closes with a Winner, then resolved by its two parties. */
export function saleService(deps: Dependencies) {
  const { db, clock, logger, storage, saleEvents } = deps;

  /**
   * Opens the Sale of a Closed Auction that has a Winner, at the winning amount. Idempotent: an
   * Auction has at most one Sale (unique `auction_id`), so a retried or duplicate run, or the sweep
   * racing the after-close job, creates nothing more and publishes nothing. Returns whether it created one.
   */
  async function openForAuction(auctionId: string): Promise<boolean> {
    const auction = await db.auction.findUnique({
      where: { id: auctionId },
      select: { status: true, sellerId: true, winnerId: true, currentBid: true },
    });
    if (auction?.status !== "CLOSED" || !auction.winnerId || auction.currentBid === null) return false;
    const now = clock.now();
    const [created] = await db.sale.createManyAndReturn({
      data: [
        {
          auctionId,
          sellerId: auction.sellerId,
          winnerId: auction.winnerId,
          amount: auction.currentBid,
          createdAt: now,
          updatedAt: now,
        },
      ],
      skipDuplicates: true,
    });
    if (!created) return false;
    logger.info({ saleId: created.id, auctionId }, "Sale created");
    await saleEvents.publish({ type: "SALE_CREATED", sale: toSaleSnapshot(created) });
    return true;
  }

  /** Every Sale `userId` is a party to, newest first. */
  async function listFor(userId: string) {
    const rows = await db.sale.findMany({
      where: { OR: [{ sellerId: userId }, { winnerId: userId }] },
      include: saleViewInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map((row) => toSaleView(row, roleOf(row, userId) ?? "WINNER", storage));
  }

  /** The Sale as `userId` sees it; 404 unless they are one of its two parties. */
  async function getFor(saleId: string, userId: string) {
    const row = await db.sale.findUnique({ where: { id: saleId }, include: saleViewInclude });
    const role = row && roleOf(row, userId);
    if (!row || !role) throw saleNotFound();
    return toSaleView(row, role, storage);
  }

  /**
   * Runs `change` on the Sale with its row locked, so the two parties' confirmations and Fell Through
   * serialise. 404 unless `userId` is a party; 409 once it is resolved. Publishes the returned event
   * after commit and returns the Sale as `userId` sees it.
   */
  async function changeAs(
    saleId: string,
    userId: string,
    change: (
      sale: LockedSale,
      role: "SELLER" | "WINNER",
      tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
      now: Date,
    ) => Promise<SaleEvent | null>,
  ) {
    const now = clock.now();
    const event = await db.$transaction(async (tx) => {
      const [sale] = await tx.$queryRaw<LockedSale[]>`
        SELECT id, seller_id AS "sellerId", winner_id AS "winnerId", status::text AS status,
               seller_confirmed_at AS "sellerConfirmedAt", winner_confirmed_at AS "winnerConfirmedAt"
        FROM sales WHERE id = ${saleId}::uuid FOR UPDATE`;
      const role = sale && roleOf(sale, userId);
      if (!sale || !role) throw saleNotFound();
      if (sale.status !== "PENDING") throw saleResolved(sale.status);
      return change(sale, role, tx, now);
    });
    if (event) await saleEvents.publish(event);
    return getFor(saleId, userId);
  }

  /** Records the caller's confirmation; the second one makes the Sale Completed. Repeating it changes nothing. */
  function confirm(saleId: string, userId: string) {
    return changeAs(saleId, userId, async (sale, role, tx, now) => {
      const mine = role === "SELLER" ? sale.sellerConfirmedAt : sale.winnerConfirmedAt;
      if (mine) return null;
      const theirs = role === "SELLER" ? sale.winnerConfirmedAt : sale.sellerConfirmedAt;
      const updated = await tx.sale.update({
        where: { id: sale.id },
        data: {
          ...(role === "SELLER" ? { sellerConfirmedAt: now } : { winnerConfirmedAt: now }),
          ...(theirs ? { status: "COMPLETED", resolvedAt: now } : {}),
          updatedAt: now,
        },
      });
      return { type: theirs ? "SALE_COMPLETED" : "SALE_CONFIRMED", sale: toSaleSnapshot(updated), by: role };
    });
  }

  /** Marks the Sale Fell Through, with the caller's reason. Final. */
  function markFellThrough(saleId: string, userId: string, reason: string) {
    return changeAs(saleId, userId, async (sale, role, tx, now) => {
      const updated = await tx.sale.update({
        where: { id: sale.id },
        data: { status: "FELL_THROUGH", fellThroughBy: role, fellThroughReason: reason, resolvedAt: now, updatedAt: now },
      });
      return { type: "SALE_FELL_THROUGH", sale: toSaleSnapshot(updated), by: role, reason };
    });
  }

  return { openForAuction, listFor, getFor, confirm, markFellThrough };
}
