-- 437_scene_things.sql
--
-- A group's own things for the store designer (29 Dec 2026,
-- docs/RESTAURANT_SCENE.md 21): what Pepper built from a photo and somebody
-- kept, for every venue of the group. `thing` is all of it, as the
-- designer's list has one ({ kind, size, z, on, options }), checked by
-- isOwnThing() (shared/scene/own.js) before it is saved; `picture` a small
-- picture of it as an address that holds the picture itself. A floor plan
-- holds its own copy, so taking one off this list changes no plan.
CREATE TABLE scene_things (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  thing       jsonb       NOT NULL CHECK (jsonb_typeof(thing) = 'object'),
  picture     text        CHECK (length(picture) <= 60000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text
);
CREATE INDEX scene_things_tenant ON scene_things (tenant_id, created_at);
ALTER TABLE scene_things ENABLE ROW LEVEL SECURITY;
ALTER TABLE scene_things FORCE ROW LEVEL SECURITY;
CREATE POLICY scene_things_tenant ON scene_things
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
-- The group's set-up: someone limited to certain venues reads the list and can't change
-- it. What they build goes on the plan they are drawing, which holds all of it.
SELECT venue_policy('scene_things', 'shared');
