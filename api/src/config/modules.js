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
    description: 'The Timeline and the list of bookings: taking, moving and seating them.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'venues',
    label:  'Venues',
    group:  'bookings',
    description: 'Your venues and their sections.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'tables',
    label:  'Tables',
    group:  'bookings',
    description: 'Tables, which ones join together and which never do.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'schedule',
    label:  'Booking hours',
    group:  'bookings',
    description: 'When guests can book, how many at a time, and days that are different.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'rules',
    label:  'Booking rules',
    group:  'bookings',
    description: 'How far ahead guests book, party sizes, deposits and how tables are picked.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'customers',
    label:  'Customers',
    group:  'bookings',
    description: 'Your guests: their details and visits, and removing someone for good.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'widget_test',
    label:  'Try the booking widget',
    group:  'bookings',
    description: 'Book as a guest would, to see what they see.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'test_data',
    label:  'Test data',
    group:  'bookings',
    description: 'Made-up bookings, till sales and food safety records, deleting them again, and bringing in old records.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'website',
    label:  'Website',
    group:  'website',
    description: 'Your website, its pages, brand, pictures and reviews.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'menus',
    label:  'Menus',
    group:  'menus',
    description: 'Menus, dishes, options, allergens, prices and printed menus.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'allergens',
    label:  'Allergy check',
    group:  'menus',
    description: 'Which dishes have an allergen in them, or don\'t. Looking only: a dish\'s allergens are set in Menus.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'screens',
    label:  'Digital signage',
    group:  'screens',
    description: 'The screens on your walls: menus, offers, notices and order numbers, and when they show.',
    use: 'Show a message on the screens, take it off, and change which board or playlist a screen shows. Adding and setting up screens, and changing boards and playlists, need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'local_info',
    label:  'Local info',
    group:  'local_info',
    description: 'What is happening around each venue: weather, traffic and events.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'reports',
    label:  'Reports',
    group:  'reports',
    description: 'Reports on anything the person may see, with files to download.',
    use: 'Build and save your own reports, and export them. Sharing a report with roles and offering one to the team as a starter need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'email_templates',
    label:  'Guest emails',
    group:  'email_templates',
    description: 'Every email guests get: how it looks, who it is from and what was sent.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'texts',
    label:  'Texts',
    group:  'texts',
    description: 'Text messages to guests about their bookings: what was sent, to which numbers, the words and the account.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'cash_recon',
    label:  'Cash-up',
    group:  'cash_recon',
    description: 'The day\'s takings, week by week, the service charge and each person\'s pay.',
    use: 'Fill in days and send them in, add expenses and receipts, fill a day from the till, Loyverse or GloriaFood, and record the wages paid. The settings (sources, channels, categories, staff) and setting a wage list as the default need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'none' },
  },
  {
    key:    'cash_dashboard',
    label:  'Cash dashboard',
    group:  'cash_recon',
    description: 'Takings, balances, wages paid and petty cash on one screen.',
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
    description: 'What each venue should sell each week, beside last year and what it sold. It also needs View of the sales it shows.',
    use: 'Enter and change the venue\'s forecast, make and take Pepper\'s figures, and ask Pepper about them, which uses the group\'s AI allowance. The forecast level, parts of the day and day marks need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'none' },
  },
  {
    key:    'staff',
    label:  'Staff & rota setup',
    group:  'staff',
    description: 'Staff, job roles and pay rates, and how the rota is set up.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'rota',
    label:  'Rota',
    group:  'staff',
    description: 'Who works when.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'rota_pay',
    label:  'Rota pay',
    group:  'staff',
    description: 'Hours and pay for the week, worked out from the rota.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'rota_tips',
    label:  'Rota tips',
    group:  'staff',
    description: 'The week\'s tips and who gets what.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'rota_dashboard',
    label:  'Rota dashboard',
    group:  'staff',
    description: 'The week, who is on, pay and tips on one screen.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'web_orders',
    label:  'Online orders',
    group:  'web_ordering',
    description: 'Orders from your website: accepting, getting them ready, refunding, and pausing.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'web_ordering_setup',
    label:  'Online ordering setup',
    group:  'web_ordering',
    description: 'When and how guests can order online: hours, menus, payment and tips.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'promotions',
    label:  'Promotions',
    group:  'web_ordering',
    description: 'Offers and codes for online orders.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'loyalty',
    label:  'Loyalty',
    group:  'loyalty',
    description: 'Points, stamp cards and rewards, and where guests earn and spend them.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'loyalty_members',
    label:  'Loyalty members',
    group:  'loyalty',
    description: 'The people who joined: their names, emails, points and history.',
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
    description: 'Gift vouchers: selling them, their designs, what is left on each and what was spent.',
    use: 'Look vouchers up and re-send a voucher\'s email to the address on file. Designs, settings, printing a voucher (which shows its code), extending one and changing its recipient need Manage; issuing, adjusting, cancelling and freezing also need owner or admin.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'none' },
  },
  {
    key:    'ai_assistant',
    label:  'Pepper',
    group:  'pepper',
    description: 'Asking Pepper. What Pepper reads or changes for someone needs that area\'s own level too.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'guest_chats',
    label:  'Guest chats',
    group:  'pepper',
    description: 'What guests write to your WhatsApp number and what the assistant answers. Shows their names and numbers.',
    use: 'Stop the assistant on a number, and mark a chat as dealt with. Connecting a number needs Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'none' },
  },
  {
    key:    'team',
    label:  'Logins',
    core:   true,
    description: 'Who can sign in, and what each role can do. Only owners and admins can see the logins, and only an owner changes anything here, whatever is set.',
    default: { owner: 'manage', admin: 'view', operator: 'none', viewer: 'none' },
  },
  {
    key:    'settings',
    label:  'Settings',
    core:   true,
    description: 'The business behind your brand, the office\'s look, your own fields, rules and shared devices.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'nav_designer',
    label:  'Side menu',
    core:   true,
    description: 'What is in the menu for everyone, and what each role sees.',
    default: { owner: 'manage', admin: 'none', operator: 'none', viewer: 'none' },
  },
  {
    key:    'dashboard',
    label:  'Overview',
    core:   true,
    description: 'Tiles with the day\'s bookings and figures, your venues and your pins.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'custom_dashboard',
    label:  'Dashboards',
    core:   true,
    description: 'Screens you put together from any area. Each piece still needs its own area.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'documentation',
    label:  'Help and developer notes',
    core:   true,
    description: 'Help, and notes for developers.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'view' },
  },
  {
    key:    'issue_log',
    label:  'Reported problems',
    group:  'support',
    description: 'Telling us something is wrong, and following it.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'feature_requests',
    label:  'Feature requests',
    group:  'support',
    description: 'Asking for something new, and backing what others asked for.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'changelog',
    label:  'What\'s new',
    core:   true,
    description: 'What changed in the app, and when.',
    default: { owner: 'view', admin: 'view', operator: 'view', viewer: 'view' },
  },
  {
    key:    'purchasing',
    label:  'Supplier orders',
    group:  'purchasing',
    description: 'Ordering from suppliers, booking deliveries in and sending goods back.',
    // Use (inventory phase 9b, migration 321): start a return to the supplier from a delivery. Since
    // 29 Nov 2026 (the owner's decision) Use also fills in orders and sends them for approval, and takes
    // back the person's own request; since 26 Dec 2026 it marks a supplier price out of stock too. Placing stays Order approval, and sending purchase orders,
    // booking deliveries in and the rest of the purchase-order side stay Manage.
    use: 'Fill in orders and send them for approval, say when a supplier is out of a product, and return goods from a booked-in delivery. Sending orders to suppliers and booking deliveries in need Manage. Placing an order (Manage may place small ones when Supplier orders settings give an amount), sending a return and recording its credit note need Order approval.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'purchasing_setup',
    label:  'Supplier orders setup',
    group:  'purchasing',
    description: 'Items and prices, suppliers and order lists. View also shows prices when ordering.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'purchasing_approve',
    label:  'Order approval',
    group:  'purchasing',
    description: 'Manage: change orders waiting for approval and place them, change, split or cancel orders already placed, and send returns to the supplier and record their credit notes. People who can order but not approve send their orders for approval, or only those over the amount in Supplier orders settings.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'none' },
  },
  // Recipes and costing (inventory phase 1, migration 299): recipes are a
  // kitchen's recipe book, readable without costs; a cost reveals what
  // suppliers charge, so costs need costing (docs/INVENTORY.md 10.1, D7).
  {
    key:    'recipes',
    label:  'Recipes',
    group:  'recipes',
    description: 'What goes into each dish, how it is made and its photo. View is the kitchen\'s recipe book, without costs.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'costing',
    label:  'Costing',
    group:  'recipes',
    description: 'What each dish costs and makes, and the ones a supplier\'s price rise pushed over target.',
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
    description: 'How much there is, counts, waste and moving stock between venues. Values need View on Costing too.',
    use: 'Count stock, log waste (and undo it the same day), send stock to another venue and receive what was sent. Approving counts, adjusting stock, reversing past waste, and setting up storage areas, key-item lists, waste reasons and the stock settings need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'use', viewer: 'view' },
  },
  {
    key:    'pos_setup',
    label:  'Store tech',
    group:  'pos',
    description: 'Tills, kiosks, kitchen screens, printers, card machines and the PINs people use.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'pos_reports',
    label:  'Till reports',
    group:  'pos',
    description: 'What the tills and kiosks took: checks, refunds, discounts and the end of day.',
    default: { owner: 'manage', admin: 'manage', operator: 'view', viewer: 'none' },
  },
  {
    key:    'remote_access',
    label:  'Remote access',
    group:  'pos',
    description: 'Seeing and using a venue\'s tablets and PCs from here, with a record of each time.',
    use: 'Connect to devices to see and control their screens. Linking, renaming and removing devices, and whether they ask first, need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'none', viewer: 'none' },
  },
  {
    key:    'food_safety',
    label:  'Food safety',
    group:  'food_safety',
    description: 'Fridge and freezer, delivery, hot and cold hold, and cooking checks.',
    use: 'Log and correct readings, deliveries and corrective actions. Setting up fridges, check times, hold stations, cooking sessions and dishes, and deleting a reading, need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'checklists',
    label:  'Checklists',
    group:  'checklists',
    description: 'Opening, closing and cleaning lists.',
    use: 'Tick checklists and write their notes. Making and changing the checklists themselves needs Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'hs_dashboard',
    label:  'H&S dashboard',
    group:  'hs_dashboard',
    description: 'Checklists and temperature checks on one screen.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
  {
    key:    'hs_action_log',
    label:  'Action log',
    group:  'hs_action_log',
    description: 'Repairs, records and training to see to, with a day to do them by.',
    use: 'Add actions, change them and tick them off. Deleting an action and changing the categories need Manage.',
    default: { owner: 'manage', admin: 'manage', operator: 'manage', viewer: 'view' },
  },
]

