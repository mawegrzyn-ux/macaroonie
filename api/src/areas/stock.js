// src/areas/stock.js
//
// The stock area's route plugins (docs/claude/areas/stock.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import stockRoutes from '../routes/stock.js'
import stockCountRoutes from '../routes/stockCounts.js'
import stockSetupRoutes from '../routes/stockSetup.js'
import stockWasteRoutes from '../routes/stockWaste.js'
import stockTransferRoutes from '../routes/stockTransfers.js'
import stockUsageRoutes from '../routes/stockUsage.js'
import stockVarianceRoutes from '../routes/stockVariance.js'
import stockFoodCostRoutes from '../routes/stockFoodCost.js'
import stockForecastRoutes from '../routes/stockForecast.js'
import foodLabelRoutes from '../routes/foodLabels.js'
import stockReadyRoutes from '../routes/stockReady.js'
import stockPrepListRoutes from '../routes/stockPrepList.js'
import stockProductionRoutes from '../routes/stockProduction.js'
import stockKitchenRoutes from '../routes/stockKitchen.js'

export const routes = [
  // Stock on hand and each item's ledger (migration 287; inventory phase 4a, migrations 305 to 307)
  [stockRoutes, { prefix: '/api/stock' }],
  // Stocktakes: drafts, lines as they are typed, submit, approval (phase 4a, migration 306)
  [stockCountRoutes, { prefix: '/api/stock' }],
  // Storage areas, key-item lists, the stock settings and adjustments (phase 4a, migration 306)
  [stockSetupRoutes, { prefix: '/api/stock' }],
  // Waste and its reasons, the till's voids marked wasted (phase 4b, migration 308)
  [stockWasteRoutes, { prefix: '/api/stock' }],
  // Transfers between venues: sent, received, cancelled (phase 4b, migration 309)
  [stockTransferRoutes, { prefix: '/api/stock' }],
  // Usage from sales: by day and item, uncosted sold dishes, a manual Recompute (phase 5, migration 311)
  [stockUsageRoutes, { prefix: '/api/stock' }],
  // Periods between full counts and their variance: close, reopen, review, the band (phase 6a, migration 312)
  [stockVarianceRoutes, { prefix: '/api/stock' }],
  // Food cost beyond the period: Cash Recon's week line, the widgets, Today's dishes over target, the Overview tile (phase 6b, migration 313)
  [stockFoodCostRoutes, { prefix: '/api/stock' }],
  // The forecast and the suggested order per supplier, the buffer (phase 9a, migrations 319 and 320)
  [stockForecastRoutes, { prefix: '/api/stock' }],
  // Prep batches kept as stock: which, batches made, undone (inventory.production, migration 414)
  [stockProductionRoutes, { prefix: '/api/stock' }],
  // A central kitchen: its set-up, what the venues asked for, what to make (inventory.central-kitchen, migration 420)
  [stockKitchenRoutes, { prefix: '/api/stock' }],
  // Food labels: a guest's for a dish, a kitchen one for a prep batch, printed through the hub (inventory.labels, migration 415)
  [foodLabelRoutes, { prefix: '/api/stock' }],
  // How long food keeps, and the containers of it in the kitchen with their dates and labels (migration 450)
  [stockReadyRoutes, { prefix: '/api/stock' }],
  // Today's prep and thaw list, and how much to have ready (migration 451)
  [stockPrepListRoutes, { prefix: '/api/stock' }],
]
