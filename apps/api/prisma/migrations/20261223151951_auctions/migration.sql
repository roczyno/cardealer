-- CreateEnum
CREATE TYPE "Transmission" AS ENUM ('AUTOMATIC', 'MANUAL', 'CVT');

-- CreateEnum
CREATE TYPE "FuelType" AS ENUM ('PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC', 'LPG');

-- CreateEnum
CREATE TYPE "BodyType" AS ENUM ('SEDAN', 'HATCHBACK', 'SUV', 'PICKUP', 'VAN', 'MINIBUS', 'COUPE', 'CONVERTIBLE', 'WAGON', 'TRUCK');

-- CreateEnum
CREATE TYPE "ConditionIssue" AS ENUM ('ACCIDENT_DAMAGE', 'FLOOD_DAMAGE', 'ENGINE_PROBLEMS', 'TRANSMISSION_PROBLEMS', 'ELECTRICAL_PROBLEMS', 'SUSPENSION_PROBLEMS', 'BRAKE_PROBLEMS', 'AIR_CONDITIONING_FAULTY', 'WARNING_LIGHTS_ON', 'RUST', 'PAINT_DAMAGE', 'INTERIOR_DAMAGE', 'TYRES_WORN');

-- CreateEnum
CREATE TYPE "GhanaRegion" AS ENUM ('AHAFO', 'ASHANTI', 'BONO', 'BONO_EAST', 'CENTRAL', 'EASTERN', 'GREATER_ACCRA', 'NORTHERN', 'NORTH_EAST', 'OTI', 'SAVANNAH', 'UPPER_EAST', 'UPPER_WEST', 'VOLTA', 'WESTERN', 'WESTERN_NORTH');

-- CreateEnum
CREATE TYPE "AuctionStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "AuctionCloseReason" AS ENUM ('ENDED', 'BUY_NOW', 'SELLER_CLOSED');

-- CreateTable
CREATE TABLE "auctions" (
    "id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "mileage_km" INTEGER NOT NULL,
    "engine_size_cc" INTEGER,
    "colour" TEXT NOT NULL,
    "transmission" "Transmission" NOT NULL,
    "fuel_type" "FuelType" NOT NULL,
    "body_type" "BodyType" NOT NULL,
    "condition_issues" "ConditionIssue"[],
    "condition_notes" TEXT,
    "description" TEXT NOT NULL,
    "vin" TEXT,
    "region" "GhanaRegion" NOT NULL,
    "city" TEXT NOT NULL,
    "starting_bid" INTEGER NOT NULL,
    "buy_now_price" INTEGER,
    "current_bid" INTEGER,
    "bid_count" INTEGER NOT NULL DEFAULT 0,
    "high_bidder_id" UUID,
    "status" "AuctionStatus" NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "close_reason" "AuctionCloseReason",
    "winner_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auctions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auctions_seller_id_idx" ON "auctions"("seller_id");

-- CreateIndex
CREATE INDEX "auctions_status_ends_at_idx" ON "auctions"("status", "ends_at");

-- CreateIndex
CREATE INDEX "auctions_status_starts_at_idx" ON "auctions"("status", "starts_at");

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_high_bidder_id_fkey" FOREIGN KEY ("high_bidder_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Invariants the API also validates; the database refuses rows that break them.
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_starting_bid_positive" CHECK ("starting_bid" > 0);
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_buy_now_above_starting_bid" CHECK ("buy_now_price" IS NULL OR "buy_now_price" > "starting_bid");
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_ends_after_start" CHECK ("ends_at" > "starts_at");
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_bid_count_not_negative" CHECK ("bid_count" >= 0);
