ALTER TABLE "InventoryContainer" ADD COLUMN "shadow" INTEGER NOT NULL DEFAULT 0 CHECK ("shadow" >= 0);
UPDATE "InventoryContainer" SET "shadow" = 16 WHERE "scope" = 'PUBLIC';

CREATE TABLE "MarketStock" (
    "shard" INTEGER NOT NULL,
    "shopId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 0 AND 80),
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MarketStock_pkey" PRIMARY KEY ("shard", "shopId", "itemId")
);
