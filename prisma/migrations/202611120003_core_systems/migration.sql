ALTER TABLE "WorldSave"
  ADD COLUMN "vitals" JSONB NOT NULL DEFAULT '{"hp":100,"stamina":100,"energy":100}',
  ADD COLUMN "inventoryRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ItemDefinition" (
  "id" TEXT PRIMARY KEY,
  "contentVersion" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL CHECK ("category" IN ('resource', 'weapon', 'armor', 'consumable')),
  "rarity" TEXT NOT NULL CHECK ("rarity" IN ('common', 'rare', 'epic', 'legendary')),
  "maxStack" INTEGER NOT NULL CHECK ("maxStack" BETWEEN 1 AND 99),
  "equipmentSlot" TEXT CHECK ("equipmentSlot" IN ('weapon', 'chest')),
  "stats" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "ItemDefinition" ("id", "contentVersion", "name", "category", "rarity", "maxStack", "equipmentSlot", "stats")
VALUES
  ('wood', 'greenvalley-2.0.0', 'Heartwood Timber', 'resource', 'common', 99, NULL, '{"attack":0,"defense":0,"healHp":0}'::jsonb),
  ('stone', 'greenvalley-2.0.0', 'Granite Stone', 'resource', 'common', 99, NULL, '{"attack":0,"defense":0,"healHp":0}'::jsonb),
  ('iron', 'greenvalley-2.0.0', 'Ember Iron Ore', 'resource', 'common', 99, NULL, '{"attack":0,"defense":0,"healHp":0}'::jsonb),
  ('sword', 'greenvalley-2.0.0', 'Wayfarer Ironblade', 'weapon', 'common', 1, 'weapon', '{"attack":12,"defense":0,"healHp":0}'::jsonb),
  ('chest_armor', 'greenvalley-2.0.0', 'Vanguard Cuirass', 'armor', 'common', 1, 'chest', '{"attack":0,"defense":15,"healHp":0}'::jsonb),
  ('healing_potion', 'greenvalley-2.0.0', 'Draught of Mending', 'consumable', 'common', 5, NULL, '{"attack":0,"defense":0,"healHp":30}'::jsonb)
ON CONFLICT ("id") DO UPDATE SET
  "contentVersion" = EXCLUDED."contentVersion",
  "name" = EXCLUDED."name",
  "category" = EXCLUDED."category",
  "rarity" = EXCLUDED."rarity",
  "maxStack" = EXCLUDED."maxStack",
  "equipmentSlot" = EXCLUDED."equipmentSlot",
  "stats" = EXCLUDED."stats";

CREATE TABLE "InventoryContainer" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "scope" TEXT NOT NULL CHECK ("scope" IN ('PUBLIC', 'MATCH')),
  "scopeId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  "locked" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InventoryContainer_userId_scope_scopeId_key" UNIQUE ("userId", "scope", "scopeId"),
  CHECK (("scope" = 'PUBLIC' AND "scopeId" = 'public') OR ("scope" = 'MATCH' AND "scopeId" <> 'public'))
);

CREATE TABLE "ItemStack" (
  "id" UUID PRIMARY KEY,
  "containerId" UUID NOT NULL REFERENCES "InventoryContainer"("id") ON DELETE CASCADE,
  "slot" INTEGER NOT NULL CHECK ("slot" >= -1 AND "slot" < 24),
  "definitionId" TEXT NOT NULL REFERENCES "ItemDefinition"("id"),
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0 AND "quantity" <= 99),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ItemStack_containerId_slot_key" UNIQUE ("containerId", "slot"),
  CONSTRAINT "ItemStack_containerId_id_key" UNIQUE ("containerId", "id")
);

CREATE TABLE "EquipmentSlot" (
  "id" UUID PRIMARY KEY,
  "containerId" UUID NOT NULL REFERENCES "InventoryContainer"("id") ON DELETE CASCADE,
  "slot" TEXT NOT NULL CHECK ("slot" IN ('weapon', 'chest')),
  "itemStackId" UUID NOT NULL UNIQUE,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EquipmentSlot_containerId_slot_key" UNIQUE ("containerId", "slot"),
  CONSTRAINT "EquipmentSlot_containerId_itemStackId_key" UNIQUE ("containerId", "itemStackId"),
  CONSTRAINT "EquipmentSlot_same_container_fkey" FOREIGN KEY ("containerId", "itemStackId")
    REFERENCES "ItemStack"("containerId", "id") ON DELETE CASCADE
);

CREATE TABLE "InventoryOperation" (
  "id" UUID PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "scope" TEXT NOT NULL CHECK ("scope" IN ('PUBLIC', 'MATCH')),
  "scopeId" TEXT NOT NULL,
  "requestId" UUID NOT NULL,
  "operation" TEXT NOT NULL,
  "resultingRevision" INTEGER NOT NULL CHECK ("resultingRevision" >= 0),
  "outcome" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryOperation_userId_scopeId_requestId_key" UNIQUE ("userId", "scopeId", "requestId"),
  CHECK (("scope" = 'PUBLIC' AND "scopeId" = 'public') OR ("scope" = 'MATCH' AND "scopeId" <> 'public'))
);

CREATE TABLE "ResourceNodeClaim" (
  "id" UUID PRIMARY KEY,
  "worldId" TEXT NOT NULL,
  "nodeId" TEXT NOT NULL,
  "claimEpoch" INTEGER NOT NULL CHECK ("claimEpoch" >= 1),
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "operationId" UUID NOT NULL REFERENCES "InventoryOperation"("id") ON DELETE CASCADE,
  "definitionId" TEXT NOT NULL REFERENCES "ItemDefinition"("id"),
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "respawnAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ResourceNodeClaim_worldId_nodeId_claimEpoch_key" UNIQUE ("worldId", "nodeId", "claimEpoch")
);
