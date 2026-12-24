-- Two more plainer names in the standard menu (docs/OFFICE_UI.md 8; the first
-- ones are migration 403): Purchasing is Supplier orders, Inventory is Items and
-- prices. New groups and Reset to defaults take them from shared/nav/purchasing.js.
-- A saved menu's link takes the new name only where it still has the one the
-- standard menu gave it: a name a group typed itself stays. A second run changes
-- nothing.
UPDATE nav_items n
   SET label = v.now_named, updated_at = now()
  FROM (VALUES
    ('/purchasing', 'Purchasing', 'Supplier orders'),
    ('/inventory', 'Inventory', 'Items and prices')
  ) AS v(route, was, now_named)
 WHERE n.kind = 'link' AND n.route = v.route AND n.label = v.was;
