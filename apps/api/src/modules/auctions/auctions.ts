import { AuctionErrorCode, CommonErrorCode, type CreateAuctionInput } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { isForeignKeyViolation } from "../../db/client.ts";
import { AppError } from "../../http/errors.ts";
import { lockUnlessSuspended } from "../moderation/suspension.ts";
import { assertCanAddAuction } from "../plans/plans.ts";
import { photoService } from "../photos/photos.ts";
import { afterCommit } from "./after-commit.ts";
import { OPEN_STATUSES } from "./auction-status.ts";
import { reputationOf } from "../ratings/reputation.ts";
import { auctionViewInclude, toAuctionView, type AuctionWithSeller } from "./auction-view.ts";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

interface FieldProblem {
  path: string;
  message: string;
  code: "custom";
}

const notFound = () => new AppError(404, AuctionErrorCode.NotFound, "There is no such Auction.");
const notSeller = () => new AppError(403, AuctionErrorCode.NotSeller, "Only the Seller can do this.");
const hasBids = () =>
  new AppError(409, AuctionErrorCode.HasBids, "This Auction has Bids, so it now runs to its end time.");
export const removed = () =>
  new AppError(409, AuctionErrorCode.Removed, "CarDealer removed this Auction, so it can't be changed.");
const alreadyClosed = () => new AppError(409, AuctionErrorCode.Closed, "This Auction is already Closed.");
const notDeletable = () =>
  new AppError(
    409,
    AuctionErrorCode.NotDeletable,
    "Other users have messaged you about or reported this Auction, so it can't be deleted. Close it instead.",
  );

function formatDuration(ms: number): string {
  if (ms % DAY === 0) return `${ms / DAY} day${ms === DAY ? "" : "s"}`;
  if (ms % (60 * MINUTE) === 0) return `${ms / (60 * MINUTE)} hour${ms === 60 * MINUTE ? "" : "s"}`;
  return `${ms / MINUTE} minutes`;
}

/** No Bid has been accepted and nobody has used Buy Now. */
const noBidsYet = { bidCount: 0, winnerId: null } as const;

/**
 * Why a Seller's close or delete matched no row. Not the Seller, then Bids (or a Winner), else the
 * Auction is Closed or past its end time (only close checks that, so delete never gets here).
 */
function whyRefused(
  row: { sellerId: string; bidCount: number; winnerId: string | null; status: string },
  userId: string,
): AppError {
  if (row.sellerId !== userId) return notSeller();
  if (row.status === "REMOVED") return removed();
  if (row.bidCount > 0 || row.winnerId !== null) return hasBids();
  return alreadyClosed();
}

