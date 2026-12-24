import type { Auction, AuctionSummary, PublicUser, Reputation } from "@cardealer/contracts";
import type { Config } from "../../config.ts";
import type { Auction as AuctionRow, Photo, User } from "../../generated/prisma/client.ts";
import type { ObjectStorage } from "../../ports/object-storage.ts";
import type { SubscriptionPeriod } from "../plans/plans.ts";
import { auctionStatusAt, timeLeftAt } from "./auction-status.ts";
import { featuredAt } from "./featured.ts";

/** How other users see someone: first name and last initial ("Ama M."). Never the email or full surname. */
export function publicUser(user: Pick<User, "id" | "firstName" | "lastName">): PublicUser {
  const initial = user.lastName.trim().charAt(0).toUpperCase();
  return { id: user.id, displayName: initial ? `${user.firstName} ${initial}.` : user.firstName };
}

/** Include this when loading an Auction for `toAuctionView`. */
export const auctionViewInclude = {
  seller: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      // Featured is read from the Seller's Plan.
      subscription: { select: { plan: true, startsAt: true, endsAt: true } },
    },
  },
  photos: { select: { id: true, key: true }, orderBy: { position: "asc" } },
} as const;

export type AuctionWithSeller = AuctionRow & {
  seller: Pick<User, "id" | "firstName" | "lastName"> & { subscription: SubscriptionPeriod | null };
  photos: Array<Pick<Photo, "id" | "key">>;
};

/** The settings the view needs (pass `deps.config`). */
export type AuctionViewConfig = Pick<Config, "MINIMUM_INCREMENT_PESEWAS">;

/**
 * What the views need from the app: settings, and storage for photo URLs (the database keeps only
 * object keys). Pass `deps`.
 */
export interface AuctionViewDeps {
  config: AuctionViewConfig;
  storage: Pick<ObjectStorage, "publicUrl">;
}

type BidState = Pick<AuctionRow, "startingBid" | "currentBid">;

/** The lowest amount the next Bid may be: the Starting Bid, then the Current Bid plus the Minimum Increment. */
export function minimumBidFor(auction: BidState, config: AuctionViewConfig): number {
  return auction.currentBid === null ? auction.startingBid : auction.currentBid + config.MINIMUM_INCREMENT_PESEWAS;
}

/** Buy Now is open while the Auction is Active and its Current Bid is below the Buy Now Price. */
export function buyNowAvailableAt(
  auction: BidState & Pick<AuctionRow, "buyNowPrice" | "status" | "startsAt" | "endsAt">,
  now: Date,
): boolean {
  return (
    auction.buyNowPrice !== null &&
    auctionStatusAt(auction, now) === "ACTIVE" &&
    (auction.currentBid === null || auction.currentBid < auction.buyNowPrice)
  );
}

/** Everything in the Auction view but the Seller. */
function auctionFields(row: AuctionWithSeller, now: Date, { config, storage }: AuctionViewDeps): Omit<Auction, "seller"> {
  const status = auctionStatusAt(row, now);
  const finalised = row.status === "CLOSED";
  return {
    id: row.id,
    title: row.title,
    status,
    vehicle: {
      make: row.make,
      model: row.model,
      year: row.year,
      mileageKm: row.mileageKm,
      engineSizeCc: row.engineSizeCc,
      colour: row.colour,
      transmission: row.transmission,
      fuelType: row.fuelType,
      bodyType: row.bodyType,
      conditionIssues: row.conditionIssues,
      conditionNotes: row.conditionNotes,
      description: row.description,
      vin: row.vin,
    },
    location: { region: row.region, city: row.city },
    photos: row.photos.map((photo) => ({ id: photo.id, url: storage.publicUrl(photo.key) })),
    startingBid: row.startingBid,
    buyNowPrice: row.buyNowPrice,
    currentBid: row.currentBid,
    bidCount: row.bidCount,
    minimumBid: minimumBidFor(row, config),
    buyNowAvailable: buyNowAvailableAt(row, now),
    featured: featuredAt(row, now),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    closeReason: row.closeReason,
    outcome: finalised ? (row.winnerId ? "WINNER" : "UNSOLD") : null,
    removal:
      row.status === "REMOVED" && row.removedAt
        ? { removedAt: row.removedAt.toISOString(), reason: row.removalReason ?? "" }
        : null,
    timeLeft: timeLeftAt(row, now),
    serverTime: now.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The API representation of an Auction, with `status`, `timeLeft` and the bidding fields computed at
 * `now`, and the Seller card: pass the Seller's Reputation (`reputationOf(db, row.sellerId)`).
 */
export function toAuctionView(
  row: AuctionWithSeller,
  now: Date,
  deps: AuctionViewDeps,
  sellerReputation: Reputation,
): Auction {
  return { ...auctionFields(row, now, deps), seller: { ...publicUser(row.seller), reputation: sellerReputation } };
}

/** An Auction as a result card (browse, home page, Similar Auctions): the fields of `toAuctionView` a card shows. */
export function toAuctionSummary(row: AuctionWithSeller, now: Date, deps: AuctionViewDeps): AuctionSummary {
  const view = auctionFields(row, now, deps);
  const { make, model, year, mileageKm, transmission, fuelType, bodyType } = view.vehicle;
  return {
    id: view.id,
    title: view.title,
    status: view.status,
    vehicle: { make, model, year, mileageKm, transmission, fuelType, bodyType },
    location: view.location,
    coverPhoto: view.photos[0] ?? null,
    startingBid: view.startingBid,
    buyNowPrice: view.buyNowPrice,
    currentBid: view.currentBid,
    bidCount: view.bidCount,
    featured: view.featured,
    startsAt: view.startsAt,
    endsAt: view.endsAt,
    timeLeft: view.timeLeft,
    createdAt: view.createdAt,
  };
}
