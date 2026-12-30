-- 440_display_customer_displays.sql
--
-- Customer displays (30 Dec 2026, docs/CUSTOMER_DISPLAY.md): a screen that faces
-- the guest, on its own or linked to a till or a kiosk.
--
--   pos_devices.kind    'display'. settings: display_design_id (none: the group's
--                       first design), source_id (the till or kiosk it follows)
--   display_designs     the group's designs: size, grid, four pages, questions
--                       (shared/customerDisplay.js normaliseDisplay())
--   display_now         what each till or kiosk with a display shows its guest
--                       now, one row each, written over; and what staff asked for
--   display_entries     what guests entered. Never an email address: one for a
--                       receipt is used and forgotten (pos_receipts), one for the
--                       newsletter is on the customer. A signature goes after 90
--                       days, the rest after 400 (ENTRY_KEEP_DAYS)

ALTER TABLE pos_devices DROP CONSTRAINT IF EXISTS pos_devices_kind_check;
ALTER TABLE pos_devices ADD CONSTRAINT pos_devices_kind_check CHECK (kind IN ('terminal', 'hub', 'kds', 'kiosk', 'display'));
ALTER TABLE pos_pairings DROP CONSTRAINT IF EXISTS pos_pairings_app_check;
ALTER TABLE pos_pairings ADD CONSTRAINT pos_pairings_app_check CHECK (app IN ('terminal', 'kds', 'kiosk', 'hub', 'display'));

CREATE TABLE display_designs (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  design      jsonb       NOT NULL CHECK (jsonb_typeof(design) = 'object'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
CREATE INDEX display_designs_tenant ON display_designs (tenant_id, created_at);
ALTER TABLE display_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE display_designs FORCE ROW LEVEL SECURITY;
CREATE POLICY display_designs_tenant ON display_designs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('display_designs', 'shared');

CREATE TABLE display_now (
  source_id   uuid        PRIMARY KEY REFERENCES pos_devices(id) ON DELETE CASCADE,
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  -- The check on the till or kiosk (its id is made there, so it may not have reached pos_checks yet).
  check_id    text,
  view        jsonb       NOT NULL DEFAULT '{"stage": "idle"}'::jsonb,
  -- Its own count, so a view that arrives late never goes over a newer one.
  n           bigint      NOT NULL DEFAULT 0,
  shown_at    timestamptz NOT NULL DEFAULT now(),
  -- What staff asked the guest for: { id, kind, check_id, question, answers, state: waiting | done | declined, entry_id }.
  ask         jsonb
);
CREATE INDEX display_now_tenant ON display_now (tenant_id, venue_id);
ALTER TABLE display_now ENABLE ROW LEVEL SECURITY;
ALTER TABLE display_now FORCE ROW LEVEL SECURITY;
CREATE POLICY display_now_tenant ON display_now
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('display_now', 'venue');
SELECT practice_policy('display_now');

CREATE TABLE display_entries (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id     uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  -- The display it was entered on, and the till or kiosk it was linked to.
  display_id   uuid        REFERENCES pos_devices(id) ON DELETE SET NULL,
  source_id    uuid        REFERENCES pos_devices(id) ON DELETE SET NULL,
  check_id     text,
  kind         text        NOT NULL CHECK (kind IN ('receipt', 'newsletter', 'signature', 'answer')),
  -- signature: { strokes }; answer: { question, answer }; newsletter: { agreed: the words }; receipt: {}.
  value        jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(value) = 'object'),
  -- Who joined the newsletter.
  customer_id  uuid        REFERENCES customers(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX display_entries_check ON display_entries (tenant_id, check_id) WHERE check_id IS NOT NULL;
CREATE INDEX display_entries_customer ON display_entries (tenant_id, customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX display_entries_age ON display_entries (created_at);
ALTER TABLE display_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE display_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY display_entries_tenant ON display_entries
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('display_entries', 'venue');
SELECT practice_policy('display_entries');

-- Two pages in the menus groups already have, after the kiosks' (new groups: shared/nav/display.js).
DO $$
DECLARE
  l record;
BEGIN
  FOR l IN
    SELECT * FROM (VALUES
      (1, '/pos/displays',        'Customer displays',         'MonitorCheck', '/pos/kiosk-designs', '/pos/tills'),
      (2, '/pos/display-designs', 'Customer display designer', 'PanelTop',     '/pos/displays',      '/pos/tills')
    ) AS t(ord, route, label, icon, anchor, fallback)
    ORDER BY ord
  LOOP
    WITH a AS (
      SELECT DISTINCT ON (n.tenant_id) n.id, n.tenant_id, n.parent_id, n.sort_order, n.hidden_role_ids
        FROM nav_items n
       WHERE n.route IN (l.anchor, l.fallback)
         AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = n.tenant_id AND x.route = l.route)
       ORDER BY n.tenant_id, (n.route = l.anchor) DESC, n.created_at, n.sort_order, n.id
    ), room AS (
      UPDATE nav_items n SET sort_order = n.sort_order + 1
        FROM a
       WHERE n.tenant_id = a.tenant_id
         AND n.parent_id IS NOT DISTINCT FROM a.parent_id
         AND n.sort_order > a.sort_order
      RETURNING n.id
    )
    INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
    SELECT a.tenant_id, a.parent_id, 'link', l.label, l.icon, l.route, 'pos_setup', a.sort_order + 1, a.hidden_role_ids
      FROM a;
  END LOOP;
END $$;
