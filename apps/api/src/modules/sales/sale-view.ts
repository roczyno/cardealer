import type { Sale } from "@cardealer/contracts";
import type { Sale as SaleRow, User } from "../../generated/prisma/client.ts";
import type { ObjectStorage } from "../../ports/object-storage.ts";
import { publicUser } from "../auctions/auction-view.ts";
import { raterSelect, toSaleRatingsView, type RatingWithRater } from "../ratings/rating-view.ts";
import type { SalePartyRole, SaleSnapshot } from "./sale-events.ts";

const partySelect = { id: true, firstName: true, lastName: true, phone: true } as const;

/** The parties and the Auction, without the Ratings (e.g. for `updateManyAndReturn`, which can't include them). */
export const salePartiesInclude = {
  seller: { select: partySelect },
  winner: { select: partySelect },
  auction: {
    select: {
      id: true,
      title: true,
      make: true,
      model: true,
      year: true,
      mileageKm: true,
      transmission: true,
      fuelType: true,
      bodyType: true,
      photos: { select: { id: true, key: true }, orderBy: { position: "asc" }, take: 1 },
    },
  },
} as const;

/** Include this when loading a Sale for `toSaleView`. */
export const saleViewInclude = { ...salePartiesInclude, ratings: { include: { rater: raterSelect } } } as const;

type Party = Pick<User, "id" | "firstName" | "lastName" | "phone">;

export type SaleWithParties = SaleRow & {
  seller: Party;
  winner: Party;
  auction: {
    id: string;
    title: string;
    make: string;
    model: string;
    year: number;
    mileageKm: number;
    transmission: Sale["auction"]["vehicle"]["transmission"];
    fuelType: Sale["auction"]["vehicle"]["fuelType"];
    bodyType: Sale["auction"]["vehicle"]["bodyType"];
    photos: Array<{ id: string; key: string }>;
  };
  ratings: RatingWithRater[];
};

/** Which side of the Sale `userId` is on, or null when they are not a party to it. */
export function roleOf(sale: Pick<SaleRow, "sellerId" | "winnerId">, userId: string): SalePartyRole | null {
  if (sale.sellerId === userId) return "SELLER";
  if (sale.winnerId === userId) return "WINNER";
  return null;
}

function toParty(user: Party, confirmedAt: Date | null) {
  return {
    ...publicUser(user),
    name: `${user.firstName} ${user.lastName}`.trim(),
    // Only the two parties ever get this view (ADR-0006: contact details only once the Sale exists).
    phone: user.phone,
    confirmedAt: confirmedAt?.toISOString() ?? null,
  };
}

/** The Auction as a Sale shows it, from `salePartiesInclude.auction`. */
export function toSaleAuction(auction: SaleWithParties["auction"], storage: Pick<ObjectStorage, "publicUrl">): Sale["auction"] {
  const cover = auction.photos[0];
  return {
    id: auction.id,
    title: auction.title,
    vehicle: {
      make: auction.make,
      model: auction.model,
      year: auction.year,
      mileageKm: auction.mileageKm,
      transmission: auction.transmission,
      fuelType: auction.fuelType,
      bodyType: auction.bodyType,
    },
    coverPhoto: cover ? { id: cover.id, url: storage.publicUrl(cover.key) } : null,
  };
}

/** The Sale as one of its two parties (`role`) sees it at `now`. Never build it for anyone else. */
export function toSaleView(
  row: SaleWithParties,
  role: SalePartyRole,
  storage: Pick<ObjectStorage, "publicUrl">,
  now: Date,
): Sale {
  return {
    id: row.id,
    auction: toSaleAuction(row.auction, storage),
    amount: row.amount,
    status: row.status,
    role,
    seller: toParty(row.seller, row.sellerConfirmedAt),
    winner: toParty(row.winner, row.winnerConfirmedAt),
    fellThrough:
      row.status === "FELL_THROUGH" && row.fellThroughBy && row.fellThroughReason !== null
        ? { by: row.fellThroughBy, reason: row.fellThroughReason }
        : null,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    ratings: toSaleRatingsView(row, role, now),
  };
}

/** What Sale events carry. */
export function toSaleSnapshot(row: Pick<SaleRow, "id" | "auctionId" | "sellerId" | "winnerId" | "amount" | "status">): SaleSnapshot {
  return {
    id: row.id,
    auctionId: row.auctionId,
    sellerId: row.sellerId,
    winnerId: row.winnerId,
    amount: row.amount,
    status: row.status,
  };
}
