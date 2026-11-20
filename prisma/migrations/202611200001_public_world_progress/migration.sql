CREATE TABLE "PublicWorldProgress" (
    "shard" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicWorldProgress_pkey" PRIMARY KEY ("shard")
);
