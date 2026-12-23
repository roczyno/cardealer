-- CreateEnum
CREATE TYPE "SaleStatus" AS ENUM ('PENDING', 'COMPLETED', 'FELL_THROUGH');

-- CreateEnum
CREATE TYPE "SaleParty" AS ENUM ('SELLER', 'WINNER');

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "winner_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "SaleStatus" NOT NULL DEFAULT 'PENDING',
    "seller_confirmed_at" TIMESTAMPTZ(3),
    "winner_confirmed_at" TIMESTAMPTZ(3),
    "fell_through_by" "SaleParty",
    "fell_through_reason" TEXT,
    "resolved_at" TIMESTAMPTZ(3),
    "reminders_sent" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_auction_id_key" ON "sales"("auction_id");

-- CreateIndex
CREATE INDEX "sales_seller_id_created_at_idx" ON "sales"("seller_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "sales_winner_id_created_at_idx" ON "sales"("winner_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "sales_status_created_at_idx" ON "sales"("status", "created_at");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
