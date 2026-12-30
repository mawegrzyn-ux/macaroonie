// src/areas/display.js
//
// The customer displays area's route plugins (docs/claude/areas/display.md). app.js
// registers every area file's routes. The displays themselves call /pos-api/display/...,
// registered in the device scope of routes/posApi.js.

import displayRoutes from '../routes/displays.js'

export const routes = [
  [displayRoutes, { prefix: '/api/customer-displays' }],
]
