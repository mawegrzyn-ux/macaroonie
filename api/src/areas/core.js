// src/areas/core.js
//
// The core area's route plugins (docs/claude/areas/core.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import platformRoutes from '../routes/platform.js'
import practiceLocationRoutes from '../routes/practiceLocation.js'
import teamRoutes from '../routes/team.js'
import accessRoutes from '../routes/access.js'
import backlogRoutes from '../routes/backlog.js'
import issueLogRoutes from '../routes/issueLog.js'
import featureRequestsRoutes from '../routes/featureRequests.js'
import changelogRoutes from '../routes/changelog.js'
import sharedDeviceRoutes from '../routes/sharedDevices.js'

export const routes = [
  [platformRoutes, { prefix: '/api' }],
  [practiceLocationRoutes, { prefix: '/api/practice-location' }],
  [teamRoutes, { prefix: '/api/team' }],
  [accessRoutes, { prefix: '/api/access' }],
  [backlogRoutes, { prefix: '/api/backlog' }],
  [issueLogRoutes, { prefix: '/api/issues' }],
  [featureRequestsRoutes, { prefix: '/api/feature-requests' }],
  [changelogRoutes, { prefix: '/api/changelog' }],
  // Shared devices and the person switch (migration 280, Pepper-first step 6a)
  [sharedDeviceRoutes, { prefix: '/api/shared-devices' }],
]
