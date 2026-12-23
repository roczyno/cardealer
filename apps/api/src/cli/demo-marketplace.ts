// The demo marketplace (spec 6.4): demo accounts, Vehicles with photos, Active Auctions ending at staggered
// times, Featured Auctions (the demo Seller is on Premium), Closed Auctions with Winners (comparables for
// price guidance), Sales, Ratings, Conversations, a Watchlist and a Report for the Admin queue.
//
// Re-runnable: every run deletes the demo users' Auctions (with everything hanging off them, including
// other people's Bids on them) and lays the marketplace out again around the current time, so Active
// Auctions always end soon-ish. Users that are not demo users, and their own Auctions, are never touched.
//
// The seed writes rows directly. The API's minute sweep closes demo Auctions when they end and opens
// their Sales, as it would for Auctions whose jobs were lost.
import { R2Storage } from "../adapters/storage/r2-storage.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import type { BodyType, ConditionIssue, FuelType, GhanaRegion, SaleParty, Transmission } from "../generated/prisma/client.ts";
import { NotificationType } from "../generated/prisma/enums.ts";
import { hashPassword } from "../modules/auth/password.ts";
import { saleSummaryMessage } from "../modules/conversations/conversations.ts";
import { publicUser } from "../modules/auctions/auction-view.ts";
import { DEMO_PHOTO_KEY_PREFIX, demoPhotoFiles, demoPhotoKey, readDemoPhoto } from "../modules/demo/demo-photos.ts";
import type { CommandContext } from "./command.ts";
import { SAMPLE_PASSWORD } from "./sample-users.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Prices below are in whole cedis; the database keeps pesewas. */
const GHS = 100;

type Person = "seller" | "bidder" | "esi" | "kwabena" | "akosua" | "fiifi" | "nana" | "selorm";

export interface DemoUser {
  key: Person;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  /** Shown in the seed's summary (demo accounts only). */
  account?: string;
}

/**
 * Demo users, all Verified and signing in with SAMPLE_PASSWORD. The first two are the demo accounts
 * (the Admin demo account is the sample user admin@example.com); the others fill the marketplace.
 */
export const DEMO_USERS: readonly DemoUser[] = [
  { key: "seller", email: "seller@example.com", firstName: "Kojo", lastName: "Antwi", phone: "+233200000101", account: "Seller on Premium: Featured Auctions, Sales and Ratings" },
  { key: "bidder", email: "bidder@example.com", firstName: "Abena", lastName: "Darko", phone: "+233200000102", account: "Bidder: leading and outbid Bids, won Auctions, a Sale to confirm" },
  { key: "esi", email: "esi.quaye@example.com", firstName: "Esi", lastName: "Quaye", phone: "+233200000103" },
  { key: "kwabena", email: "kwabena.ofori@example.com", firstName: "Kwabena", lastName: "Ofori", phone: "+233200000104" },
  { key: "akosua", email: "akosua.boateng@example.com", firstName: "Akosua", lastName: "Boateng", phone: "+233200000105" },
  { key: "fiifi", email: "fiifi.arthur@example.com", firstName: "Fiifi", lastName: "Arthur", phone: "+233200000106" },
  { key: "nana", email: "nana.adjei@example.com", firstName: "Nana", lastName: "Adjei", phone: "+233200000107" },
  { key: "selorm", email: "selorm.agbeko@example.com", firstName: "Selorm", lastName: "Agbeko", phone: "+233200000108" },
];

interface Vehicle {
  /** Names the photos: `<slug>-1.jpg`, `<slug>-2.jpg` in apps/api/demo/photos. */
  slug: string;
  title: string;
  make: string;
  model: string;
  year: number;
  mileageKm: number;
  engineSizeCc: number | null;
  colour: string;
  transmission: Transmission;
  fuelType: FuelType;
  bodyType: BodyType;
  conditionIssues?: ConditionIssue[];
  conditionNotes?: string;
  description: string;
  region: GhanaRegion;
  city: string;
  seller: Person;
  startingBid: number;
  buyNowPrice?: number;
}

/** Bids on an Auction: `count` Bids from the Starting Bid up to `final`, the last one by `leader`. */
interface Bidding {
  count: number;
  final: number;
  leader: Person;
  /** Who else bid (they alternate with the leader). */
  others: Person[];
}

interface ActiveListing extends Vehicle {
  startedAgo: number;
  endsIn: number;
  bids?: Bidding;
}

interface ScheduledListing extends Vehicle {
  startsIn: number;
  endsIn: number;
}

type SaleOutcome =
  | { status: "PENDING" }
  | { status: "COMPLETED"; sellerRating: [number, string]; winnerRating: [number, string] }
  | { status: "FELL_THROUGH"; by: SaleParty; reason: string };

