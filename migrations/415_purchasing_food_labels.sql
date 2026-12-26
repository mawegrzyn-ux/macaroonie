-- 415_purchasing_food_labels.sql
--
-- Food labels (inventory.labels; docs/INVENTORY.md 8.3): what a label needs that
-- nothing said yet. Everything starts not known, and a label says so.
--   inv_quotes.ingredients_text   how the supplier's product is written in an
--                                 ingredients list ("wheat flour, water, yeast"),
--                                 kept by product beside its allergens
--   inv_items.each_weight_g       what one weighs, for an item counted in each, so
--                                 it takes its place heaviest first
--   inv_items.not_food            a box, a napkin: in a recipe for its cost, never
--                                 on a label

ALTER TABLE inv_quotes
  ADD COLUMN ingredients_text text CHECK (ingredients_text IS NULL OR length(ingredients_text) BETWEEN 1 AND 2000);
ALTER TABLE inv_items
  ADD COLUMN each_weight_g numeric(12,3) CHECK (each_weight_g IS NULL OR each_weight_g > 0),
  ADD COLUMN not_food boolean NOT NULL DEFAULT false;
