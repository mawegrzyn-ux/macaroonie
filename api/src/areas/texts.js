// src/areas/texts.js: the texts area's route plugins (docs/claude/areas/texts.md),
// registered by app.js as every area's are.

import textRoutes, { textReportRoutes } from '../routes/texts.js'

export const routes = [
  [textRoutes, { prefix: '/api/texts' }],
  // The texting provider's reports, at the root: POST /webhooks/texts/:token/:textId
  [textReportRoutes],
]
