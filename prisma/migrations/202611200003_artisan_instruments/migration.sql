ALTER TABLE "ItemDefinition"
  DROP CONSTRAINT "ItemDefinition_category_check",
  ADD CONSTRAINT "ItemDefinition_category_check"
    CHECK ("category" IN ('resource', 'weapon', 'armor', 'consumable', 'bag', 'instrument'));
