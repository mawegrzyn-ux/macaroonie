// src/areas/till.js
//
// The till area's route plugins (docs/claude/areas/till.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import posSetupRoutes from '../routes/posSetup.js'
import printDesignRoutes from '../routes/printDesigns.js'
import tillLayoutRoutes from '../routes/tillLayouts.js'
import tillLayoutAssistAiRoutes from '../routes/tillLayoutAssistAi.js'
import orderFlowRoutes from '../routes/orderFlows.js'
import cardSetupRoutes from '../routes/cardSetup.js'
import taxSetupRoutes from '../routes/taxSetup.js'
import posApiRoutes from '../routes/posApi.js'
import installerRoutes from '../routes/installer.js'
import techBoardRoutes from '../routes/techBoard.js'
import remoteAccessRoutes from '../routes/remoteAccess.js'
import remoteApiRoutes from '../routes/remoteApi.js'

export const routes = [
  // Till (POS): admin setup + reports, and the tills' own API (device auth).
  [posSetupRoutes, { prefix: '/api/pos' }],
  [printDesignRoutes, { prefix: '/api/pos' }],
  [tillLayoutRoutes, { prefix: '/api/pos' }],
  // Pepper writes a till layout's words (under /api/ai/ for the proxy's timeout).
  [tillLayoutAssistAiRoutes, { prefix: '/api/ai/till-layouts' }],
  [orderFlowRoutes, { prefix: '/api/pos' }],
  [cardSetupRoutes, { prefix: '/api/pos' }],
  [taxSetupRoutes, { prefix: '/api' }],
  [posApiRoutes, { prefix: '/pos-api' }],
  [installerRoutes, { prefix: '/api/installer' }],
  [techBoardRoutes, { prefix: '/api/tech-board' }],
  // Remote access (migration 239): Store tech's page, and the devices' own API.
  [remoteAccessRoutes, { prefix: '/api/pos/remote' }],
  [remoteApiRoutes, { prefix: '/remote-api' }],
]
