-- CreateTable
CREATE TABLE "auction_views" (
    "auction_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "viewer_key" TEXT NOT NULL,

    CONSTRAINT "auction_views_pkey" PRIMARY KEY ("auction_id","day","viewer_key")
);

-- CreateTable
CREATE TABLE "auction_view_salts" (
    "day" DATE NOT NULL,
    "salt" BYTEA NOT NULL,

    CONSTRAINT "auction_view_salts_pkey" PRIMARY KEY ("day")
);

-- AddForeignKey
ALTER TABLE "auction_views" ADD CONSTRAINT "auction_views_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
