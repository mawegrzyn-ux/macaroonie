-- 352_forecast_menu.sql
--
-- The sales forecast, step F2 (16 Dec 2026): the Forecast page (/forecast,
-- module forecast; admin/src/pages/Forecast.jsx) in every group's saved
-- menu. New groups and Reset to defaults take it from shared/nav/forecast.js.
--
-- The link goes straight after Till reports (/pos/reports), else after Cash
-- recon (/cash-recon) where a menu has no Till reports link; the links after
-- it move down one. It starts with no roles hidden: the forecast module
-- decides who sees it. Skipped where the link is already there or no anchor
-- is. A second run changes nothing.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order
    FROM nav_items n
   WHERE n.route IN ('/pos/reports', '/cash-recon')
   ORDER BY n.tenant_id, (n.route = '/pos/reports') DESC, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1
    FROM anchors a
   WHERE n.tenant_id = a.tenant_id
     AND n.parent_id IS NOT DISTINCT FROM a.parent_id
     AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/forecast')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Forecast', 'TrendingUp', '/forecast', 'forecast', a.sort_order + 1, '{}'::uuid[]
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/forecast');
