-- Plainer names in the standard menu (the owner's yes, 23 Dec 2026;
-- docs/OFFICE_UI.md 8). New groups and Reset to defaults take them from
-- shared/nav/*.js. A saved menu's link takes the new name only where it still
-- has a name the standard menu or the page list gave it: a name a group typed
-- itself stays. A second run changes nothing.
UPDATE nav_items n
   SET label = v.now_named, updated_at = now()
  FROM (VALUES
    ('/cash-recon', 'Cash recon', 'Cash-up'),
    ('/cash-recon', 'Cash Recon', 'Cash-up'),
    ('/pos/recon', 'Cash Recon link', 'Till to cash-up'),
    ('/integrations', 'Integrations', 'Sales imports'),
    ('/pos/kiosk-analytics', 'Kiosk analytics', 'Kiosk reports'),
    ('/schedule', 'Schedule', 'Booking hours'),
    ('/orders/settings', 'Ordering setup', 'Online ordering setup'),
    ('/website/reservations-widget', 'Reservations widget', 'Booking widget'),
    ('/widget-test', 'Widget test', 'Try the booking widget'),
    ('/allergens', 'Allergens', 'Allergy check'),
    ('/menus/dietary-tags', 'Allergens & dietary', 'Allergen and diet tags'),
    ('/menus/dietary-tags', 'Dietary tags', 'Allergen and diet tags'),
    ('/menus/dietary-tags', 'Menu allergens & dietary tags', 'Allergen and diet tags'),
    ('/menus/allergens', 'Allergen matrix', 'Allergens by dish'),
    ('/menus/variant-groups', 'Variant groups', 'Dish options'),
    ('/menus/variant-groups', 'Menu variant groups', 'Dish options'),
    ('/email-monitoring', 'Monitor', 'Emails sent'),
    ('/email-monitoring', 'Email monitor', 'Emails sent'),
    ('/pos/board', 'Tech board', 'Device status'),
    ('/pos/printing', 'Printing', 'What prints where'),
    ('/pos/staff', 'Staff and PINs', 'Till staff and PINs'),
    ('/staff/roles', 'Roles', 'Job roles'),
    ('/team', 'Team', 'Logins'),
    ('/access', 'Access', 'Roles and access'),
    ('/nav-designer', 'Navigation', 'Side menu'),
    ('/legacy-import', 'Legacy import', 'Import old records'),
    ('/docs', 'Documentation', 'Developer notes'),
    ('/issues', 'Issues', 'Report a problem')
  ) AS v(route, was, now_named)
 WHERE n.kind = 'link' AND n.route = v.route AND n.label = v.was;
