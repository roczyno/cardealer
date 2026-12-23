-- CreateTable
CREATE TABLE "watchlist_entries" (
    "user_id" UUID NOT NULL,
    "auction_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "ending_notified_at" TIMESTAMPTZ(3),

    CONSTRAINT "watchlist_entries_pkey" PRIMARY KEY ("user_id","auction_id")
);

-- CreateIndex
CREATE INDEX "watchlist_entries_auction_id_idx" ON "watchlist_entries"("auction_id");

-- AddForeignKey
ALTER TABLE "watchlist_entries" ADD CONSTRAINT "watchlist_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_entries" ADD CONSTRAINT "watchlist_entries_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
