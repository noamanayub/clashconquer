ALTER TABLE "InventoryContainer"
  DROP CONSTRAINT "InventoryContainer_check",
  ADD CONSTRAINT "InventoryContainer_check" CHECK (
    ("scope" = 'PUBLIC' AND "scopeId" IN ('public', 'storage'))
    OR ("scope" = 'MATCH' AND "scopeId" NOT IN ('public', 'storage'))
  );