export function auctionService(deps: Dependencies) {
  const { db, clock, config } = deps;
  const photos = photoService(deps);
  const minDuration = config.AUCTION_MIN_DURATION_MINUTES * MINUTE;
  const maxDuration = config.AUCTION_MAX_DURATION_DAYS * DAY;

  /** Rules that depend on the clock or config, reported like schema validation (400 with per-field details). */
  function timingProblems(input: CreateAuctionInput, now: Date, startsAt: Date, endsAt: Date): FieldProblem[] {
    const problems: FieldProblem[] = [];
    const problem = (path: string, message: string) => problems.push({ path, message, code: "custom" });

    if (input.vehicle.year > now.getUTCFullYear() + 1) problem("vehicle.year", "Enter a year that is not in the future");
    if (startsAt < now) problem("startsAt", "Choose a start time that is not in the past");
    const duration = endsAt.getTime() - startsAt.getTime();
    if (duration <= 0) problem("endsAt", "Choose an end time after the start time");
    else if (duration < minDuration) problem("endsAt", `Run the Auction for at least ${formatDuration(minDuration)}`);
    else if (duration > maxDuration) problem("endsAt", `Run the Auction for at most ${formatDuration(maxDuration)}`);
    return problems;
  }

  /** The Auction view of `row` at `now`, with its Seller's Reputation. */
  async function view(row: AuctionWithSeller, now: Date) {
    return toAuctionView(row, now, deps, await reputationOf(db, row.sellerId));
  }

  async function load(id: string) {
    const row = await db.auction.findUnique({ where: { id }, include: auctionViewInclude });
    if (!row) throw notFound();
    return row;
  }

  return {
    async create(sellerId: string, input: CreateAuctionInput) {
      const now = clock.now();
      const startsAt = input.startsAt ? new Date(input.startsAt) : now;
      const endsAt = new Date(input.endsAt);
      const problems = [
        ...timingProblems(input, now, startsAt, endsAt),
        ...(await photos.problemsWith(sellerId, input.photoIds, now)),
      ];
      if (problems.length > 0) {
        throw new AppError(400, CommonErrorCode.ValidationFailed, "The request is invalid", problems);
      }

      const { vehicle, location } = input;
      const status = startsAt > now ? "SCHEDULED" : "ACTIVE";
      const row = await db.$transaction(async (tx) => {
        await assertCanAddAuction(tx, sellerId, now);
        // assertCanAddAuction locked the Seller's row: a suspension can't slip in before this insert.
        await lockUnlessSuspended(tx, sellerId);
        const auction = await tx.auction.create({
          data: {
            sellerId,
            title: input.title,
            make: vehicle.make,
            model: vehicle.model,
            year: vehicle.year,
            mileageKm: vehicle.mileageKm,
            engineSizeCc: vehicle.engineSizeCc ?? null,
            colour: vehicle.colour,
            transmission: vehicle.transmission,
            fuelType: vehicle.fuelType,
            bodyType: vehicle.bodyType,
            conditionIssues: vehicle.conditionIssues,
            conditionNotes: vehicle.conditionNotes,
            description: vehicle.description,
            vin: vehicle.vin,
            region: location.region,
            city: location.city,
            startingBid: input.startingBid,
            buyNowPrice: input.buyNowPrice,
            status,
            startsAt,
            endsAt,
            createdAt: now,
            updatedAt: now,
          },
        });
        await photos.attach(tx, auction.id, sellerId, input.photoIds, now);
        return tx.auction.findUniqueOrThrow({ where: { id: auction.id }, include: auctionViewInclude });
      });
      await afterCommit(deps, { created: { id: row.id, status, startsAt, endsAt } });
      return view(row, now);
    },

    async get(id: string) {
      return view(await load(id), clock.now());
    },

    /**
     * The Seller closes their Auction early, as Unsold. One conditional update (like a Bid, ADR-0004),
     * so a Bid committed first makes it match no row, and a Bid arriving after finds it Closed.
     */
    async closeBySeller(id: string, userId: string) {
      const now = clock.now();
      const { count } = await db.auction.updateMany({
        where: { id, sellerId: userId, ...noBidsYet, status: { in: [...OPEN_STATUSES] }, endsAt: { gt: now } },
        data: { status: "CLOSED", closedAt: now, closeReason: "SELLER_CLOSED", updatedAt: now },
      });
      const row = await load(id);
      if (count === 0) throw whyRefused(row, userId);
      await afterCommit(deps, {
        events: [
          {
            type: "AUCTION_CLOSED",
            auctionId: id,
            closeReason: "SELLER_CLOSED",
            winnerId: null,
            currentBid: null,
            closedAt: now,
          },
        ],
      });
      return view(row, now);
    },

    /**
     * The Seller deletes their Auction: only while it has no Bids and no Winner, and nothing of other users'
     * hangs off it (a Conversation, or a Report still waiting for an Admin). Otherwise they close it (ADR-0010).
     */
    async deleteBySeller(id: string, userId: string) {
      // A Removed Auction stays, as the record of the moderation.
      const deletable = {
        ...noBidsYet,
        status: { not: "REMOVED" },
        conversations: { none: {} },
        reports: { none: { status: "OPEN" } },
      } as const;
      let count: number;
      try {
        ({ count } = await db.auction.deleteMany({ where: { id, sellerId: userId, ...deletable } }));
      } catch (error) {
        // A Conversation started in the same instant still holds the Auction (ON DELETE RESTRICT).
        if (isForeignKeyViolation(error)) throw notDeletable();
        throw error;
      }
      if (count > 0) return;
      const row = await load(id);
      if (row.sellerId === userId && row.status !== "REMOVED" && row.bidCount === 0 && row.winnerId === null) {
        throw notDeletable();
      }
      throw whyRefused(row, userId);
    },
  };
}
