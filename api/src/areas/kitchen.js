// src/areas/kitchen.js
//
// The kitchen area's route plugins (docs/claude/areas/kitchen.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none. The kitchen stations and
// flows themselves are still Till setup's (routes/posSetup.js, till area).

import kitchenPrepRoutes from '../routes/kitchenPrep.js'
import kitchenDesignRoutes from '../routes/kitchenDesigns.js'

export const routes = [
  // Prep times (migration 323): a Finish together Sleeper's times.
  [kitchenPrepRoutes, { prefix: '/api/pos' }],
  // Kitchen screen designs (migration 355): how tickets look on the screens.
  [kitchenDesignRoutes, { prefix: '/api/pos' }],
]
