// src/areas/emails.js
//
// The emails area's route plugins (docs/claude/areas/emails.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import emailTemplateRoutes from '../routes/emailTemplates.js'
import emailMonitoringRoutes from '../routes/emailMonitoring.js'
import emailAssistAiRoutes from '../routes/emailAssistAi.js'

export const routes = [
  [emailTemplateRoutes, { prefix: '/api/email-templates' }],
  [emailMonitoringRoutes, { prefix: '/api/email-monitoring' }],
  // Pepper's words in the designer: under /api/ai/ for the five-minute proxy timeout (rule 19).
  [emailAssistAiRoutes, { prefix: '/api/ai/email-templates' }],
]
