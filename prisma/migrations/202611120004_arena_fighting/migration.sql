CREATE TABLE "MoveDefinition" (
  "id" TEXT PRIMARY KEY,
  "contentVersion" TEXT NOT NULL,
  "startup" INTEGER NOT NULL CHECK ("startup" >= 0),
  "active" INTEGER NOT NULL CHECK ("active" >= 0),
  "recovery" INTEGER NOT NULL CHECK ("recovery" >= 0),
  "total" INTEGER NOT NULL CHECK ("total" > 0),
  "damage" INTEGER NOT NULL CHECK ("damage" >= 0),
  "reach" DOUBLE PRECISION NOT NULL CHECK ("reach" >= 0),
  "hitStun" INTEGER NOT NULL CHECK ("hitStun" >= 0),
  "staminaCost" INTEGER NOT NULL CHECK ("staminaCost" >= 0),
  "invulnStart" INTEGER NOT NULL DEFAULT 0,
  "invulnEnd" INTEGER NOT NULL DEFAULT 0,
  "cancelStart" INTEGER NOT NULL DEFAULT 0,
  "cancelEnd" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "MoveDefinition" (
  "id", "contentVersion", "startup", "active", "recovery", "total",
  "damage", "reach", "hitStun", "staminaCost", "invulnStart", "invulnEnd", "cancelStart", "cancelEnd"
) VALUES
  ('punch', 'greenvalley-2.0.0', 6, 3, 12, 21, 6, 1.65, 10, 0, 0, 0, 7, 18),
  ('punch2', 'greenvalley-2.0.0', 5, 3, 11, 19, 7, 1.70, 11, 0, 0, 0, 6, 16),
  ('kick', 'greenvalley-2.0.0', 12, 4, 18, 34, 10, 1.95, 14, 0, 0, 0, 0, 0),
  ('combo_kick', 'greenvalley-2.0.0', 9, 4, 16, 29, 12, 2.05, 16, 0, 0, 0, 0, 0),
  ('dodge', 'greenvalley-2.0.0', 4, 8, 12, 24, 0, 0.00, 0, 20, 5, 12, 0, 0)
ON CONFLICT ("id") DO UPDATE SET
  "contentVersion" = EXCLUDED."contentVersion",
  "startup" = EXCLUDED."startup",
  "active" = EXCLUDED."active",
  "recovery" = EXCLUDED."recovery",
  "total" = EXCLUDED."total",
  "damage" = EXCLUDED."damage",
  "reach" = EXCLUDED."reach",
  "hitStun" = EXCLUDED."hitStun",
  "staminaCost" = EXCLUDED."staminaCost",
  "invulnStart" = EXCLUDED."invulnStart",
  "invulnEnd" = EXCLUDED."invulnEnd",
  "cancelStart" = EXCLUDED."cancelStart",
  "cancelEnd" = EXCLUDED."cancelEnd";

CREATE TABLE "DuelTransfer" (
  "duelId" UUID PRIMARY KEY,
  "parentId" TEXT NOT NULL,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('public', 'survival')),
  "playerAId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "playerBId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "epoch" TEXT NOT NULL,
  "loadoutSnapshot" JSONB NOT NULL,
  "loadoutVersion" TEXT NOT NULL,
  "loadoutHash" TEXT NOT NULL,
  "returnPositions" JSONB NOT NULL,
  "returnVitals" JSONB NOT NULL,
  "seedCommitment" TEXT NOT NULL,
  "seedSecret" TEXT NOT NULL,
  "state" TEXT NOT NULL CHECK ("state" IN ('RESERVED', 'TRANSFERRING', 'ARENA', 'RESULT_PENDING', 'COMPLETED', 'ABORTED')),
  "deadline" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CHECK ("playerAId" <> "playerBId")
);

CREATE TABLE "DuelOutcome" (
  "outcomeId" UUID PRIMARY KEY,
  "duelId" UUID NOT NULL UNIQUE REFERENCES "DuelTransfer"("duelId") ON DELETE CASCADE,
  "parentId" TEXT NOT NULL,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('public', 'survival')),
  "playerAId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "playerBId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "winnerId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "loserId" UUID REFERENCES "User"("id") ON DELETE SET NULL,
  "reason" TEXT NOT NULL CHECK ("reason" IN ('ko', 'timeout', 'sudden_death', 'forfeit', 'tiebreak', 'no_contest')),
  "roundSeconds" INTEGER NOT NULL CHECK ("roundSeconds" >= 0),
  "seedCommitment" TEXT NOT NULL,
  "seedReveal" TEXT NOT NULL,
  "summary" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "RewardGrant" (
  "id" UUID PRIMARY KEY,
  "grantKey" TEXT NOT NULL UNIQUE,
  "outcomeId" UUID NOT NULL REFERENCES "DuelOutcome"("outcomeId") ON DELETE CASCADE,
  "recipientId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "rewardType" TEXT NOT NULL CHECK ("rewardType" IN ('xp')),
  "amount" INTEGER NOT NULL CHECK ("amount" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Progression" (
  "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "xp" INTEGER NOT NULL DEFAULT 0 CHECK ("xp" >= 0),
  "level" INTEGER NOT NULL DEFAULT 1 CHECK ("level" >= 1),
  "skillPoints" INTEGER NOT NULL DEFAULT 0 CHECK ("skillPoints" >= 0),
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "OutboxEvent" (
  "eventId" UUID PRIMARY KEY,
  "aggregateType" TEXT NOT NULL,
  "aggregateId" TEXT NOT NULL,
  "aggregateRevision" INTEGER NOT NULL DEFAULT 1,
  "destination" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'applied')),
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "AppliedEvent" (
  "id" UUID PRIMARY KEY,
  "consumerId" TEXT NOT NULL,
  "eventId" UUID NOT NULL,
  "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppliedEvent_consumerId_eventId_key" UNIQUE ("consumerId", "eventId")
);
