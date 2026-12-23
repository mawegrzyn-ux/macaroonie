-- 380_recipes_allergen_rule_trigger.sql
--
-- inventory.allergen-notices: a rule can be set off when a change opens a
-- dish's allergen check again (the trigger allergen_check_opened in
-- shared/rules.js, fired by allergensChanged() in
-- services/allergenCheckSvc.js once the change is answered).

ALTER TABLE pepper_rules DROP CONSTRAINT IF EXISTS pepper_rules_trigger_check;
ALTER TABLE pepper_rules ADD CONSTRAINT pepper_rules_trigger_check
  CHECK (trigger IN ('fridge_reading', 'supplier_order', 'task_late', 'review_low',
                     'dish_over_target', 'variance_over_band', 'waste_logged', 'allergen_check_opened'));
