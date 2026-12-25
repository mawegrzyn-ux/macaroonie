-- 412_scene_plans.sql
--
-- The live restaurant, step 1 (25 Dec 2026, docs/RESTAURANT_SCENE.md section
-- 7): a venue's floor plan, which device is which thing on it, and the page's
-- link in every group's saved menu.

-- One floor plan a venue, as checkPlan() (shared/scene/plan.js) passed it.
-- No row: the page draws the made-up sample. `version` is a new one at every
-- save, so an open page knows to fetch the plan again.
CREATE TABLE scene_plans (
  venue_id    uuid        PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan        jsonb       NOT NULL CHECK (jsonb_typeof(plan) = 'object'),
  version     uuid        NOT NULL DEFAULT gen_random_uuid(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
CREATE INDEX scene_plans_tenant ON scene_plans (tenant_id);
ALTER TABLE scene_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_plans_tenant ON scene_plans
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

-- A till, kiosk or kitchen screen (pos_devices) or a menu screen (screens) at
-- its place on the plan. `place` is the thing's id on the plan, with ':n' for
-- one of a row of menu screens (placesOf(), shared/scene/places.js). A device
-- has one place. Removing the plan, or deleting the device, removes the link;
-- one that was switched off or moved to another venue keeps its row, which
-- nothing reads until it is back.
CREATE TABLE scene_links (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        NOT NULL REFERENCES scene_plans(venue_id) ON DELETE CASCADE,
  place       text        NOT NULL CHECK (length(place) BETWEEN 1 AND 100),
  device_id   uuid        UNIQUE REFERENCES pos_devices(id) ON DELETE CASCADE,
  screen_id   uuid        UNIQUE REFERENCES screens(id) ON DELETE CASCADE,
  UNIQUE (venue_id, place),
  CHECK (num_nonnulls(device_id, screen_id) = 1)
);
CREATE INDEX scene_links_tenant ON scene_links (tenant_id);
ALTER TABLE scene_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_links FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_links_tenant ON scene_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

-- The menu link, straight after Device status (/pos/board), else after Tills;
-- the links after it move down one. Skipped where it is already there or a
-- menu has neither. New groups and Reset to defaults take it from
-- shared/nav/scene.js. The pos_setup module decides who sees it.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order
    FROM nav_items n
   WHERE n.route IN ('/pos/board', '/pos/tills')
   ORDER BY n.tenant_id, (n.route = '/pos/board') DESC, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1
    FROM anchors a
   WHERE n.tenant_id = a.tenant_id
     AND n.parent_id IS NOT DISTINCT FROM a.parent_id
     AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/live-restaurant')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Live restaurant', 'Store', '/live-restaurant', 'pos_setup', a.sort_order + 1, '{}'::uuid[]
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/live-restaurant');
