import type { CreateAuctionRequest } from "@cardealer/contracts";
import { uploadPhotos } from "./photos.ts";
import { signIn } from "./sessions.ts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Seller = Awaited<ReturnType<typeof signIn>>;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * A create-Auction body (an Active Auction ending in 24 hours), with any fields replaced. It has no
 * photos unless `photoIds` is given: upload the Seller's with `uploadPhotos(app, seller, n)` first, or
 * use `createAuction`, which does.
 */
export function auctionInput(app: TestApp, overrides: Partial<CreateAuctionRequest> = {}): CreateAuctionRequest {
  return {
    title: "2018 Toyota Corolla LE, one owner",
    vehicle: {
      make: "Toyota",
      model: "Corolla",
      year: 2018,
      mileageKm: 84_000,
      engineSizeCc: 1800,
      colour: "Silver",
      transmission: "AUTOMATIC",
      fuelType: "PETROL",
      bodyType: "SEDAN",
      conditionIssues: ["PAINT_DAMAGE"],
      conditionNotes: "Small scratch on the rear bumper.",
      description: "Well maintained, full service history, new tyres last year.",
      vin: "2T1BURHE5JC012345",
    },
    location: { region: "GREATER_ACCRA", city: "Accra" },
    photoIds: [],
    startingBid: 5_000_000,
    buyNowPrice: 9_000_000,
    endsAt: new Date(app.clock.now().getTime() + 24 * HOUR).toISOString(),
    ...overrides,
  };
}

export interface CreateAuctionOptions {
  /** The Seller (default: a new Verified User). */
  seller?: Seller;
  /**
   * ACTIVE (default): starts now. SCHEDULED: starts 5 minutes from now on the clock, so a test can
   * `startAuction` without the seller's 15-minute access token expiring.
   */
  status?: "ACTIVE" | "SCHEDULED";
  /** Fields of the request body to replace. Without `photoIds`, one photo is uploaded for the Seller. */
  input?: Partial<CreateAuctionRequest>;
}

/**
 * Creates an Auction through POST /auctions and returns its body plus the Seller:
 *
 *     const { auction, seller } = await createAuction(app);                        // Active, ends in 24h
 *     const { auction } = await createAuction(app, { status: "SCHEDULED" });       // starts in 5 minutes
 *     startAuction(app, auction);                                                  // clock -> its start: now Active
 */
export async function createAuction(app: TestApp, options: CreateAuctionOptions = {}) {
  const seller = options.seller ?? (await signIn(app));
  const now = app.clock.now().getTime();
  const timing =
    options.status === "SCHEDULED"
      ? { startsAt: new Date(now + 5 * MINUTE).toISOString(), endsAt: new Date(now + 5 * MINUTE + 24 * HOUR).toISOString() }
      : {};
  const photoIds = options.input?.photoIds ?? (await uploadPhotos(app, seller, 1));
  const response = await app.http
    .post("/api/v1/auctions")
    .set(seller.auth)
    .send(auctionInput(app, { ...timing, photoIds, ...options.input }));
  if (response.status !== 201) {
    throw new Error(`Creating an Auction failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { auction: response.body as { id: string; startsAt: string; endsAt: string }, seller };
}

/** Moves the clock to the Auction's start time, so a Scheduled Auction reads as Active. */
export function startAuction(app: TestApp, auction: { startsAt: string }) {
  app.clock.set(new Date(auction.startsAt));
}

/** Moves the clock to the Auction's end time: it no longer accepts Bids, even before any close job runs. */
export function reachEndTime(app: TestApp, auction: { endsAt: string }) {
  app.clock.set(new Date(auction.endsAt));
}

/**
 * Stand-in for a Bid until bidding exists (#21): records a Current Bid on the Auction row directly.
 * Replace its uses with real `POST /auctions/:id/bids` calls once that endpoint lands.
 */
export async function givenBidRecorded(app: TestApp, auction: { id: string }, bidderId: string, amount: number) {
  await app.deps.db.auction.update({
    where: { id: auction.id },
    data: { currentBid: amount, bidCount: { increment: 1 }, highBidderId: bidderId },
  });
}
