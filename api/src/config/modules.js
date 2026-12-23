// src/config/modules.js
//
// Single source of truth for which modules exist in the platform.
// Used by:
//   - migration 038 to seed tenant_modules + default role permissions
//   - /api/access/modules to list available modules
//   - tenant/role admin UI to render permission matrix
//   - permission gate middleware
//
// Two layers of access control:
//
//   1. Tenant module switches (TENANT-LEVEL master) operate at the
//      `group` level — disabling the "bookings" group hides every
//      module that belongs to it (timeline, venues, tables, schedule,
//      rules, customers, widget_test). This matches operational
//      reality: those modules are one product, not separate ones.
//
//   2. Role permissions (USER-LEVEL granular) remain per-module —
//      so a role can still have bookings:manage + rules:view,
//      regardless of grouping.
//
// `core: true` means the module is always-on (no tenant toggle) —
// disabling Dashboard / Team / Settings / Docs would lock everyone
// out, so those have no master switch.
//
// To add a new module:
//   1. Add it here with a sensible default per built-in role + group
//   2. Insert it into tenant_modules for existing tenants (migration)
//   3. Wire `requirePermission('module_key', 'manage')` on the routes
//   4. Add its `module: '<key>'` field to NAV in AppShell.jsx

export const MODULES = [
  {
    key:    'bookings',
    label:  'Bookings',
    group:  'bookings',
    description: 'Timeline, booking list, drawer, walk-ins.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'venues',
    label:  'Venues',
    group:  'bookings',
    description: 'Venue list + sections.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'tables',
    label:  'Tables',
    group:  'bookings',
    description: 'Tables, combinations, disallowed pairs.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'schedule',
    label:  'Booking hours',
    group:  'bookings',
    description: 'Templates, sittings, slot caps, exceptions.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'rules',
    label:  'Booking rules',
    group:  'bookings',
    description: 'Hold TTL, cutoff, deposit rules, smart allocation toggles.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'customers',
    label:  'Customers',
    group:  'bookings',
    description: 'Customer profiles + GDPR (anonymise / export).',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'widget_test',
    label:  'Booking widget test',
    group:  'bookings',
    description: 'Iframe preview of the public booking widget.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'test_data',
    label:  'Test data',
    group:  'bookings',
    description: 'Generate or clear dummy bookings for pre-prod testing.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'website',
    label:  'Website CMS',
    group:  'website',
    description: 'Per-venue sites, brand defaults, theme manager.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'menus',
    label:  'Menus',
    group:  'menus',
    description: 'Structured menu manager — sections, dishes, variants, dietary tags, printable PDFs.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'allergens',
    label:  'Allergy check',
    group:  'menus',
    description: 'Look up which dishes contain an allergen or are free from one, from the published menus. Read only: setting a dish\'s allergens is in Menus.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'screens',
    label:  'Menu screens',
    group:  'screens',
    description: 'Digital menu boards: screens and their pairing, board designer, playlists with times of day. Prices come from published menus.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'local_info',
    label:  'Local info',
    group:  'local_info',
    description: 'What’s happening around each venue: weather, traffic, events and incidents, captured on a schedule, plus events typed in.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'reports',
    label:  'Reports',
    group:  'reports',
    description: 'Reports built from any data the person may see: tables, charts and drill-downs, with CSV and Excel files. A report runs as the person looking at it.',
    use: 'Build and save your own reports, and export them. Sharing a report with roles and offering one to the team as a starter need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'email_templates',
    label:  'Guest emails',
    group:  'email_templates',
    description: 'Every email guests get: designs, the look, the sender and what was sent',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'cash_recon',
    label:  'Cash-up',
    group:  'cash_recon',
    description: 'Daily reconciliation, weekly grid, SC sources.',
    use: 'Fill in and submit days, add expenses and receipts, fill a day from the till, Loyverse or GloriaFood, and record the wages paid. The settings (sources, channels, categories, staff) and setting a wage list as the default need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'none' },
  },
  {
    key:    'cash_dashboard',
    label:  'Cash dashboard',
    group:  'cash_recon',
    description: 'Customisable dashboards of cash-up widgets: week grid, balances, day tiles, wages paid, petty cash.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'none' },
  },
  // The sales forecast (docs/FORECAST.md 8.1, step F2, migration 351): each
  // venue's forecast by week. Every figure on it is sales, so its page and
  // routes also need view of at least one sales channel's module (Till
  // reports, Online orders or Cash Recon; visibleChannels() in
  // shared/channelSales.js), or they answer 403.
  {
    key:    'forecast',
    label:  'Sales forecast',
    group:  'forecast',
    description: 'Each venue\'s sales forecast by week: Pepper\'s proposal, your own figures, last year and actual sales side by side, with how accurate each was. Needs view of the sales it shows as well (Till reports, Online orders or Cash-up).',
    use: 'Enter and change the venue\'s forecast, make and take Pepper\'s figures, and ask Pepper about them, which uses the group\'s AI allowance. The forecast level, parts of the day and day marks need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'none' },
  },
  {
    key:    'staff',
    label:  'Staff & rota setup',
    group:  'staff',
    description: 'Staff list with roles and pay rates, the roles list, and rota setup (day parts / hourly, shifts, points).',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'rota',
    label:  'Rota',
    group:  'staff',
    description: 'Weekly rota: who works which shift or hours.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'rota_pay',
    label:  'Rota pay',
    group:  'staff',
    description: 'Weekly hours and pay (wages) from the rota, pay overrides, fill cash-up wages.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'rota_tips',
    label:  'Rota tips',
    group:  'staff',
    description: 'Weekly tip pots, points and tip shares; manual pot amounts, tip moves and adjustments.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'rota_dashboard',
    label:  'Rota dashboard',
    group:  'staff',
    description: 'Customisable dashboards of rota widgets: week grid, who is on, pay, tips.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'web_orders',
    label:  'Online orders',
    group:  'web_ordering',
    description: 'Web orders for collection: the live orders board, accept / ready / refund, sold out, pause.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'web_ordering_setup',
    label:  'Online ordering setup',
    group:  'web_ordering',
    description: 'Online ordering settings per venue: hours, collection slots, menus, payment methods, tips.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'promotions',
    label:  'Promotions',
    group:  'web_ordering',
    description: 'Online ordering offers: basket and dish discounts, buy X get Y, promo codes, limits, dates and times.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'loyalty',
    label:  'Loyalty',
    group:  'loyalty',
    description: 'The loyalty programme: points, stamp cards, rewards, where they earn and redeem, the web app and wallet cards.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'loyalty_members',
    label:  'Loyalty members',
    group:  'loyalty',
    description: 'The members list (names, emails, points, history): look up, edit, adjust points, give rewards, export and erase.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  // Gift vouchers (gift vouchers step V1, migration 327; docs/VOUCHERS.md 2,
  // 12): money and item vouchers, their designs and settings. View looks
  // vouchers up; Use also re-sends a voucher's email to the address on file
  // (from V5); Manage changes designs and settings and prints vouchers (which
  // shows their code). Issuing, adjusting, cancelling, freezing and
  // forgetting a person also need owner or admin (requireRole).
  {
    key:    'vouchers',
    label:  'Gift vouchers',
    group:  'vouchers',
    description: 'Gift vouchers: money and item vouchers sold on the website, at the till and from the office, spent at the till, the kiosk and online, their designs, settings, balances and history.',
    use: 'Look vouchers up and re-send a voucher\'s email to the address on file. Designs, settings, printing a voucher (which shows its code), extending one and changing its recipient need Manage; issuing, adjusting, cancelling and freezing also need owner or admin.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'none' },
  },
  {
    key:    'ai_assistant',
    label:  'Pepper (AI assistant)',
    group:  'pepper',
    description: 'Pepper, the staff AI assistant (Ask Pepper, the Pepper page, the phone app) and the staff MCP connector for AI apps. Pepper works across every area; each thing it reads or changes also needs that area\'s own permission.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'team',
    label:  'Logins',
    core:   true,
    description: 'Invite users, change roles, deactivate, password reset.',
    default: { owner: 'manage', admin: 'view', operator: 'none', viewer: 'none' },
  },
  {
    key:    'settings',
    label:  'Settings',
    core:   true,
    description: 'Theme, timeline defaults, status colours, and Your business: the group\'s legal name, privacy contact and newsletter sentence.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'nav_designer',
    label:  'Side menu',
    core:   true,
    description: 'Arrange the menu for everyone, and hide pages from a role.',
    default: { owner: 'manage', admin: 'none', operator: 'none', viewer: 'none' },
  },
  {
    key:    'dashboard',
    label:  'Overview',
    core:   true,
    description: 'Tile-based home page — quick access, stats, bookings, venues, H&S status.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'custom_dashboard',
    label:  'Dashboards',
    core:   true,
    description: 'Blank dashboards per venue, built from any widget (H&S, cash, rota, menus). Each widget still needs its own module to be seen.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'documentation',
    label:  'Help and developer notes',
    core:   true,
    description: 'Operator user guide and developer docs.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'issue_log',
    label:  'Reported problems',
    group:  'support',
    description: 'ITIL-style incident and problem tracking.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'feature_requests',
    label:  'Feature requests',
    group:  'support',
    description: 'Submit and upvote feature requests.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'changelog',
    label:  'Changelog',
    core:   true,
    description: 'Platform release notes and feature updates.',
    default: { owner: 'view', admin: 'view', operator: 'view', viewer: 'view' },
  },
  {
    key:    'purchasing',
    label:  'Purchasing',
    group:  'purchasing',
    description: 'Order from suppliers, send purchase orders and book deliveries in, and return goods to the supplier.',
    // Use (inventory phase 9b, migration 321): start a return to the supplier from a delivery. Since
    // 29 Nov 2026 (the owner's decision) Use also fills in orders and sends them for approval, and takes
    // back the person's own request; placing stays Purchasing approval, and sending purchase orders,
    // booking deliveries in and the rest of the purchase-order side stay Manage.
    use: 'Fill in orders and send them for approval, and return goods from a booked-in delivery. Sending purchase orders and booking deliveries in need Manage. Placing an order (Manage may place small ones when Purchasing settings give an amount), sending a return and recording its credit note need Purchasing approval.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'purchasing_setup',
    label:  'Purchasing setup',
    group:  'purchasing',
    description: 'Inventory items, suppliers, prices and order lists. View also shows prices when ordering.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'purchasing_approve',
    label:  'Purchasing approval',
    group:  'purchasing',
    description: 'Manage: change and place orders, change, split or cancel purchase orders, and send returns to the supplier and record their credit notes. People who can order but not approve send their orders for approval, or only those over the amount in Purchasing settings.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'none' },
  },
  // Recipes and costing (inventory phase 1, migration 299): recipes are a
  // kitchen's recipe book, readable without costs; a cost reveals what
  // suppliers charge, so costs need costing (docs/INVENTORY.md 10.1, D7).
  {
    key:    'recipes',
    label:  'Recipes',
    group:  'recipes',
    description: 'Recipes and prep recipes: what goes into each dish and batch, the method and the photo. View reads them (the kitchen\'s recipe book) without costs; Manage changes them.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'costing',
    label:  'Costing',
    group:  'recipes',
    description: 'What recipes cost at each venue\'s supplier prices, with the gaps and how each cost is worked out, menu margins, menu engineering and the dishes a supplier price rise took over their cost target. View shows costs; Manage sets cost targets, marks those price rises seen and saves scenarios, and with Menus manage pushes a scenario\'s prices into a menu\'s draft.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  // Stock (inventory phase 4a, migration 305): counts, the ledger and
  // adjustments, per venue (docs/INVENTORY.md 6, 10.1; D11: Use counts,
  // Manage approves). Values need Costing view as well: a value tells what
  // was paid for the stock.
  {
    key:    'stock',
    label:  'Stock',
    group:  'stock',
    description: 'Stock on hand at each venue, stock counts by storage area (full counts and key-item counts) with their approval, adjustments, waste (with the till\'s voids marked wasted), transfers between venues and each item\'s ledger. Values need Costing view as well.',
    use: 'Count stock, log waste (and undo it the same day), send stock to another venue and receive what was sent. Approving counts, adjusting stock, reversing past waste, and setting up storage areas, key-item lists, waste reasons and the stock settings need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'view' },
  },
  {
    key:    'pos_setup',
    label:  'Store tech',
    group:  'pos',
    description: 'The till (POS): tills and pairing, revenue centres, printers and routing, floor plan, courses, till roles and staff PINs, receipts.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'pos_reports',
    label:  'Till reports',
    group:  'pos',
    description: 'Till sales: X and Z reports, checks with their history, voids, discounts, refunds, offline conflicts, the print queue, filling the cash-up; kiosk reports (guests\' visits to the kiosks, played back).',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'remote_access',
    label:  'Remote access',
    group:  'pos',
    description: 'See and control the screens of the venue\'s Android tablets and Windows PCs from Store tech > Remote access, with a record of every session.',
    use: 'Connect to devices to see and control their screens. Linking, renaming and removing devices, and whether they ask first, need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'food_safety',
    label:  'Food safety logs',
    group:  'food_safety',
    description: 'SFBB temperature logs — fridge/freezer, delivery checks, hot/cold hold, cooking.',
    use: 'Log and correct readings, deliveries and corrective actions. Setting up fridges, check times, hold stations, cooking sessions and dishes, and deleting a reading, need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'checklists',
    label:  'Checklists',
    group:  'checklists',
    description: 'Recurring opening/closing/cleaning checklists — daily, weekly or monthly, fully operator-defined.',
    use: 'Tick checklists and write their notes. Making and changing the checklists themselves needs Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'hs_dashboard',
    label:  'H&S Dashboard',
    group:  'hs_dashboard',
    description: 'Customisable dashboards combining checklist and temperature-check widgets behind one date navigator.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'hs_action_log',
    label:  'H&S Action Log',
    group:  'hs_action_log',
    description: 'General facilities & compliance to-do list per venue — repairs, records, training, cleaning tasks with due dates and priority.',
    use: 'Add actions, change them and tick them off. Deleting an action and changing the categories need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
]

export const MODULE_KEYS = MODULES.map(m => m.key)

// The four built-in roles every tenant has (tenant_roles, is_builtin). They
// are stored with empty permissions; resolvePermission() then falls back to
// each module's default for the role's key, until an owner edits them.
export const BUILTIN_ROLES = [
  { key: 'owner',    label: 'Owner',    sort_order: 1, description: 'Full access to all enabled modules + can manage team and roles.' },
  { key: 'admin',    label: 'Admin',    sort_order: 2, description: 'Manages venues, rules, website, emails, schedule. Cannot manage team or roles.' },
  { key: 'operator', label: 'Operator', sort_order: 3, description: 'Front-of-house. Manages bookings, views the timeline, handles walk-ins.' },
  { key: 'viewer',   label: 'Viewer',   sort_order: 4, description: 'Read-only access to bookings and timeline.' },
]

/** Add any missing built-in roles for a tenant (new tenants, migration 160). */
export async function seedBuiltinRoles(tx, tenantId) {
  for (const r of BUILTIN_ROLES) {
    await tx`
      INSERT INTO tenant_roles (tenant_id, key, label, description, is_builtin, sort_order, permissions)
      VALUES (${tenantId}, ${r.key}, ${r.label}, ${r.description}, true, ${r.sort_order}, '{}'::jsonb)
      ON CONFLICT (tenant_id, key) DO NOTHING
    `
  }
}

// Access levels, lowest first. 'use' sits between view and manage: doing the
// everyday work (ticking a checklist, logging a temperature) without changing
// the setup. Only modules with a `use` line in MODULES offer it; on every other
// module a role is none, view or manage (levelsOf()).
export const PERMISSION_LEVELS = ['none', 'view', 'use', 'manage']
export const PERMISSION_RANK = Object.fromEntries(PERMISSION_LEVELS.map((l, i) => [l, i]))

// ── Module groups (for tenant master switches) ─────────────
//
// Each group has a key, a human label, a description, and the list
// of module keys that belong to it. Groups are the unit a tenant
// owner toggles; individual modules within a group enable/disable
// together.
//
// `core: true` modules have no group (no master switch).

export const MODULE_GROUPS = [
  {
    key:    'bookings',
    label:  'Bookings',
    description: 'Reservations, table management, schedule, rules — the core product.',
    moduleKeys: ['bookings', 'venues', 'tables', 'schedule', 'rules', 'customers', 'widget_test', 'test_data'],
  },
  {
    key:    'email_templates',
    label:  'Guest emails',
    description: 'Every email guests get: designs, the look, the sender and what was sent',
    moduleKeys: ['email_templates'],
  },
  {
    key:    'website',
    label:  'Website CMS',
    description: 'Per-venue marketing sites, brand defaults, theme manager.',
    moduleKeys: ['website'],
  },
  {
    key:    'menus',
    label:  'Menus',
    description: 'Structured menu manager — sections, dishes, variants, dietary tags, printable PDFs.',
    moduleKeys: ['menus', 'allergens'],
  },
  {
    key:    'screens',
    label:  'Menu screens',
    description: 'Digital menu boards in the restaurant, showing live menu prices and sold out dishes.',
    moduleKeys: ['screens'],
  },
  {
    key:    'local_info',
    label:  'Local info',
    description: 'Weather, traffic, events and incidents around each venue, captured on a schedule.',
    moduleKeys: ['local_info'],
  },
  {
    key:    'reports',
    label:  'Reports',
    description: 'The report builder: reports over the till, online orders and bookings, run as the person looking at them.',
    moduleKeys: ['reports'],
  },
  {
    key:    'cash_recon',
    label:  'Cash-up',
    description: 'Daily close-out, weekly grid, service-charge sources.',
    moduleKeys: ['cash_recon', 'cash_dashboard'],
  },
  {
    key:    'forecast',
    label:  'Sales forecast',
    description: 'Each venue\'s sales forecast by week, beside last year and actual sales.',
    moduleKeys: ['forecast'],
  },
  {
    key:    'staff',
    label:  'Staff & rota',
    description: 'Staff list, roles, weekly rota, pay and tip sharing.',
    moduleKeys: ['staff', 'rota', 'rota_pay', 'rota_tips', 'rota_dashboard'],
  },
  {
    key:    'web_ordering',
    label:  'Online ordering',
    description: 'Collection orders from the website, with payment through a payment gateway or at the counter.',
    moduleKeys: ['web_orders', 'web_ordering_setup', 'promotions'],
  },
  {
    key:    'loyalty',
    label:  'Loyalty',
    description: 'Points, stamp cards and rewards on the tills, kiosks and online ordering, a loyalty web app and wallet cards.',
    moduleKeys: ['loyalty', 'loyalty_members'],
  },
  {
    key:    'vouchers',
    label:  'Gift vouchers',
    description: 'Money and item gift vouchers, digital and printed: sold on the website, at the till and from the office, spent at the till, the kiosk and online.',
    moduleKeys: ['vouchers'],
  },
  {
    key:    'pepper',
    label:  'Pepper (AI assistant)',
    description: 'The staff AI assistant and the staff connector for AI apps, across every area the person can use.',
    moduleKeys: ['ai_assistant'],
  },
  {
    key:    'support',
    label:  'Support & roadmap',
    description: 'Issue tracking, feature requests, and changelog.',
    moduleKeys: ['issue_log', 'feature_requests'],
  },
  {
    key:    'purchasing',
    label:  'Purchasing',
    description: 'Inventory, suppliers, order lists and purchase orders.',
    moduleKeys: ['purchasing', 'purchasing_setup', 'purchasing_approve'],
  },
  {
    key:    'recipes',
    label:  'Recipes and costing',
    description: 'Recipes and prep recipes, costed at each venue\'s supplier prices.',
    moduleKeys: ['recipes', 'costing'],
  },
  {
    key:    'stock',
    label:  'Stock',
    description: 'Stock on hand, stock counts by storage area with their approval, adjustments, waste, transfers between venues and the ledger.',
    moduleKeys: ['stock'],
  },
  {
    key:    'pos',
    label:  'Till (POS)',
    description: 'Table and counter service on tablets, working offline: orders to the kitchen, bills, payments, X / Z reports into Cash-up.',
    moduleKeys: ['pos_setup', 'pos_reports', 'remote_access'],
  },
  {
    key:    'food_safety',
    label:  'Food safety',
    description: 'SFBB temperature and delivery logs per venue.',
    moduleKeys: ['food_safety'],
  },
  {
    key:    'checklists',
    label:  'Checklists',
    description: 'Recurring opening/closing/cleaning checklists per venue.',
    moduleKeys: ['checklists'],
  },
  {
    key:    'hs_dashboard',
    label:  'H&S Dashboard',
    description: 'Customisable checklist + temperature-check dashboards per venue.',
    moduleKeys: ['hs_dashboard'],
  },
  {
    key:    'hs_action_log',
    label:  'H&S Action Log',
    description: 'Repairs, records, training and cleaning tasks per venue.',
    moduleKeys: ['hs_action_log'],
  },
]

const MODULE_BY_KEY = Object.fromEntries(MODULES.map(m => [m.key, m]))

/**
 * Resolve the effective permission level for a module.
 * Explicit JSONB entry wins; otherwise falls back to the module registry default
 * for the given built-in role key. Returns 'none' if nothing matches.
 */
export function resolvePermission(moduleKey, permissions, roleKey) {
  const explicit = permissions?.[moduleKey]
  // A 'use' stored for a module that doesn't offer it (the access routes
  // refuse that) counts as view, never as more.
  if (explicit === 'use' && !MODULE_BY_KEY[moduleKey]?.use) return 'view'
  if (explicit !== undefined && explicit !== null) return explicit
  return MODULE_BY_KEY[moduleKey]?.default?.[roleKey] ?? 'none'
}

/** Look up the group a module belongs to. Returns null for core modules. */
export function groupOf(moduleKey) {
  for (const g of MODULE_GROUPS) {
    if (g.moduleKeys.includes(moduleKey)) return g.key
  }
  return null
}

/** Whether a level is at least another: 'use' passes a 'view' check, 'manage' a 'use' one. */
export function permissionAtLeast(actual, required) {
  return (PERMISSION_RANK[actual ?? 'none'] ?? 0) >= (PERMISSION_RANK[required ?? 'none'] ?? 0)
}

/** The levels a role can have on a module: none, view and manage, plus use where the module offers it. */
export function levelsOf(moduleKey) {
  return MODULE_BY_KEY[moduleKey]?.use ? PERMISSION_LEVELS : PERMISSION_LEVELS.filter(l => l !== 'use')
}

/** The level that does a module's everyday work: 'use' where the module offers it, else 'manage'. */
export function workLevel(moduleKey) {
  return MODULE_BY_KEY[moduleKey]?.use ? 'use' : 'manage'
}
