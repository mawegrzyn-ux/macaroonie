-- 402_recipes_margins_prices.sql
--
-- Inventory wave 5, margins and prices (23 Dec 2026).
--
-- inventory.alerts-basis-decision: the prices the price alerts, the hourly
-- cost targets sweep and Today's dishes over target follow. 'standard' (the
-- list prices each venue orders on: the default, the owner's answer of
-- 23 Dec 2026), or what was paid: 'last' or 'average'.
--
-- inventory.margins-charges-targets: a dish's own cost target and limit,
-- [{ dish_id, target_pct, limit_pct }] (plain menu_items ids, as sections').
--
-- inventory.cost-alerts-more: an alert also comes from a usual supplier
-- switched, a supplier price switched off or deleted, a recipe saved, a
-- delivery booked in and a credit note (on a paid basis); a dish that falls
-- back under its target is an alert too (direction 'down', new_band 'good'
-- or 'watch'); an alert can be snoozed to a day and carry a note.
--
-- inventory.margins-basis-more: a scenario keeps the basis it is costed on.
-- inventory.push-prices-more: a scenario keeps what its last push wrote and
-- what was there before, so the push can be undone.
--
-- inventory.option-rules-more: a rule that adds can add more than one thing
-- ([{ item_id | sub_recipe_id, qty, unit }], plain ids: an item deleted since
-- is a gap, as a recipe line's would be).

ALTER TABLE costing_settings ADD COLUMN IF NOT EXISTS alerts_basis text NOT NULL DEFAULT 'standard';
ALTER TABLE costing_settings DROP CONSTRAINT IF EXISTS costing_settings_alerts_basis_check;
ALTER TABLE costing_settings ADD CONSTRAINT costing_settings_alerts_basis_check CHECK (alerts_basis IN ('standard', 'last', 'average'));
ALTER TABLE costing_settings ADD COLUMN IF NOT EXISTS dishes jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE costing_settings DROP CONSTRAINT IF EXISTS costing_settings_dishes_check;
ALTER TABLE costing_settings ADD CONSTRAINT costing_settings_dishes_check CHECK (jsonb_typeof(dishes) = 'array');

ALTER TABLE cost_alerts DROP CONSTRAINT IF EXISTS cost_alerts_source_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_source_check
  CHECK (source IN ('manual', 'import', 'price_update', 'invoice', 'usual_supplier', 'price_off', 'recipe', 'delivery', 'credit_note'));
ALTER TABLE cost_alerts DROP CONSTRAINT IF EXISTS cost_alerts_new_band_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_new_band_check CHECK (new_band IN ('good', 'watch', 'over'));
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS direction text NOT NULL DEFAULT 'up';
ALTER TABLE cost_alerts DROP CONSTRAINT IF EXISTS cost_alerts_direction_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_direction_check CHECK (direction IN ('up', 'down'));
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS basis text NOT NULL DEFAULT 'standard';
ALTER TABLE cost_alerts DROP CONSTRAINT IF EXISTS cost_alerts_basis_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_basis_check CHECK (basis IN ('standard', 'last', 'average'));
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS snoozed_until date;
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS snoozed_by text;
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE cost_alerts DROP CONSTRAINT IF EXISTS cost_alerts_note_check;
ALTER TABLE cost_alerts ADD CONSTRAINT cost_alerts_note_check CHECK (note IS NULL OR length(note) <= 500);
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS noted_by text;
ALTER TABLE cost_alerts ADD COLUMN IF NOT EXISTS noted_at timestamptz;

ALTER TABLE cost_scenarios ADD COLUMN IF NOT EXISTS basis text NOT NULL DEFAULT 'standard';
ALTER TABLE cost_scenarios DROP CONSTRAINT IF EXISTS cost_scenarios_basis_check;
ALTER TABLE cost_scenarios ADD CONSTRAINT cost_scenarios_basis_check CHECK (basis IN ('standard', 'last', 'average'));
ALTER TABLE cost_scenarios ADD COLUMN IF NOT EXISTS last_push jsonb;

ALTER TABLE recipe_option_rules ADD COLUMN IF NOT EXISTS also jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recipe_option_rules DROP CONSTRAINT IF EXISTS recipe_option_rules_also_check;
ALTER TABLE recipe_option_rules ADD CONSTRAINT recipe_option_rules_also_check
  CHECK (jsonb_typeof(also) = 'array' AND (action = 'add' OR also = '[]'::jsonb));
