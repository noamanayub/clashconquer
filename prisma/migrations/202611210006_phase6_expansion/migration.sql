-- Phase 06: Expansion schema additions
ALTER TABLE "Progression" ADD COLUMN IF NOT EXISTS "slotQ" TEXT;
ALTER TABLE "Progression" ADD COLUMN IF NOT EXISTS "slotR" TEXT;

CREATE TABLE IF NOT EXISTS "RecipeDefinition" (
  "id" TEXT NOT NULL,
  "contentVersion" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "outputItemId" TEXT NOT NULL,
  "outputQuantity" INTEGER NOT NULL,
  "ingredients" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecipeDefinition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AbilityDefinition" (
  "id" TEXT NOT NULL,
  "contentVersion" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "element" TEXT NOT NULL,
  "energyCost" INTEGER NOT NULL,
  "cooldownFrames" INTEGER NOT NULL,
  "damage" INTEGER NOT NULL,
  "reach" DOUBLE PRECISION NOT NULL,
  "statusEffect" TEXT NOT NULL,
  "statusDurationFrames" INTEGER NOT NULL,
  "statusMaxStacks" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AbilityDefinition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SkillUnlock" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "skillId" TEXT NOT NULL,
  "contentVersion" TEXT NOT NULL,
  "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SkillUnlock_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SkillUnlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "SkillUnlock_userId_skillId_key" ON "SkillUnlock"("userId", "skillId");

CREATE TABLE IF NOT EXISTS "AchievementGrant" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "achievementId" TEXT NOT NULL,
  "sourceEventId" TEXT NOT NULL,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AchievementGrant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AchievementGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "AchievementGrant_userId_achievementId_key" ON "AchievementGrant"("userId", "achievementId");

CREATE TABLE IF NOT EXISTS "ChallengeDefinition" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "targetCount" INTEGER NOT NULL,
  "xpReward" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChallengeDefinition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChallengeDefinition_id_version_key" ON "ChallengeDefinition"("id", "version");

CREATE TABLE IF NOT EXISTS "PlayerChallenge" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "challengeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "sourceEvents" JSONB NOT NULL DEFAULT '[]',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlayerChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlayerChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlayerChallenge_userId_challengeId_version_key" ON "PlayerChallenge"("userId", "challengeId", "version");

CREATE TABLE IF NOT EXISTS "ChallengeCompletion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "challengeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "grantKey" TEXT NOT NULL,
  "xpGranted" INTEGER NOT NULL,
  "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChallengeCompletion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ChallengeCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChallengeCompletion_grantKey_key" ON "ChallengeCompletion"("grantKey");
CREATE UNIQUE INDEX IF NOT EXISTS "ChallengeCompletion_userId_challengeId_version_key" ON "ChallengeCompletion"("userId", "challengeId", "version");

CREATE TABLE IF NOT EXISTS "PublicWorldDelta" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "worldId" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "contentVersion" TEXT NOT NULL,
  "state" JSONB NOT NULL,
  "respawnAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublicWorldDelta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PublicWorldDelta_worldId_entityId_key" ON "PublicWorldDelta"("worldId", "entityId");

CREATE TABLE IF NOT EXISTS "Season" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Rating" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "seasonId" TEXT NOT NULL,
  "mode" TEXT NOT NULL,
  "rating" INTEGER NOT NULL DEFAULT 1000,
  "wins" INTEGER NOT NULL DEFAULT 0,
  "losses" INTEGER NOT NULL DEFAULT 0,
  "draws" INTEGER NOT NULL DEFAULT 0,
  "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
  "lastOutcomeId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Rating_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Rating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Rating_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Rating_userId_seasonId_mode_key" ON "Rating"("userId", "seasonId", "mode");

CREATE TABLE IF NOT EXISTS "ModerationReport" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reporterId" UUID NOT NULL,
  "targetUserId" UUID NOT NULL,
  "roomId" TEXT NOT NULL,
  "requestId" UUID NOT NULL,
  "messageId" TEXT,
  "reason" TEXT NOT NULL,
  "evidence" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ModerationReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ModerationReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ModerationReport_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ModerationReport_reporterId_requestId_key" ON "ModerationReport"("reporterId", "requestId");

CREATE TABLE IF NOT EXISTS "Block" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "blockerId" UUID NOT NULL,
  "blockedId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Block_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Block_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Block_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Block_blockerId_blockedId_key" ON "Block"("blockerId", "blockedId");
