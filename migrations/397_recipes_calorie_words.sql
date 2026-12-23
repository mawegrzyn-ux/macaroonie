-- 397_recipes_calorie_words.sql
--
-- inventory.allergen-reports (23 Dec 2026): a calorie check keeps its
-- difference in words (calorieWords() in shared/calorieCheck.js), written by
-- storeCalorieChecks() in api/src/services/allergenCheckSvc.js, so the
-- Calorie checks report reads the words the Allergens tab says instead of
-- writing them again in SQL. The rows there now get the same words once.

ALTER TABLE calorie_checks ADD COLUMN IF NOT EXISTS difference text;

UPDATE calorie_checks SET difference = (CASE kind WHEN 'missing' THEN 'The recipe comes to ' || to_char(suggested_kcal, 'FM999,999,999,990') || ' kcal; the dish declares no calories' WHEN 'differs' THEN 'The recipe comes to ' || to_char(suggested_kcal, 'FM999,999,999,990') || ' kcal; the dish declares ' || to_char(declared_kcal, 'FM999,999,999,990') || ' kcal' WHEN 'under' THEN 'What is known already comes to ' || to_char(NULLIF(split_part(fingerprint, ':', 4), '')::numeric, 'FM999,999,999,990') || ' kcal; the dish declares ' || to_char(declared_kcal, 'FM999,999,999,990') || ' kcal' END)
 WHERE difference IS NULL AND kind IS NOT NULL;
