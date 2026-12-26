// src/areas/recipes.js
//
// The recipes area's route plugins (docs/claude/areas/recipes.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import recipeRoutes from '../routes/recipes.js'
import recipeLinkRoutes from '../routes/recipeLinks.js'
import recipeOptionRoutes from '../routes/recipeOptions.js'
import menuMarginRoutes from '../routes/menuMargins.js'
import recipeReadRoutes from '../routes/recipeRead.js'
import recipePackRoutes from '../routes/recipePacks.js'
import costScenarioRoutes from '../routes/costScenarios.js'
import costAlertRoutes from '../routes/costAlerts.js'
import allergenReadRoutes from '../routes/allergenRead.js'
import allergenCheckRoutes from '../routes/allergenChecks.js'

export const routes = [
  // Recipes and prep recipes, costed by shared/costing.js (inventory phase 1, migration 300)
  [recipeRoutes, { prefix: '/api/recipes' }],
  // Recipe packs passed from one group to another, by consent (docs/INVENTORY.md 5.7, migration 422)
  [recipePackRoutes, { prefix: '/api/recipe-packs' }],
  // Menu dishes linked to recipes: the variation matrix (inventory phase 2, migration 302)
  [recipeLinkRoutes, { prefix: '/api/recipe-links' }],
  // What options do to a dish's recipe (phase 2, migration 302)
  [recipeOptionRoutes, { prefix: '/api/recipe-options' }],
  // Menu margins and the cost % targets (phase 2, migration 302)
  [menuMarginRoutes, { prefix: '/api/menu-margins' }],
  // Pepper reads recipes and suggests typical yields, under /api/ai for its proxy timeout (phase 3)
  [recipeReadRoutes, { prefix: '/api/ai/recipes' }],
  // Cost scenarios and Push prices into a menu's draft (inventory phase 7a, migration 314)
  [costScenarioRoutes, { prefix: '/api/cost-scenarios' }],
  // Cost alerts: dishes a supplier price change took over their cost target (inventory phase 7b, migration 315)
  [costAlertRoutes, { prefix: '/api/cost-alerts' }],
  // Pepper reads a supplier product's allergens off its spec sheet, under /api/ai (inventory phase 8a, migration 316)
  [allergenReadRoutes, { prefix: '/api/ai/allergens' }],
  // Each dish's declared allergens checked against its recipes: accept or dismiss (phase 8a, migration 316)
  [allergenCheckRoutes, { prefix: '/api/allergen-checks' }],
]