export const MODULE_KEYS = MODULES.map(m => m.key)

// The four built-in roles every tenant has (tenant_roles, is_builtin). They
// are stored with empty permissions; resolvePermission() then falls back to
// each module's default for the role's key, until an owner edits them.
export const BUILTIN_ROLES = [
  { key: 'owner',    label: 'Owner',    sort_order: 1, description: 'Runs the business. The only one who invites people, changes roles and switches areas on or off.' },
  { key: 'admin',    label: 'Admin',    sort_order: 2, description: 'Runs the office: venues, menus, the website, emails and money.' },
  { key: 'operator', label: 'Operator', sort_order: 3, description: 'Runs the day: bookings, walk-ins, checks and the cash-up.' },
  { key: 'viewer',   label: 'Viewer',   sort_order: 4, description: 'Looks things up and changes nothing.' },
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
    description: 'The Timeline, bookings, customers, tables, hours and rules.',
    moduleKeys: ['bookings', 'venues', 'tables', 'schedule', 'rules', 'customers', 'widget_test', 'test_data'],
  },
  {
    key:    'email_templates',
    label:  'Guest emails',
    description: 'Every email guests get.',
    moduleKeys: ['email_templates'],
  },
  {
    key:    'texts',
    label:  'Texts',
    description: 'Text messages to guests about their bookings.',
    moduleKeys: ['texts'],
  },
  {
    key:    'website',
    label:  'Website',
    description: 'Your website, brand, pictures and reviews.',
    moduleKeys: ['website'],
  },
  {
    key:    'menus',
    label:  'Menus',
    description: 'Menus, dishes, options, allergens and printed menus.',
    moduleKeys: ['menus', 'allergens'],
  },
  {
    key:    'screens',
    label:  'Digital signage',
    description: 'The screens on your walls and what they show.',
    moduleKeys: ['screens'],
  },
  {
    key:    'local_info',
    label:  'Local info',
    description: 'Weather, traffic and events around each venue.',
    moduleKeys: ['local_info'],
  },
  {
    key:    'reports',
    label:  'Reports',
    description: 'Reports on anything the person may see.',
    moduleKeys: ['reports'],
  },
  {
    key:    'cash_recon',
    label:  'Cash-up',
    description: 'The day\'s takings, week by week, the service charge and each person\'s pay.',
    moduleKeys: ['cash_recon', 'cash_dashboard'],
  },
  {
    key:    'forecast',
    label:  'Sales forecast',
    description: 'What each venue should sell each week.',
    moduleKeys: ['forecast'],
  },
  {
    key:    'staff',
    label:  'Staff & rota',
    description: 'Staff, the rota, pay and tips.',
    moduleKeys: ['staff', 'rota', 'rota_pay', 'rota_tips', 'rota_dashboard'],
  },
  {
    key:    'web_ordering',
    label:  'Online ordering',
    description: 'Orders for collection and delivery from your website.',
    moduleKeys: ['web_orders', 'web_ordering_setup', 'promotions'],
  },
  {
    key:    'loyalty',
    label:  'Loyalty',
    description: 'Points, stamp cards and rewards.',
    moduleKeys: ['loyalty', 'loyalty_members'],
  },
  {
    key:    'vouchers',
    label:  'Gift vouchers',
    description: 'Gift vouchers, printed and by email.',
    moduleKeys: ['vouchers'],
  },
  {
    key:    'pepper',
    label:  'Pepper',
    description: 'The assistant that answers and does things for your team, and the one that answers guests on WhatsApp.',
    moduleKeys: ['ai_assistant', 'guest_chats'],
  },
  {
    key:    'support',
    label:  'Problems and ideas',
    description: 'Reporting a problem and asking for something new.',
    moduleKeys: ['issue_log', 'feature_requests'],
  },
  {
    key:    'purchasing',
    label:  'Supplier orders',
    description: 'Orders to suppliers, what you buy from them and what it costs.',
    moduleKeys: ['purchasing', 'purchasing_setup', 'purchasing_approve'],
  },
  {
    key:    'recipes',
    label:  'Recipes and costing',
    description: 'What goes into each dish and what it costs.',
    moduleKeys: ['recipes', 'costing'],
  },
  {
    key:    'stock',
    label:  'Stock',
    description: 'How much there is, counts, waste and moving it between venues.',
    moduleKeys: ['stock'],
  },
  {
    key:    'pos',
    label:  'Tills, kiosks and kitchen',
    description: 'Tills, self-order kiosks, kitchen screens and what they took.',
    moduleKeys: ['pos_setup', 'pos_reports', 'remote_access'],
  },
  {
    key:    'food_safety',
    label:  'Food safety',
    description: 'Temperature, delivery and cooking checks.',
    moduleKeys: ['food_safety'],
  },
  {
    key:    'checklists',
    label:  'Checklists',
    description: 'Opening, closing and cleaning lists.',
    moduleKeys: ['checklists'],
  },
  {
    key:    'hs_dashboard',
    label:  'H&S dashboard',
    description: 'Checklists and temperature checks on one screen.',
    moduleKeys: ['hs_dashboard'],
  },
  {
    key:    'hs_action_log',
    label:  'Action log',
    description: 'Repairs, records and training to see to.',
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
