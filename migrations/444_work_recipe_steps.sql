-- 444_work_recipe_steps.sql
--
-- How we work, step 1 (docs/PROCESS_FLOWS.md 12.1): the group's stations, and the
-- steps of each recipe, or of a process of the group's own (receiving a delivery).
--
--   work_stations    named places of work or storage: Fry, Fridge, Pass. The
--                    group's, and no setting of any kitchen
--   work_processes   one for each recipe that has steps, or one with a name of
--                    its own. doc: { parts: [{ id, name, together, steps: [...] }] }
--                    (shared/work/steps.js). Its steps name stations, items and
--                    prep recipes by id, checked as it is saved; never a recipe
--                    line, which a save of the recipe makes anew
--
-- Neither has a venue, so neither takes a practice policy.

CREATE TABLE work_stations (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  type        text        NOT NULL CHECK (type IN ('door', 'store', 'work', 'hold', 'pass', 'service')),
  colour      text        NOT NULL DEFAULT 'slate' CHECK (length(colour) BETWEEN 1 AND 20),
  sort_order  int         NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
CREATE UNIQUE INDEX work_stations_name ON work_stations (tenant_id, lower(btrim(name)));
ALTER TABLE work_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_stations FORCE ROW LEVEL SECURITY;
CREATE POLICY work_stations_tenant ON work_stations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('work_stations', 'shared');

CREATE TABLE work_processes (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipe_id   uuid        REFERENCES recipes(id) ON DELETE CASCADE,
  -- A process of the group's own has a name; a recipe's has the recipe's.
  name        text        CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  doc         jsonb       NOT NULL CHECK (jsonb_typeof(doc->'parts') = 'array'),
  -- live: someone has checked it. Publishing takes its place later (step 5 of the plan).
  status      text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live')),
  -- A new one with each save: a save made from an older copy is refused.
  version     uuid        NOT NULL DEFAULT gen_random_uuid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text,
  CHECK ((recipe_id IS NULL) <> (name IS NULL))
);
CREATE UNIQUE INDEX work_processes_recipe ON work_processes (tenant_id, recipe_id) WHERE recipe_id IS NOT NULL;
CREATE UNIQUE INDEX work_processes_name ON work_processes (tenant_id, lower(btrim(name))) WHERE name IS NOT NULL;
-- For the recipe's own delete.
CREATE INDEX work_processes_recipe_id ON work_processes (recipe_id) WHERE recipe_id IS NOT NULL;
ALTER TABLE work_processes ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_processes FORCE ROW LEVEL SECURITY;
CREATE POLICY work_processes_tenant ON work_processes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('work_processes', 'shared');

-- The page in the menus groups already have, after Recipes (new groups: shared/nav/work.js).
WITH a AS (
  SELECT DISTINCT ON (n.tenant_id) n.id, n.tenant_id, n.parent_id, n.sort_order, n.hidden_role_ids
    FROM nav_items n
   WHERE n.route = '/recipes'
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = n.tenant_id AND x.route = '/how-we-work')
   ORDER BY n.tenant_id, n.created_at, n.sort_order, n.id
), room AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1
    FROM a
   WHERE n.tenant_id = a.tenant_id
     AND n.parent_id IS NOT DISTINCT FROM a.parent_id
     AND n.sort_order > a.sort_order
  RETURNING n.id
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'How we work', 'ListOrdered', '/how-we-work', 'recipes', a.sort_order + 1, a.hidden_role_ids
  FROM a;
