// shared/nav/emails.js: the Emails area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/email-templates', label: 'Emails', icon: 'Mail', module: 'email_templates',
    section: 'Brand & web', order: 70, catalogOrder: 790,
    keywords: 'emails templates confirmation reminder cancellation sender provider smtp sendgrid settings booking',
    description: 'The emails guests get about bookings: the wording and look of each one, the sender, reminders, and what was sent.',
  },
  {
    path: '/email-monitoring', label: 'Email monitor', menuLabel: 'Monitor', icon: 'Activity', module: 'email_templates',
    section: 'Brand & web', parent: '/email-templates', order: 10, catalogOrder: 800,
    keywords: 'email monitor sendgrid bounces blocks spam suppressions delivery log sent',
    description: 'Whether emails arrive: sent, bounced and blocked addresses, with the log of what was sent.',
  },
]
