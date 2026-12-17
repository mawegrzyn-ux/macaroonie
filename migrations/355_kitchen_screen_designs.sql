-- 355_kitchen_screen_designs.sql
--
-- Kitchen screen designs (KDS designer plan wave 1, step K2; 17 Dec 2026):
-- how tickets look on the kitchen screens, made in Store tech > Kitchen
-- screens > Screen designs.
--
--   kds_designs  the group's designs. look is the design as
--                normaliseKitchenLook() keeps it (shared/pos/kitchenLook.js):
--                the ticket colours (the 16 state colours, dish names by menu
--                section name), the ticket top and body switches, course
--                bands and the order type edge. One design is the default
--                (is_default, at most one per tenant): a kitchen screen with
--                no design of its own picked (pos_devices.settings
--                kds_design_id), or a pick of a design gone since, shows it.
--                With no design at all the screens show the Standard look.
--                version goes up by one on every save: a save sent with an
--                older version is refused as stale. updated_by is the email
--                of whoever saved last.
--
-- No seed: the first design a group makes becomes its default. The venue's
-- own ticket colours (pos_settings.kds_colours) are dropped by migration 356.
-- The table has tenant_id with row-level security enabled and forced and the
-- standard policy. Runs again safely.

CREATE TABLE IF NOT EXISTS kds_designs (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  look        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  is_default  boolean     NOT NULL DEFAULT false,
  version     integer     NOT NULL DEFAULT 1,
  updated_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kds_designs_name ON kds_designs (tenant_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS kds_designs_one_default ON kds_designs (tenant_id) WHERE is_default;

ALTER TABLE kds_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE kds_designs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON kds_designs;
CREATE POLICY tenant_isolation ON kds_designs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
