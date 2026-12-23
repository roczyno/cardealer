import { RATING_EDIT_HOURS, RatingErrorCode, SaleErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Rating as RatingRow } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { roleOf } from "../sales/sale-view.ts";
import type { RatingSnapshot } from "./rating-events.ts";
import { ratingClosesAt } from "./rating-view.ts";

const HOUR = 60 * 60 * 1000;

const saleNotFound = () => new AppError(404, SaleErrorCode.NotFound, "There is no such Sale.");
const notCompleted = () =>
  new AppError(409, RatingErrorCode.SaleNotCompleted, "You can rate the other party once the Sale is Completed.");
const windowClosed = () =>
  new AppError(409, RatingErrorCode.WindowClosed, "Ratings for this Sale closed 30 days after it was Completed.");
const locked = () =>
  new AppError(409, RatingErrorCode.Locked, "Your Rating can no longer be changed: it was given more than 24 hours ago.");

function snapshot(row: RatingRow, auctionId: string): RatingSnapshot {
  return {
    id: row.id,
    saleId: row.saleId,
    auctionId,
    raterId: row.raterId,
    raterRole: row.raterRole,
    rateeId: row.rateeId,
    score: row.score,
    comment: row.comment,
  };
}

/** Ratings (3.5): the two parties of a Completed Sale rate each other. */
export function ratingService(deps: Dependencies) {
  const { db, clock, logger, ratingEvents } = deps;

  /**
   * Gives the caller's Rating of the other party, or edits it. One per party per Sale: a new one only
   * within 30 days of completion, an edit only within 24 hours of giving it. Returns whether it was new.
   */
  async function rate(saleId: string, userId: string, input: { score: number; comment: string }): Promise<{ created: boolean }> {
    const now = clock.now();
    const sale = await db.sale.findUnique({
      where: { id: saleId },
      select: { id: true, auctionId: true, sellerId: true, winnerId: true, status: true, resolvedAt: true },
    });
    const role = sale && roleOf(sale, userId);
    if (!sale || !role) throw saleNotFound();
    if (sale.status !== "COMPLETED" || !sale.resolvedAt) throw notCompleted();

    const existing = await db.rating.findUnique({
      where: { saleId_raterId: { saleId, raterId: userId } },
      select: { id: true },
    });
    if (!existing) {
      if (now > ratingClosesAt(sale.resolvedAt)) throw windowClosed();
      const [created] = await db.rating.createManyAndReturn({
        data: [
          {
            saleId,
            raterId: userId,
            rateeId: role === "SELLER" ? sale.winnerId : sale.sellerId,
            raterRole: role,
            score: input.score,
            comment: input.comment,
            createdAt: now,
            updatedAt: now,
          },
        ],
        // A simultaneous request from the same party got there first: this one becomes an edit.
        skipDuplicates: true,
      });
      if (created) {
        logger.info({ saleId, ratingId: created.id }, "Rating given");
        await ratingEvents.publish({ type: "RATING_GIVEN", rating: snapshot(created, sale.auctionId) });
        return { created: true };
      }
    }

    // Conditional on the edit window (ratingEditableUntil), checked against the stored creation time.
    const [edited] = await db.rating.updateManyAndReturn({
      where: { saleId, raterId: userId, createdAt: { gte: new Date(now.getTime() - RATING_EDIT_HOURS * HOUR) } },
      data: { score: input.score, comment: input.comment, updatedAt: now },
    });
    if (!edited) throw locked();
    await ratingEvents.publish({ type: "RATING_EDITED", rating: snapshot(edited, sale.auctionId) });
    return { created: false };
  }

  return { rate };
}
