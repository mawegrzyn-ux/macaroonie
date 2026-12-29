-- 438_scene_drawings.sql
--
-- The drawing a floor plan is made from (29 Dec 2026, docs/RESTAURANT_SCENE.md
-- 22): one for each level of a venue's plan, shown under it in the store designer to
-- trace. `picture` is an address that holds the picture itself, as an architect's
-- drawing isn't for Media, where whoever has an address can open a file. Where it lies
-- on the plan is in millimetres: its left top, how wide and how deep it is. `level` is a
-- level's id on the plan; one the plan no longer has is not shown.
CREATE TABLE scene_drawings (
  venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  level       text        NOT NULL CHECK (length(level) BETWEEN 1 AND 40),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  picture     text        NOT NULL CHECK (length(picture) <= 2500000),
  at_x        integer     NOT NULL,
  at_y        integer     NOT NULL,
  wide        integer     NOT NULL CHECK (wide BETWEEN 500 AND 200000),
  deep        integer     NOT NULL CHECK (deep BETWEEN 500 AND 200000),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text,
  PRIMARY KEY (venue_id, level)
);
CREATE INDEX scene_drawings_tenant ON scene_drawings (tenant_id);
ALTER TABLE scene_drawings ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_drawings FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_drawings_tenant ON scene_drawings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('scene_drawings', 'venue');
SELECT practice_policy('scene_drawings');
