import type { Auction, AuctionSummary, PublicUser } from "@cardealer/contracts";
import type { Auction as AuctionRow, User } from "../../generated/prisma/client.ts";
import { auctionStatusAt, timeLeftAt } from "./auction-status.ts";

/** How other users see someone: first name and last initial ("Ama M."). Never the email or full surname. */
export function publicUser(user: Pick<User, "id" | "firstName" | "lastName">): PublicUser {
  const initial = user.lastName.trim().charAt(0).toUpperCase();
  return { id: user.id, displayName: initial ? `${user.firstName} ${initial}.` : user.firstName };
}

/** Include this when loading an Auction for `toAuctionView`. */
export const auctionViewInclude = {
  seller: { select: { id: true, firstName: true, lastName: true } },
} as const;

export type AuctionWithSeller = AuctionRow & { seller: Pick<User, "id" | "firstName" | "lastName"> };

/** The API representation of an Auction, with `status` and `timeLeft` computed at `now`. */
export function toAuctionView(row: AuctionWithSeller, now: Date): Auction {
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

/** An Auction as a result card (browse, home page, Similar Auctions): the fields of `toAuctionView` a card shows. */
export function toAuctionSummary(row: AuctionWithSeller, now: Date): AuctionSummary {
  const view = toAuctionView(row, now);
  const { make, model, year, mileageKm, transmission, fuelType, bodyType } = view.vehicle;
  return {
    id: view.id,
    title: view.title,
    status: view.status,
    vehicle: { make, model, year, mileageKm, transmission, fuelType, bodyType },
    location: view.location,
    startingBid: view.startingBid,
    buyNowPrice: view.buyNowPrice,
    currentBid: view.currentBid,
    bidCount: view.bidCount,
    startsAt: view.startsAt,
    endsAt: view.endsAt,
    timeLeft: view.timeLeft,
    createdAt: view.createdAt,
  };
}
