-- 400_recipes_editing.sql
--
-- Inventory wave 4, recipe editing and reading (23 Dec 2026).
--
-- inventory.yield-from-pepper-marked: an item's yield says where it came
-- from. 'pepper' while it is Pepper's typical yield as suggested (the Units
-- and yield card's Suggest, Use); null when a person typed it. A yield saved
-- since without saying so is a person's own (PATCH /api/inventory/items/:id).

ALTER TABLE inv_items ADD COLUMN IF NOT EXISTS yield_source text;
ALTER TABLE inv_items DROP CONSTRAINT IF EXISTS inv_items_yield_source_check;
ALTER TABLE inv_items ADD CONSTRAINT inv_items_yield_source_check CHECK (yield_source IS NULL OR yield_source IN ('pepper'));
