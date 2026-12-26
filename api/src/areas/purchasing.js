// src/areas/purchasing.js
//
// The purchasing area's route plugins (docs/claude/areas/purchasing.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import inventoryRoutes from '../routes/inventory.js'
import supplierRoutes from '../routes/suppliers.js'
import purchasingRoutes from '../routes/purchasing.js'
import purchaseReturnRoutes from '../routes/purchaseReturns.js'
import purchaseInvoiceRoutes from '../routes/purchaseInvoices.js'
import purchasingKitchenRoutes from '../routes/purchasingKitchen.js'

export const routes = [
  [inventoryRoutes, { prefix: '/api/inventory' }],
  [supplierRoutes, { prefix: '/api/suppliers' }],
  [purchasingRoutes, { prefix: '/api/purchasing' }],
  // Returns to the supplier and their credit notes (inventory phase 9b, migration 321)
  [purchaseReturnRoutes, { prefix: '/api/purchasing' }],
  // Suppliers' invoices: their files, the credits they owe, prices added later (inventory wave 9, migration 411)
  [purchaseInvoiceRoutes, { prefix: '/api/purchasing' }],
  // Asking the central kitchen that supplies a venue (inventory.central-kitchen, migration 420)
  [purchasingKitchenRoutes, { prefix: '/api/purchasing' }],
  // Stock on hand and counts are the stock area's since inventory phase 4a (src/areas/stock.js).
]
