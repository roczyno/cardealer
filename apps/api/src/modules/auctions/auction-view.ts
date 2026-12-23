import type { Auction, PublicUser } from "@cardealer/contracts";
import type { Auction as AuctionRow, Photo, User } from "../../generated/prisma/client.ts";
import type { ObjectStorage } from "../../ports/object-storage.ts";
import { auctionStatusAt, timeLeftAt } from "./auction-status.ts";

/** How other users see someone: first name and last initial ("Ama M."). Never the email or full surname. */
export function publicUser(user: Pick<User, "id" | "firstName" | "lastName">): PublicUser {
  const initial = user.lastName.trim().charAt(0).toUpperCase();
  return { id: user.id, displayName: initial ? `${user.firstName} ${initial}.` : user.firstName };
}

/** Include this when loading an Auction for `toAuctionView`. */
export const auctionViewInclude = {
  seller: { select: { id: true, firstName: true, lastName: true } },
  photos: { select: { id: true, key: true }, orderBy: { position: "asc" } },
} as const;

export type AuctionWithSeller = AuctionRow & {
  seller: Pick<User, "id" | "firstName" | "lastName">;
  photos: Array<Pick<Photo, "id" | "key">>;
};

/**
 * The API representation of an Auction, with `status` and `timeLeft` computed at `now`. Photo URLs
 * come from `storage` (the database keeps only object keys); pass `deps.storage`.
 */
export function toAuctionView(row: AuctionWithSeller, now: Date, storage: Pick<ObjectStorage, "publicUrl">): Auction {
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
    seller: publicUser(row.seller),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    closeReason: row.closeReason,
    outcome: finalised ? (row.winnerId ? "WINNER" : "UNSOLD") : null,
    timeLeft: timeLeftAt(row, now),
    serverTime: now.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
