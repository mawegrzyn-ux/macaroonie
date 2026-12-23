# Recipes keep their history, and "why did this dish's cost change" sees recipe edits

- Each change to a recipe's lines, portions, what it makes or its cooking loss is now kept with the moment it was saved. Open a recipe and tap Show on its new History card: each change is listed newest first with what changed ("Cheddar: 30 g to 40 g", "Portions 1 to 2") and, with Costing view, what a portion cost when it was saved and what those lines would cost at today's prices. Changing only the method, photo or notes keeps nothing new.
- Asking Pepper why a dish's cost changed now compares the recipe as it was on that day with today's, at that day's supplier prices and at today's. It splits the change into what recipe changes did and what supplier prices did, says what changed in each recipe, and gives the cost % then at the menu price live then (not today's).
- In Reports, Recipe costs on past days gives each recipe's cost at each venue at the start and the end of a period, as the recipe was then and at that day's prices.
- History starts today: a recipe last changed before 22 Dec 2026 is taken as it was today, and Pepper and the report say so.
- Migration 379 (`recipe_versions`, kept by the database on every recipe save).
