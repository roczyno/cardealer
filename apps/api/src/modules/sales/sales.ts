import { SaleErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { roleOf, saleViewInclude, toSaleSnapshot, toSaleView } from "./sale-view.ts";

const saleNotFound = () => new AppError(404, SaleErrorCode.NotFound, "There is no such Sale.");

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

  return { openForAuction, listFor, getFor };
}
