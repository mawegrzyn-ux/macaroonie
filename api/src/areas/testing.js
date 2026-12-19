// src/areas/testing.js
//
// The testing area's route plugins (docs/claude/areas/testing.md). app.js
// registers every area file's routes, each as app.register(plugin, options).

import testingRoutes from '../routes/testing.js'

export const routes = [
  // The Testing page: Tools, Runs, Tests and Settings, platform admins only (migrations 373, 374)
  [testingRoutes, { prefix: '/api/platform/testing' }],
]
