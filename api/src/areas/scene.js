// src/areas/scene.js
//
// The restaurant scene area's route plugins (docs/claude/areas/scene.md).
// app.js registers every area file's routes, each as app.register(plugin,
// options), after the infrastructure (docs/PARALLEL_WORK.md 3.5).

import sceneRoutes from '../routes/scene.js'

export const routes = [
  [sceneRoutes, { prefix: '/api/scene' }],
]
