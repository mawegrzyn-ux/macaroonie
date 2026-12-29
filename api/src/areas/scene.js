// src/areas/scene.js
//
// The restaurant scene area's route plugins (docs/claude/areas/scene.md).
// app.js registers every area file's routes, each as app.register(plugin,
// options), after the infrastructure (docs/PARALLEL_WORK.md 3.5).

import sceneRoutes from '../routes/scene.js'
import sceneDrawingsRoutes from '../routes/sceneDrawings.js'
import sceneModelsRoutes from '../routes/sceneModels.js'
import sceneReadAiRoutes from '../routes/sceneReadAi.js'
import sceneThingsRoutes from '../routes/sceneThings.js'

export const routes = [
  [sceneRoutes, { prefix: '/api/scene' }],
  [sceneDrawingsRoutes, { prefix: '/api/scene/venues' }],
  [sceneThingsRoutes, { prefix: '/api/scene/things' }],
  [sceneModelsRoutes, { prefix: '/api/scene/models' }],
  // Pepper reads a picture for the store designer: under /api/ai/ for the proxy timeout.
  [sceneReadAiRoutes, { prefix: '/api/ai/scene' }],
]