interface ClosedListing extends Vehicle {
  closedDaysAgo: number;
  /** Null: Unsold (no Bids). */
  bids: (Bidding & { buyNow?: boolean }) | null;
  sale?: SaleOutcome;
}

const ACTIVE: ActiveListing[] = [
  {
    slug: "corolla-2019", title: "2019 Toyota Corolla LE, one owner, full service history",
    make: "Toyota", model: "Corolla", year: 2019, mileageKm: 78_000, engineSizeCc: 1800, colour: "Silver",
    transmission: "CVT", fuelType: "PETROL", bodyType: "SEDAN",
    description: "Home used, cleared in 2021 and driven by one owner since. Serviced every 5,000 km at the Toyota dealership in Accra (receipts available). Reverse camera, Bluetooth, new battery in March. Cold AC.",
    region: "GREATER_ACCRA", city: "Accra", seller: "seller", startingBid: 120_000, buyNowPrice: 175_000,
    startedAgo: 6 * DAY, endsIn: 40 * MINUTE, bids: { count: 7, final: 141_500, leader: "bidder", others: ["nana", "selorm"] },
  },
  {
    slug: "camry-2015", title: "2015 Toyota Camry SE, sunroof, leather seats",
    make: "Toyota", model: "Camry", year: 2015, mileageKm: 121_000, engineSizeCc: 2500, colour: "Black",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SEDAN", conditionIssues: ["PAINT_DAMAGE"],
    conditionNotes: "Light scratches on the rear bumper.",
    description: "Ghana used, second owner. Smooth gearbox, new tyres and brake pads this year. Sunroof, leather seats, push start. Comes with all papers and a valid roadworthy.",
    region: "WESTERN", city: "Sekondi-Takoradi", seller: "esi", startingBid: 85_000,
    startedAgo: 5 * DAY, endsIn: 2 * HOUR + 10 * MINUTE, bids: { count: 5, final: 99_800, leader: "selorm", others: ["bidder", "nana"] },
  },
  {
    slug: "rav4-2017", title: "2017 Toyota RAV4 XLE AWD, clean title",
    make: "Toyota", model: "RAV4", year: 2017, mileageKm: 96_000, engineSizeCc: 2500, colour: "White",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SUV",
    description: "Home used with a clean title. All-wheel drive, keyless entry, power tailgate, lane departure warning. Interior like new; never smoked in.",
    region: "GREATER_ACCRA", city: "Tema", seller: "seller", startingBid: 180_000, buyNowPrice: 235_000,
    startedAgo: 3 * DAY, endsIn: 5 * HOUR, bids: { count: 4, final: 196_000, leader: "nana", others: ["bidder"] },
  },
  {
    slug: "c300-2014", title: "2014 Mercedes-Benz C300 4MATIC",
    make: "Mercedes-Benz", model: "C300", year: 2014, mileageKm: 110_000, engineSizeCc: 3500, colour: "Dark blue",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SEDAN", conditionIssues: ["WARNING_LIGHTS_ON"],
    conditionNotes: "Tyre pressure light comes on now and then; the sensor needs replacing.",
    description: "Executive comfort: panoramic roof, heated seats, Harman Kardon sound. Engine and gearbox in very good shape. Always parked in a garage.",
    region: "GREATER_ACCRA", city: "Madina", seller: "kwabena", startingBid: 140_000,
    startedAgo: 4 * DAY, endsIn: 9 * HOUR, bids: { count: 3, final: 152_000, leader: "fiifi", others: ["nana"] },
  },
  {
    slug: "civic-2020", title: "2020 Honda Civic EX, low mileage",
    make: "Honda", model: "Civic", year: 2020, mileageKm: 41_000, engineSizeCc: 1500, colour: "Blue",
    transmission: "CVT", fuelType: "PETROL", bodyType: "SEDAN",
    description: "Turbocharged and very economical. Apple CarPlay, Honda Sensing safety pack, LED headlights. Low mileage, first owner in Ghana.",
    region: "GREATER_ACCRA", city: "Accra", seller: "seller", startingBid: 160_000, buyNowPrice: 205_000,
    startedAgo: 2 * DAY, endsIn: 1 * DAY, bids: { count: 2, final: 164_000, leader: "selorm", others: ["fiifi"] },
  },
  {
    slug: "ranger-2018", title: "2018 Ford Ranger XLT double cab 4x4",
    make: "Ford", model: "Ranger", year: 2018, mileageKm: 102_000, engineSizeCc: 3200, colour: "Grey",
    transmission: "MANUAL", fuelType: "DIESEL", bodyType: "PICKUP", conditionIssues: ["TYRES_WORN"],
    description: "Strong 3.2 diesel, 4x4 with diff lock. Tow bar, bed liner and canopy rails. Used for site visits, serviced on time.",
    region: "ASHANTI", city: "Kumasi", seller: "akosua", startingBid: 210_000,
    startedAgo: 1 * DAY, endsIn: 1 * DAY + 8 * HOUR, bids: { count: 1, final: 212_000, leader: "bidder", others: [] },
  },
  {
    slug: "hilux-2016", title: "2016 Toyota Hilux 2.8 GD-6 double cab",
    make: "Toyota", model: "Hilux", year: 2016, mileageKm: 138_000, engineSizeCc: 2800, colour: "White",
    transmission: "MANUAL", fuelType: "DIESEL", bodyType: "PICKUP",
    description: "The workhorse. New clutch at 130,000 km, serviced every 10,000 km. Bull bar, snorkel and side steps. No accidents.",
    region: "ASHANTI", city: "Kumasi", seller: "seller", startingBid: 230_000,
    startedAgo: 2 * DAY, endsIn: 2 * DAY, bids: { count: 3, final: 247_000, leader: "bidder", others: ["fiifi"] },
  },
  {
    slug: "golf-2016", title: "2016 Volkswagen Golf 1.4 TSI hatchback",
    make: "Volkswagen", model: "Golf", year: 2016, mileageKm: 88_000, engineSizeCc: 1400, colour: "Red",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "HATCHBACK",
    description: "Fun and frugal city car. DSG gearbox recently serviced, touchscreen with reverse camera, cruise control.",
    region: "CENTRAL", city: "Cape Coast", seller: "fiifi", startingBid: 70_000, buyNowPrice: 92_000,
    startedAgo: 1 * DAY, endsIn: 3 * DAY,
  },
  {
    slug: "elantra-2018", title: "2018 Hyundai Elantra GLS, fuel saver",
    make: "Hyundai", model: "Elantra", year: 2018, mileageKm: 63_000, engineSizeCc: 2000, colour: "Red",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SEDAN",
    description: "Reliable and cheap to run, ideal for Uber or a first car. Alloy wheels, Bluetooth, reverse sensors. Buy Now to take it home today.",
    region: "GREATER_ACCRA", city: "Adenta", seller: "seller", startingBid: 95_000, buyNowPrice: 130_000,
    startedAgo: 12 * HOUR, endsIn: 4 * DAY,
  },
  {
    slug: "sportage-2021", title: "2021 Kia Sportage LX, like new",
    make: "Kia", model: "Sportage", year: 2021, mileageKm: 29_000, engineSizeCc: 2400, colour: "Grey",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SUV",
    description: "Nearly new and still under the manufacturer's warranty. Smart key, 8-inch screen, roof rails, rear camera.",
    region: "GREATER_ACCRA", city: "Accra", seller: "seller", startingBid: 260_000, buyNowPrice: 320_000,
    startedAgo: 6 * HOUR, endsIn: 6 * DAY, bids: { count: 1, final: 260_000, leader: "nana", others: [] },
  },
];

