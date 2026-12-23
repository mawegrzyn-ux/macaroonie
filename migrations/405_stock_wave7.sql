-- 405_stock_wave7.sql
--
-- Inventory wave 7, usage, variance and food cost (23 Dec 2026;
-- docs/INVENTORY.md 7 and 8; docs/claude/outstanding/stock.md items 75 to 77
-- and 536).

-- inventory.late-sales-apart: the sold lines a day was worked out from, so a
-- sale that reaches a closed day late is found by itself (the lines now less
-- the lines then) and a recipe changed since is never in its figures. Null: a
-- day kept before this migration (its lines are kept from the next run on).
-- before_at: the last sale before a count taken in the middle of the day.
ALTER TABLE stock_usage_marks
  ADD COLUMN sold      jsonb,
  ADD COLUMN before_at timestamptz;

-- The dishes of a late batch, beside the day's own (late_id: the batch; they
-- go with it when the period is reopened). The Sold tab, Dish sales and the
-- week's food cost read both; a stock period's net sales read the day's own
-- only, and the late ones where they landed.
-- inventory.dashboard-trading-week: the menu a dish was on when it sold, so
-- one taken off since stays under it.
-- inventory.drink-cost: whether it was sold as a drink (its menu section:
-- shared/drinks.js). before_net_pence: what sold before a count taken in the
-- middle of the day (outstanding 536: a period's net sales are split at the
-- count as its usage is).
ALTER TABLE dish_cost_days
  ADD COLUMN late_id          uuid REFERENCES stock_usage_late(id) ON DELETE CASCADE,
  ADD COLUMN menu_id          uuid,
  ADD COLUMN menu             text,
  ADD COLUMN drink            boolean NOT NULL DEFAULT false,
  ADD COLUMN before_net_pence bigint  NOT NULL DEFAULT 0;
CREATE INDEX dish_cost_days_late ON dish_cost_days (late_id) WHERE late_id IS NOT NULL;

-- How much of an item was taken off by food, by drinks and by retail goods
-- ({ food, drink, goods } in its base unit), so its actual usage is shared out
-- the same way. Null: kept before this migration, all food.
ALTER TABLE stock_usage_days       ADD COLUMN kinds jsonb;
ALTER TABLE stock_usage_late_items ADD COLUMN kinds jsonb;
-- net_food_pence is food alone from now on, drinks beside it.
ALTER TABLE stock_usage_late       ADD COLUMN net_drink_pence bigint NOT NULL DEFAULT 0;

-- The menu sections a group said are drinks, or aren't: [{ section_id, drink }].
-- A section not listed goes by its name.
ALTER TABLE costing_settings
  ADD COLUMN drink_sections jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(drink_sections) = 'array');

-- inventory.rule-triggers-items: a till void marked wasted is told to the
-- group's rules once, by the sweep (jobs/stock-voids.js). The ones kept
-- already are old news.
ALTER TABLE stock_void_waste ADD COLUMN told_at timestamptz;
UPDATE stock_void_waste SET told_at = now();

-- The open days are worked out again on the next run, with their lines,
-- menus and kinds.
UPDATE stock_usage_venues SET dirty_from = LEAST(COALESCE(dirty_from, current_date - 14), current_date - 14), dirty_at = now();
