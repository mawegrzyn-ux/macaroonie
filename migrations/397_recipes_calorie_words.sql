-- 397_recipes_calorie_words.sql
--
-- inventory.allergen-reports (23 Dec 2026): a calorie check keeps its
-- difference in words (calorieWords() in shared/calorieCheck.js), written by
-- storeCalorieChecks() in api/src/services/allergenCheckSvc.js, so the
-- Calorie checks report reads the words the Allergens tab says instead of
-- writing them again in SQL. The rows there now get the same words once.
--
-- inventory.partial-accept-memory: an Accept that takes only some of a
-- dish's allergen differences remembers the ones left unticked on purpose
-- (allergen_checks.left_unticked: [{ key, allergen, by, at }], key as
-- differenceKey() in shared/allergenCheck.js), so the tab shows them
-- unticked, with who left them, while each stays the same.

ALTER TABLE calorie_checks ADD COLUMN IF NOT EXISTS difference text;

UPDATE calorie_checks SET difference = (CASE kind WHEN 'missing' THEN 'The recipe comes to ' || to_char(suggested_kcal, 'FM999,999,999,990') || ' kcal; the dish declares no calories' WHEN 'differs' THEN 'The recipe comes to ' || to_char(suggested_kcal, 'FM999,999,999,990') || ' kcal; the dish declares ' || to_char(declared_kcal, 'FM999,999,999,990') || ' kcal' WHEN 'under' THEN 'What is known already comes to ' || to_char(NULLIF(split_part(fingerprint, ':', 4), '')::numeric, 'FM999,999,999,990') || ' kcal; the dish declares ' || to_char(declared_kcal, 'FM999,999,999,990') || ' kcal' END)
 WHERE difference IS NULL AND kind IS NOT NULL;

ALTER TABLE allergen_checks ADD COLUMN IF NOT EXISTS left_unticked jsonb NOT NULL DEFAULT '[]'::jsonb;
