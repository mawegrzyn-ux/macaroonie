-- The floor plans a venue had before (docs/RESTAURANT_SCENE.md 9, the store
-- designer): each save keeps the one it takes the place of, the last ten, so
-- it can be opened again.
CREATE TABLE scene_plan_versions (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id   uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  plan       jsonb       NOT NULL CHECK (jsonb_typeof(plan) = 'object'),
  saved_at   timestamptz NOT NULL,
  saved_by   text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scene_plan_versions_venue ON scene_plan_versions (venue_id, created_at DESC);
CREATE INDEX scene_plan_versions_tenant ON scene_plan_versions (tenant_id);
ALTER TABLE scene_plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_plan_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_plan_versions_tenant ON scene_plan_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('scene_plan_versions', 'venue');