const SCHEDULED: ScheduledListing[] = [
  {
    slug: "prado-2022", title: "2022 Toyota Land Cruiser Prado TX-L",
    make: "Toyota", model: "Land Cruiser Prado", year: 2022, mileageKm: 24_000, engineSizeCc: 2800, colour: "Black",
    transmission: "AUTOMATIC", fuelType: "DIESEL", bodyType: "SUV",
    description: "Seven seats, full-time 4WD, leather, sunroof, 360 camera. Opens for bidding later today.",
    region: "GREATER_ACCRA", city: "Accra", seller: "seller", startingBid: 520_000, buyNowPrice: 640_000,
    startsIn: 6 * HOUR, endsIn: 7 * DAY,
  },
];

const COROLLA = { make: "Toyota", model: "Corolla", engineSizeCc: 1800, transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SEDAN" } as const;

const CLOSED: ClosedListing[] = [
  {
    ...COROLLA, slug: "corolla-2018-a", title: "2018 Toyota Corolla LE, reverse camera", year: 2018, mileageKm: 82_000, colour: "White",
    description: "Home used, one owner in Ghana. Reverse camera, Bluetooth, new tyres.", region: "GREATER_ACCRA", city: "Accra",
    seller: "seller", startingBid: 120_000, closedDaysAgo: 12,
    bids: { count: 9, final: 152_000, leader: "bidder", others: ["nana", "selorm"] }, sale: { status: "PENDING" },
  },
  {
    ...COROLLA, slug: "corolla-2017", title: "2017 Toyota Corolla S", year: 2017, mileageKm: 95_000, colour: "Champagne",
    description: "Sport trim, alloy wheels, push start. Ghana used.", region: "ASHANTI", city: "Kumasi",
    seller: "akosua", startingBid: 110_000, closedDaysAgo: 34,
    bids: { count: 5, final: 138_000, leader: "nana", others: ["bidder"] },
    sale: { status: "COMPLETED", sellerRating: [5, "Paid promptly and picked the car up as agreed."], winnerRating: [4, "Car as described; the handover took a few days to arrange."] },
  },
  {
    ...COROLLA, slug: "corolla-2019-b", title: "2019 Toyota Corolla XLE, leather", year: 2019, mileageKm: 70_000, colour: "Grey", transmission: "CVT",
    description: "Top trim with leather and a sunroof. Bought it with Buy Now.", region: "GREATER_ACCRA", city: "Accra",
    seller: "seller", startingBid: 140_000, buyNowPrice: 171_000, closedDaysAgo: 60,
    bids: { count: 3, final: 171_000, leader: "selorm", others: ["bidder"], buyNow: true },
    sale: { status: "COMPLETED", sellerRating: [5, "Smooth buyer, great communication."], winnerRating: [5, "Exactly as described, and Kojo had every service receipt."] },
  },
  {
    ...COROLLA, slug: "corolla-2018-b", title: "2018 Toyota Corolla LE", year: 2018, mileageKm: 90_000, colour: "Silver",
    description: "Reliable daily driver, no accidents.", region: "WESTERN", city: "Sekondi-Takoradi",
    seller: "esi", startingBid: 115_000, closedDaysAgo: 95,
    bids: { count: 6, final: 148_500, leader: "bidder", others: ["fiifi"] },
    sale: { status: "COMPLETED", sellerRating: [5, "Lovely buyer, paid on the day."], winnerRating: [5, "Honest seller, the car drives perfectly."] },
  },
  {
    ...COROLLA, slug: "corolla-2016", title: "2016 Toyota Corolla, manual", year: 2016, mileageKm: 99_000, colour: "Maroon", transmission: "MANUAL",
    description: "Manual gearbox, very economical.", region: "EASTERN", city: "Koforidua",
    seller: "kwabena", startingBid: 100_000, closedDaysAgo: 150,
    bids: { count: 4, final: 126_000, leader: "fiifi", others: ["nana"] },
    sale: { status: "COMPLETED", sellerRating: [4, "Good buyer."], winnerRating: [4, "Fair price, small dent not mentioned but no big deal."] },
  },
  {
    ...COROLLA, slug: "corolla-2020", title: "2020 Toyota Corolla SE", year: 2020, mileageKm: 66_000, colour: "Blue", transmission: "CVT",
    description: "Newer shape, adaptive cruise control.", region: "GREATER_ACCRA", city: "Tema",
    seller: "seller", startingBid: 150_000, closedDaysAgo: 210,
    bids: { count: 6, final: 185_000, leader: "nana", others: ["selorm"] },
    sale: { status: "COMPLETED", sellerRating: [5, "Pleasure to deal with."], winnerRating: [5, "Best car buying experience I have had in Accra."] },
  },
  {
    ...COROLLA, slug: "corolla-2018-c", title: "2018 Toyota Corolla LE, needs gearbox check", year: 2018, mileageKm: 87_000, colour: "Black",
    description: "Runs and drives; selling as seen.", region: "CENTRAL", city: "Cape Coast",
    seller: "fiifi", startingBid: 110_000, closedDaysAgo: 300,
    bids: { count: 5, final: 150_000, leader: "bidder", others: ["selorm"] },
    sale: { status: "FELL_THROUGH", by: "WINNER", reason: "The inspection found the gearbox slipping, so we agreed to walk away." },
  },
  {
    slug: "crv-2017", title: "2017 Honda CR-V EX AWD", make: "Honda", model: "CR-V", year: 2017, mileageKm: 101_000, engineSizeCc: 2400, colour: "Green",
    transmission: "CVT", fuelType: "PETROL", bodyType: "SUV", description: "Family SUV with plenty of space, AWD.", region: "GREATER_ACCRA", city: "Accra",
    seller: "seller", startingBid: 140_000, closedDaysAgo: 20,
    bids: { count: 5, final: 165_000, leader: "selorm", others: ["bidder"] },
    sale: { status: "COMPLETED", sellerRating: [5, "Quick and easy."], winnerRating: [4, "Good car, slightly more wear inside than the photos showed."] },
  },
  {
    slug: "hilux-2015", title: "2015 Toyota Hilux 2.5 D-4D double cab", make: "Toyota", model: "Hilux", year: 2015, mileageKm: 160_000, engineSizeCc: 2500, colour: "Silver",
    transmission: "MANUAL", fuelType: "DIESEL", bodyType: "PICKUP", description: "Farm truck in good working order.", region: "BONO", city: "Sunyani",
    seller: "seller", startingBid: 180_000, closedDaysAgo: 45,
    bids: { count: 4, final: 210_000, leader: "fiifi", others: ["nana"] },
    sale: { status: "COMPLETED", sellerRating: [5, "Came all the way from Cape Coast, paid in full."], winnerRating: [5, "Truck is a beast. Thank you Kojo."] },
  },
  {
    slug: "tucson-2014", title: "2014 Hyundai Tucson GLS", make: "Hyundai", model: "Tucson", year: 2014, mileageKm: 134_000, engineSizeCc: 2000, colour: "Red",
    transmission: "AUTOMATIC", fuelType: "PETROL", bodyType: "SUV", conditionIssues: ["AIR_CONDITIONING_FAULTY"],
    conditionNotes: "AC needs regassing.", description: "Solid SUV, AC needs attention.", region: "ASHANTI", city: "Obuasi",
    seller: "akosua", startingBid: 120_000, closedDaysAgo: 15, bids: null,
  },
];

/** Auctions the demo Bidder watches without having bid on them. */
const WATCHED_BY_BIDDER = ["elantra-2018", "sportage-2021", "golf-2016"];

const REPORT = {
  slug: "c300-2014",
  reporter: "nana" as Person,
  category: "MISLEADING_DESCRIPTION" as const,
  details: "The listing says no accidents, but the front wing in the photos looks resprayed. Please check.",
};

/** Every photo file the demo marketplace uses (the seed's tests check they exist). */
export function demoMarketplacePhotoFiles(): string[] {
  return [...ACTIVE, ...SCHEDULED, ...CLOSED].flatMap(({ slug }) => [`${slug}-1.jpg`, `${slug}-2.jpg`]);
}

export async function seedDemoMarketplace(context: CommandContext): Promise<void> {
  const { db, clock, config, print } = context;
  const now = clock.now();
  const at = (offset: number) => new Date(now.getTime() + offset);
  const passwordHash = await hashPassword(SAMPLE_PASSWORD, config.PASSWORD_HASH_ROUNDS);

  await uploadPhotosToR2(context);

  // Demo users, restored to their demo state.
  const users = new Map<Person, { id: string; firstName: string; lastName: string }>();
  for (const demo of DEMO_USERS) {
    const state = {
      firstName: demo.firstName,
      lastName: demo.lastName,
      phone: demo.phone,
      passwordHash,
      role: "USER" as const,
      emailVerifiedAt: at(-400 * DAY),
      suspendedAt: null,
      suspensionReason: null,
      deletedAt: null,
      updatedAt: now,
    };
    const user = await db.user.upsert({
      where: { email: demo.email },
      create: { email: demo.email, ...state, createdAt: at(-400 * DAY) },
      update: state,
      select: { id: true, firstName: true, lastName: true },
    });
    users.set(demo.key, user);
  }
  const id = (person: Person) => {
    const user = users.get(person);
    if (!user) throw new Error(`No demo user ${person}`);
    return user.id;
  };
  const demoUserIds = [...users.values()].map((user) => user.id);

  await db.$transaction(
    async (tx) => {
      await removeDemoAuctions(tx, demoUserIds);
      await tx.notification.deleteMany({ where: { userId: { in: demoUserIds } } });
      // Demo addresses are placeholders: keep notifications in the app, never email them.
      await tx.notificationPreference.deleteMany({ where: { userId: { in: demoUserIds } } });
      await tx.notificationPreference.createMany({
        data: demoUserIds.flatMap((userId) => Object.values(NotificationType).map((type) => ({ userId, type, email: false }))),
      });
      await tx.subscription.deleteMany({ where: { userId: { in: demoUserIds } } });
      await tx.subscription.create({
        data: { userId: id("seller"), plan: "PREMIUM", startsAt: at(-10 * DAY), endsAt: at(20 * DAY), createdAt: now, updatedAt: now },
      });

      const auctionIds = new Map<string, string>();
      const create = async (vehicle: Vehicle, lifecycle: Omit<Prisma.AuctionUncheckedCreateInput, keyof VehicleColumns | "sellerId">) => {
        const auction = await tx.auction.create({
          data: { ...vehicleColumns(vehicle), sellerId: id(vehicle.seller), ...lifecycle, updatedAt: now },
          select: { id: true, createdAt: true },
        });
        auctionIds.set(vehicle.slug, auction.id);
        await tx.photo.createMany({
          data: [1, 2].map((n, position) => {
            const key = demoPhotoKey(`${vehicle.slug}-${n}.jpg`);
            const photo = readDemoPhoto(key);
            if (!photo) throw new Error(`Missing demo photo ${key}: run pnpm --filter @cardealer/web media:photos`);
            return {
              key,
              uploaderId: id(vehicle.seller),
              contentType: photo.contentType,
              sizeBytes: photo.bytes.length,
              auctionId: auction.id,
              position,
              createdAt: auction.createdAt,
            };
          }),
        });
        return auction.id;
      };

      const placeBids = async (auctionId: string, vehicle: Vehicle, bidding: Bidding & { buyNow?: boolean }, from: Date, to: Date) => {
        const ladder = bidLadder(vehicle, bidding);
        const span = to.getTime() - from.getTime();
        await tx.bid.createMany({
          data: ladder.map((bid, index) => ({
            auctionId,
            bidderId: id(bid.bidder),
            amount: bid.amount * GHS,
            buyNow: bidding.buyNow === true && index === ladder.length - 1,
            placedAt: new Date(from.getTime() + Math.round((span * (index + 1)) / (ladder.length + 1))),
          })),
        });
        return ladder;
      };

      for (const listing of ACTIVE) {
        const startsAt = at(-listing.startedAgo);
        const auctionId = await create(listing, {
          status: "ACTIVE",
          startsAt,
          endsAt: at(listing.endsIn),
          createdAt: startsAt,
          ...(listing.bids
            ? { currentBid: listing.bids.final * GHS, bidCount: listing.bids.count, highBidderId: id(listing.bids.leader) }
            : {}),
        });
        if (!listing.bids) continue;
        const ladder = await placeBids(auctionId, listing, listing.bids, startsAt, at(-5 * MINUTE));
        // Bidding puts an Auction on the Bidder's Watchlist.
        await tx.watchlistEntry.createMany({
          data: [...new Set(ladder.map((bid) => bid.bidder))].map((bidder) => ({ userId: id(bidder), auctionId, createdAt: startsAt })),
          skipDuplicates: true,
        });
      }

      for (const listing of SCHEDULED) {
        await create(listing, { status: "SCHEDULED", startsAt: at(listing.startsIn), endsAt: at(listing.endsIn), createdAt: at(-HOUR) });
      }

      const conversations = conversationWriter(tx, now);
      for (const listing of CLOSED) {
        const closedAt = at(-listing.closedDaysAgo * DAY);
        const startsAt = new Date(closedAt.getTime() - 7 * DAY);
        const bids = listing.bids;
        const buyNow = bids?.buyNow === true;
        const auctionId = await create(listing, {
          status: "CLOSED",
          startsAt,
          // Buy Now closes an Auction before its end time.
          endsAt: buyNow ? new Date(closedAt.getTime() + 3 * DAY) : closedAt,
          closedAt,
          closeReason: buyNow ? "BUY_NOW" : "END_TIME_PASSED",
          createdAt: startsAt,
          ...(bids
            ? { currentBid: bids.final * GHS, bidCount: bids.count, highBidderId: id(bids.leader), winnerId: id(bids.leader) }
            : {}),
        });
        if (!bids || !listing.sale) continue;
        await placeBids(auctionId, listing, bids, startsAt, new Date(closedAt.getTime() - MINUTE));
        const sale = await createSale(tx, {
          auctionId,
          sellerId: id(listing.seller),
          winnerId: id(bids.leader),
          amount: bids.final * GHS,
          openedAt: new Date(closedAt.getTime() + MINUTE),
          outcome: listing.sale,
          now,
        });
        const winner = users.get(bids.leader);
        if (!winner) throw new Error(`No demo user ${bids.leader}`);
        await conversations.forSale({
          auctionId,
          sellerId: id(listing.seller),
          winnerId: id(bids.leader),
          sale,
          summary: saleSummaryMessage({ winner: publicUser(winner).displayName, auctionTitle: listing.title, amount: bids.final * GHS }),
          city: listing.city,
        });
      }

      // A question before bidding, answered by the Seller.
      const corolla = auctionIds.get("corolla-2019");
      if (corolla) {
        await conversations.write({ auctionId: corolla, sellerId: id("seller"), enquirerId: id("bidder") }, [
          { from: "enquirer", body: "Hello, has the timing chain or water pump ever been changed?", ago: 2 * DAY },
          { from: "seller", body: "Water pump was replaced at 70,000 km; the chain has never needed it. Happy to show you the receipts.", ago: 2 * DAY - 3 * HOUR },
        ], { readByBoth: true });
      }

      for (const slug of WATCHED_BY_BIDDER) {
        const auctionId = auctionIds.get(slug);
        if (auctionId) await tx.watchlistEntry.create({ data: { userId: id("bidder"), auctionId, createdAt: at(-HOUR) } });
      }

      const reported = auctionIds.get(REPORT.slug);
      if (reported) {
        await tx.report.create({
          data: { auctionId: reported, reporterId: id(REPORT.reporter), category: REPORT.category, details: REPORT.details, createdAt: at(-3 * HOUR) },
        });
      }
    },
    { timeout: 60_000 },
  );

  const featured = ACTIVE.filter((listing) => listing.seller === "seller").length;
  const endsIn = ACTIVE.map((listing) => listing.endsIn);
  print();
  print(
    `Demo marketplace: ${ACTIVE.length} Active Auctions (${featured} Featured), ending between ${Math.round(Math.min(...endsIn) / MINUTE)} minutes ` +
      `and ${Math.round(Math.max(...endsIn) / DAY)} days from now; ${SCHEDULED.length} Scheduled; ${CLOSED.length} Closed.`,
  );
  print("Demo accounts (password above):");
  for (const demo of DEMO_USERS.filter((user) => user.account)) print(`  ${demo.email}  ${demo.account}`);
  print("  admin@example.com  Admin: Reports queue (one open Report), user search, audit log");
}

type VehicleColumns = ReturnType<typeof vehicleColumns>;

function vehicleColumns(vehicle: Vehicle) {
  return {
    title: vehicle.title,
    make: vehicle.make,
    model: vehicle.model,
    year: vehicle.year,
    mileageKm: vehicle.mileageKm,
    engineSizeCc: vehicle.engineSizeCc,
    colour: vehicle.colour,
    transmission: vehicle.transmission,
    fuelType: vehicle.fuelType,
    bodyType: vehicle.bodyType,
    conditionIssues: vehicle.conditionIssues ?? [],
    conditionNotes: vehicle.conditionNotes ?? null,
    description: vehicle.description,
    region: vehicle.region,
    city: vehicle.city,
    startingBid: vehicle.startingBid * GHS,
    buyNowPrice: vehicle.buyNowPrice ? vehicle.buyNowPrice * GHS : null,
  };
}

/**
 * The Bids of an Auction, oldest first, in whole cedis: from the Starting Bid up to `final` in steps of at
 * least GHS 100, the leader and the others taking turns (nobody outbids themselves), the leader last.
 */
function bidLadder(vehicle: Vehicle, bidding: Bidding): Array<{ bidder: Person; amount: number }> {
  const { count, final, leader, others } = bidding;
  if (count > 1 && others.length === 0) throw new Error(`${vehicle.slug}: more than one Bid needs other Bidders`);
  if ([leader, ...others].includes(vehicle.seller)) throw new Error(`${vehicle.slug}: the Seller cannot bid`);
  const step = count > 1 ? (final - vehicle.startingBid) / (count - 1) : 0;
  if (count > 1 && step < 100) throw new Error(`${vehicle.slug}: Bids must rise by at least GHS 100`);
  const ladder = Array.from({ length: count }, (_, index) => {
    const fromLast = count - 1 - index;
    const bidder = fromLast % 2 === 0 ? leader : (others[Math.floor(fromLast / 2) % others.length] as Person);
    const amount = index === count - 1 ? final : Math.round((vehicle.startingBid + step * index) / 100) * 100;
    return { bidder, amount };
  });
  ladder.forEach((bid, index) => {
    const previous = ladder[index - 1];
    if (previous && bid.amount < previous.amount + 100) throw new Error(`${vehicle.slug}: Bids must rise by at least GHS 100`);
  });
  return ladder;
}

async function createSale(
  tx: Prisma.TransactionClient,
  input: { auctionId: string; sellerId: string; winnerId: string; amount: number; openedAt: Date; outcome: SaleOutcome; now: Date },
) {
  const { outcome, openedAt } = input;
  const resolvedAt = new Date(openedAt.getTime() + 4 * DAY);
  const base = {
    auctionId: input.auctionId,
    sellerId: input.sellerId,
    winnerId: input.winnerId,
    amount: input.amount,
    createdAt: openedAt,
    updatedAt: input.now,
  };
  if (outcome.status === "PENDING") {
    // The Seller has confirmed; the Winner (the demo Bidder) still has to. The 7-day reminder went out.
    return tx.sale.create({ data: { ...base, status: "PENDING", sellerConfirmedAt: new Date(openedAt.getTime() + DAY), remindersSent: 1 } });
  }
  if (outcome.status === "FELL_THROUGH") {
    return tx.sale.create({
      data: { ...base, status: "FELL_THROUGH", fellThroughBy: outcome.by, fellThroughReason: outcome.reason, resolvedAt, remindersSent: 0 },
    });
  }
  const sale = await tx.sale.create({
    data: {
      ...base,
      status: "COMPLETED",
      sellerConfirmedAt: new Date(openedAt.getTime() + 3 * DAY),
      winnerConfirmedAt: resolvedAt,
      resolvedAt,
    },
  });
  const ratedAt = new Date(resolvedAt.getTime() + DAY);
  await tx.rating.createMany({
    data: [
      { saleId: sale.id, raterId: input.sellerId, rateeId: input.winnerId, raterRole: "SELLER", score: outcome.sellerRating[0], comment: outcome.sellerRating[1], createdAt: ratedAt, updatedAt: ratedAt },
      { saleId: sale.id, raterId: input.winnerId, rateeId: input.sellerId, raterRole: "WINNER", score: outcome.winnerRating[0], comment: outcome.winnerRating[1], createdAt: ratedAt, updatedAt: ratedAt },
    ],
  });
  return sale;
}

interface Line {
  from: "enquirer" | "seller";
  body: string;
  /** How long before now it was sent. */
  ago: number;
}

function conversationWriter(tx: Prisma.TransactionClient, now: Date) {
  async function write(
    parties: { auctionId: string; sellerId: string; enquirerId: string },
    lines: Line[],
    options: { system?: { saleId: string; body: string; at: Date }; readByBoth?: boolean },
  ) {
    const conversation = await tx.conversation.create({ data: { ...parties, createdAt: options.system?.at ?? new Date(now.getTime() - (lines[0]?.ago ?? 0)) } });
    const messages = [
      ...(options.system ? [{ conversationId: conversation.id, kind: "SYSTEM" as const, saleId: options.system.saleId, body: options.system.body, createdAt: options.system.at }] : []),
      ...lines.map((line) => ({
        conversationId: conversation.id,
        kind: "USER" as const,
        senderId: line.from === "enquirer" ? parties.enquirerId : parties.sellerId,
        body: line.body,
        createdAt: new Date(now.getTime() - line.ago),
      })),
    ];
    const created = [];
    // One at a time, so `seq` follows the conversation's order.
    for (const message of messages) created.push(await tx.message.create({ data: message, select: { seq: true, createdAt: true } }));
    const last = created.at(-1);
    if (!last) return;
    const read = options.readByBoth ? { sellerLastReadAt: last.createdAt, sellerLastReadSeq: last.seq, enquirerLastReadAt: last.createdAt, enquirerLastReadSeq: last.seq } : {};
    await tx.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: last.createdAt, ...read } });
  }

  return {
    write,
    /** The Winner's Conversation, opened with the Sale summary as the Sale page links it. */
    async forSale(input: {
      auctionId: string;
      sellerId: string;
      winnerId: string;
      sale: { id: string; createdAt: Date; status: string };
      summary: string;
      city: string;
    }) {
      const opened = input.sale.createdAt.getTime();
      const ago = (after: number) => now.getTime() - (opened + after);
      const lines: Line[] = [
        { from: "enquirer", body: "Thank you! When can I come and see the car?", ago: ago(2 * HOUR) },
        { from: "seller", body: `Any day this week after 4pm, in ${input.city}. I will send you the exact location.`, ago: ago(3 * HOUR) },
      ];
      await write(
        { auctionId: input.auctionId, sellerId: input.sellerId, enquirerId: input.winnerId },
        lines,
        { system: { saleId: input.sale.id, body: input.summary, at: input.sale.createdAt }, readByBoth: input.sale.status !== "PENDING" },
      );
    },
  };
}

