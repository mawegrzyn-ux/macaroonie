-- 439_scene_models.sql
--
-- A group's own 3D models for the store designer (29 Dec 2026,
-- docs/RESTAURANT_SCENE.md 23): each a GLB file somebody of the group gave,
-- made small in their browser and written again by the API (shared/scene/model.js,
-- packModel()), never the file itself. In a row rather than in Media, whose files
-- open for whoever has their address: many models may be used and not passed on.
-- A floor plan and the group's list (scene_things) hold its id.
CREATE TABLE scene_models (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  file        bytea       NOT NULL CHECK (octet_length(file) <= 4194304),
  faces       integer     NOT NULL CHECK (faces BETWEEN 1 AND 30000),
  sha256      text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- Who said the group has the right to use it.
  licence_by  text
);
CREATE INDEX scene_models_tenant ON scene_models (tenant_id, sha256);
ALTER TABLE scene_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_models FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_models_tenant ON scene_models
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
-- No venue_policy(): the whole group's, written too ('group' in api/src/config/venueTables.js).
-- Someone limited to certain venues adds one for the plan they are drawing; nothing changes one.
