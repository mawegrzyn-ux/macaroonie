-- 397_kiosk_playback_copies.sql
--
-- A guest's visit to a kiosk (kiosk_sessions, migration 208) played back
-- with the design and the menu as the guest saw them (23 Dec 2026).
--
--   kiosk_design_versions
--               a copy of a kiosk design each time its name or settings
--               change (one per change, never one per visit), made by a
--               trigger on kiosk_designs so that no way of changing one (a
--               route, a migration, an undo to come) can miss it. A design's
--               newest copy is the design as it is now. design_id goes null
--               when the design is deleted: its visits still play back.
--               Kept while it is its design's newest or a visit that can be
--               played back used it, and otherwise for 400 days after the
--               design moved on from it (services/kioskJourneySvc.js
--               cleanUpJourneys()). A later migration that changes the shape
--               of kiosk_designs.settings changes these copies the same way,
--               as one that changes a menu's shape does menu_releases'.
--   kiosk_designs.updated_by
--               who saved it last, for the copy's saved_by.
--   kiosk_sessions.design_version_id, release_ids
--               the design's copy and the menu releases (menu_releases,
--               which are never changed or removed) the kiosk was showing.
--               release_ids null = a visit recorded without them, played back
--               with the design and menu as they are now. release_ids set and
--               no design_version_id = the standard look (no design made yet).
--   kiosk_sessions.copies_changed
--               the design or a menu changed while the guest was ordering.
--
-- No column holds anything about the guest.

CREATE TABLE IF NOT EXISTS kiosk_design_versions (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  design_id  uuid        REFERENCES kiosk_designs(id) ON DELETE SET NULL,
  name       text        NOT NULL,
  settings   jsonb       NOT NULL,
  saved_by   text,
  saved_at   timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS kiosk_design_versions_design ON kiosk_design_versions (design_id, saved_at DESC);
CREATE INDEX IF NOT EXISTS kiosk_design_versions_tenant ON kiosk_design_versions (tenant_id);

ALTER TABLE kiosk_design_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE kiosk_design_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON kiosk_design_versions;
CREATE POLICY tenant_isolation ON kiosk_design_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

-- Every design as it is now.
INSERT INTO kiosk_design_versions (tenant_id, design_id, name, settings, saved_by, saved_at)
SELECT d.tenant_id, d.id, d.name, d.settings, CASE WHEN d.updated_at = d.created_at THEN d.created_by END, d.updated_at
  FROM kiosk_designs d
 WHERE NOT EXISTS (SELECT 1 FROM kiosk_design_versions v WHERE v.design_id = d.id);

ALTER TABLE kiosk_designs ADD COLUMN IF NOT EXISTS updated_by text;

-- saved_by: the person, when a person saved it (a save moves updated_at; a
-- migration's own change is nobody's).
CREATE OR REPLACE FUNCTION keep_kiosk_design_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.settings IS DISTINCT FROM OLD.settings OR NEW.name IS DISTINCT FROM OLD.name THEN
    INSERT INTO kiosk_design_versions (tenant_id, design_id, name, settings, saved_by)
    VALUES (NEW.tenant_id, NEW.id, NEW.name, NEW.settings, 
            CASE WHEN TG_OP = 'INSERT' THEN NEW.created_by
                 WHEN NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN NEW.updated_by END);
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_kiosk_design_version ON kiosk_designs;
CREATE TRIGGER trg_kiosk_design_version
  AFTER INSERT OR UPDATE OF name, settings ON kiosk_designs
  FOR EACH ROW EXECUTE FUNCTION keep_kiosk_design_version();

ALTER TABLE kiosk_sessions
  ADD COLUMN IF NOT EXISTS design_version_id uuid REFERENCES kiosk_design_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS release_ids       uuid[],
  ADD COLUMN IF NOT EXISTS copies_changed    boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS kiosk_sessions_design_version ON kiosk_sessions (design_version_id) WHERE design_version_id IS NOT NULL;
