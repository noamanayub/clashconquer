ALTER TABLE "ItemDefinition"
  DROP CONSTRAINT IF EXISTS "ItemDefinition_category_check",
  ADD CONSTRAINT "ItemDefinition_category_check"
    CHECK ("category" IN ('resource', 'weapon', 'armor', 'consumable', 'bag', 'instrument', 'clothes'));

ALTER TABLE "ItemDefinition"
  DROP CONSTRAINT IF EXISTS "ItemDefinition_equipmentSlot_check",
  ADD CONSTRAINT "ItemDefinition_equipmentSlot_check"
    CHECK ("equipmentSlot" IN ('weapon', 'offhand', 'helmet', 'chest', 'pants', 'bag', 'outfit'));

ALTER TABLE "EquipmentSlot"
  DROP CONSTRAINT IF EXISTS "EquipmentSlot_slot_check",
  ADD CONSTRAINT "EquipmentSlot_slot_check"
    CHECK ("slot" IN ('weapon', 'offhand', 'helmet', 'chest', 'pants', 'bag', 'outfit'));
