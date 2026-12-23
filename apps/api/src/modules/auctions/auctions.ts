import { AuctionErrorCode, CommonErrorCode, type CreateAuctionInput } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { auctionViewInclude, toAuctionView } from "./auction-view.ts";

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
const alreadyClosed = () => new AppError(409, AuctionErrorCode.Closed, "This Auction is already Closed.");

function formatDuration(ms: number): string {
  if (ms % DAY === 0) return `${ms / DAY} day${ms === DAY ? "" : "s"}`;
  if (ms % (60 * MINUTE) === 0) return `${ms / (60 * MINUTE)} hour${ms === 60 * MINUTE ? "" : "s"}`;
  return `${ms / MINUTE} minutes`;
}

export function auctionService(deps: Dependencies) {
  const { db, clock, config } = deps;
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
      const problems = timingProblems(input, now, startsAt, endsAt);
      if (problems.length > 0) {
        throw new AppError(400, CommonErrorCode.ValidationFailed, "The request is invalid", problems);
      }

      const { vehicle, location } = input;
      const row = await db.auction.create({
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
          status: startsAt > now ? "SCHEDULED" : "ACTIVE",
          startsAt,
          endsAt,
          createdAt: now,
          updatedAt: now,
        },
        include: auctionViewInclude,
      });
      return toAuctionView(row, now);
    },

    async get(id: string) {
      return toAuctionView(await load(id), clock.now());
    },
  };
}
