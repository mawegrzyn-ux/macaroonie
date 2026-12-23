// shared/nav/emails.js: the Emails area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/email-templates', label: 'Emails', icon: 'Mail', module: 'email_templates',
    section: 'Brand & web', order: 70, catalogOrder: 790,
    keywords: 'emails guest emails designer design look templates booking bookings confirmation reminder modification cancellation orders vouchers loyalty receipt kiosk sign-in code booking code pepper preview test sender provider smtp sendgrid settings',
    description: 'Every email guests get, for bookings, orders, gift vouchers, loyalty, kiosk receipts and booking change codes: the design of each one and the look round them all, the sender, and what was sent.',
  },
  {
    path: '/email-monitoring', label: 'Emails sent', icon: 'Activity', module: 'email_templates',
    section: 'Brand & web', parent: '/email-templates', order: 10, catalogOrder: 800,
    asks: ['email monitor', 'email monitoring'],
    keywords: 'email monitor sendgrid bounces blocks spam suppressions delivery log sent',
    description: 'Whether emails arrive: sent, bounced and blocked addresses, with the log of what was sent.',
  },
]
