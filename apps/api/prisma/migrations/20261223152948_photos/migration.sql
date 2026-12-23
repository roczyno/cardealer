-- CreateTable
CREATE TABLE "photos" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "uploader_id" UUID NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "auction_id" UUID,
    "position" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "photos_key_key" ON "photos"("key");

-- CreateIndex
CREATE INDEX "photos_auction_id_created_at_idx" ON "photos"("auction_id", "created_at");

-- CreateIndex
CREATE INDEX "photos_uploader_id_idx" ON "photos"("uploader_id");

-- CreateIndex
CREATE UNIQUE INDEX "photos_auction_id_position_key" ON "photos"("auction_id", "position");

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_auction_id_fkey" FOREIGN KEY ("auction_id") REFERENCES "auctions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks
ALTER TABLE "photos" ADD CONSTRAINT "photos_size_positive" CHECK ("size_bytes" > 0);
ALTER TABLE "photos" ADD CONSTRAINT "photos_position_in_range" CHECK ("position" IS NULL OR "position" BETWEEN 0 AND 19);
