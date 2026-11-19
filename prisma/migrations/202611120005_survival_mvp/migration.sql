-- Phase 05: Survival MVP (Match, MatchParticipant, MatchResult, ParticipantResult)

CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "roomId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "encounter" TEXT NOT NULL,
    "zoneEnabled" BOOLEAN NOT NULL DEFAULT false,
    "capacity" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "seedCommitment" TEXT NOT NULL,
    "seedSecret" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Match_status_check" CHECK ("status" IN ('COUNTDOWN', 'ACTIVE', 'SETTLING', 'FINISHED', 'ABORTED')),
    CONSTRAINT "Match_encounter_check" CHECK ("encounter" IN ('automatic', 'accepted'))
);

CREATE TABLE "MatchParticipant" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "matchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "eliminationReason" TEXT,
    "eliminatedById" UUID,
    "eliminatedAt" TIMESTAMP(3),
    "duelWins" INTEGER NOT NULL DEFAULT 0,
    "damageDealt" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchParticipant_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MatchParticipant_role_check" CHECK ("role" IN ('ALIVE', 'ELIMINATED', 'SPECTATOR'))
);

CREATE TABLE "MatchResult" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "matchId" UUID NOT NULL,
    "roomId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "winnerId" UUID,
    "winnerUsername" TEXT,
    "reason" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "seedCommitment" TEXT NOT NULL,
    "seedReveal" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchResult_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MatchResult_status_check" CHECK ("status" IN ('winner', 'no_winner', 'aborted'))
);

CREATE TABLE "ParticipantResult" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "matchResultId" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "placement" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "duelWins" INTEGER NOT NULL DEFAULT 0,
    "damageDealt" INTEGER NOT NULL DEFAULT 0,
    "eliminationReason" TEXT,
    "sourceOutcomeIds" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParticipantResult_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ParticipantResult_role_check" CHECK ("role" IN ('WINNER', 'ELIMINATED', 'SPECTATOR'))
);

CREATE UNIQUE INDEX "MatchParticipant_matchId_userId_key" ON "MatchParticipant"("matchId", "userId");
CREATE UNIQUE INDEX "MatchResult_matchId_key" ON "MatchResult"("matchId");
CREATE UNIQUE INDEX "ParticipantResult_matchId_userId_key" ON "ParticipantResult"("matchId", "userId");

ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatchResult" ADD CONSTRAINT "MatchResult_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ParticipantResult" ADD CONSTRAINT "ParticipantResult_matchResultId_fkey" FOREIGN KEY ("matchResultId") REFERENCES "MatchResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ParticipantResult" ADD CONSTRAINT "ParticipantResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