/** Deletes the demo users' Auctions and everything that points at them. */
async function removeDemoAuctions(tx: Prisma.TransactionClient, sellerIds: string[]) {
  const auctions = await tx.auction.findMany({ where: { sellerId: { in: sellerIds } }, select: { id: true } });
  const ids = auctions.map((auction) => auction.id);
  const auctionId = { in: ids };
  await tx.rating.deleteMany({ where: { sale: { auctionId } } });
  // Messages go with their Conversation.
  await tx.conversation.deleteMany({ where: { auctionId } });
  await tx.sale.deleteMany({ where: { auctionId } });
  await tx.bid.deleteMany({ where: { auctionId } });
  await tx.photo.deleteMany({ where: { OR: [{ auctionId }, { key: { startsWith: DEMO_PHOTO_KEY_PREFIX } }] } });
  // Reports, Watchlist entries and view counts go with their Auction.
  await tx.auction.deleteMany({ where: { id: auctionId } });
}

/** With R2 configured, uploads the demo photos that aren't there yet (in-memory storage serves the files). */
async function uploadPhotosToR2({ config, clock, print }: CommandContext) {
  if (!config.r2) {
    print("Photo storage: in memory (the API serves the demo photos from apps/api/demo/photos).");
    return;
  }
  const storage = new R2Storage(config.r2);
  let uploaded = 0;
  for (const file of demoPhotoFiles()) {
    const key = demoPhotoKey(file);
    if (await storage.head(key)) continue;
    const photo = readDemoPhoto(key);
    if (!photo) continue;
    const now = clock.now();
    const upload = await storage.presignUpload({
      key,
      contentType: photo.contentType,
      size: photo.bytes.length,
      now,
      expiresAt: new Date(now.getTime() + 15 * MINUTE),
    });
    const response = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: photo.bytes });
    if (!response.ok) throw new Error(`Uploading ${key} to R2 failed: ${response.status} ${await response.text()}`);
    uploaded++;
  }
  print(`Photo storage: R2 (${uploaded} demo photos uploaded, the rest were already there).`);
}
