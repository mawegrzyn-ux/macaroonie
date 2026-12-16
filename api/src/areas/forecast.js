// src/areas/forecast.js
//
// The forecast area's route plugins (docs/claude/areas/forecast.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import salesForecastRoutes from '../routes/salesForecast.js'

export const routes = [
  [salesForecastRoutes, { prefix: '/api/forecast' }],
]
