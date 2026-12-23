-- 379_recipes_versions.sql
--
-- Recipe history (inventory.recipe-cost-history): what a recipe was on a past
-- day, so a dish's cost then is worked out on the recipe it had then, not on
-- today's.
--
--   recipe_versions   one row each time what a recipe costs by changes: its
--                     kind, what it makes, portions, cooking loss, status, in
--                     use, and its lines (item or prep recipe, quantity, unit,
--                     yield). The method, photo, notes and name don't make a
--                     version. content is loadRecipes()'s shape for those
--                     fields (costingSvc.js), so the cost engine reads a
--                     version as it reads a recipe. valid_from = the moment
--                     the change was committed (the transaction's start).
--                     Line ids aren't kept: a save writes its lines afresh.
--                     seeded = the first version this migration made from
--                     the recipe as it is now, at its updated_at: before
--                     that moment the recipe is not known, and readers take
--                     the first version and say so (shared/recipeHistory.js).
--
-- Written by the database, never by the API: one trigger on recipes and one
-- on recipe_lines, deferred to the end of the transaction, so every writer
-- (the editor's saves, copies, variations, the reader's drafts, Pepper's
-- tools, a future import) keeps a version once per transaction, after all its
-- lines are written. A save that leaves the content as the latest version had
-- it adds nothing. A version made earlier in the same transaction (the same
-- valid_from) is replaced. A deleted recipe takes its versions with it.

CREATE TABLE IF NOT EXISTS recipe_versions (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipe_id     uuid        NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  valid_from    timestamptz NOT NULL,
  content       jsonb       NOT NULL,
  content_hash  text        NOT NULL,
  seeded        boolean     NOT NULL DEFAULT false,
  UNIQUE (recipe_id, valid_from)
);
CREATE INDEX IF NOT EXISTS recipe_versions_at ON recipe_versions (tenant_id, recipe_id, valid_from DESC);

ALTER TABLE recipe_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS recipe_versions_tenant ON recipe_versions;
CREATE POLICY recipe_versions_tenant ON recipe_versions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- The content of one recipe as it is now (null when it is gone).
CREATE OR REPLACE FUNCTION recipe_version_content(rid uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
           'kind', r.kind,
           'yield_qty', r.yield_qty::float8,
           'yield_unit', r.yield_unit,
           'portions', r.portions::float8,
           'loss_pct', r.loss_pct::float8,
           'status', r.status,
           'is_active', r.is_active,
           'variant_of', r.variant_of,
           'lines', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
                      'sort_order', l.sort_order, 'item_id', l.item_id,
                      'sub_recipe_id', l.sub_recipe_id, 'qty', l.qty::float8, 'unit', l.unit,
                      'yield_pct', l.yield_pct::float8) ORDER BY l.sort_order, l.id)
               FROM recipe_lines l
              WHERE l.recipe_id = r.id AND l.tenant_id = r.tenant_id), '[]'::jsonb))
    FROM recipes r WHERE r.id = rid
$$;

CREATE OR REPLACE FUNCTION keep_recipe_version() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  rid uuid;
  tid uuid;
  body jsonb;
  h text;
  latest text;
BEGIN
  IF TG_TABLE_NAME = 'recipes' THEN
    rid := COALESCE(NEW.id, OLD.id);
  ELSE
    rid := COALESCE(NEW.recipe_id, OLD.recipe_id);
  END IF;
  SELECT tenant_id INTO tid FROM recipes WHERE id = rid;
  IF tid IS NULL THEN RETURN NULL; END IF;   -- deleted in this transaction
  body := recipe_version_content(rid);
  h := md5(body::text);
  SELECT content_hash INTO latest FROM recipe_versions
   WHERE recipe_id = rid AND tenant_id = tid AND valid_from < now()
   ORDER BY valid_from DESC LIMIT 1;
  IF latest IS NOT DISTINCT FROM h THEN
    -- Back to what the version before had: no version of its own.
    DELETE FROM recipe_versions WHERE recipe_id = rid AND tenant_id = tid AND valid_from = now();
    RETURN NULL;
  END IF;
  INSERT INTO recipe_versions (tenant_id, recipe_id, valid_from, content, content_hash)
  VALUES (tid, rid, now(), body, h)
  ON CONFLICT (recipe_id, valid_from) DO UPDATE SET content = EXCLUDED.content, content_hash = EXCLUDED.content_hash;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS recipes_keep_version ON recipes;
CREATE CONSTRAINT TRIGGER recipes_keep_version AFTER INSERT OR UPDATE ON recipes
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION keep_recipe_version();

DROP TRIGGER IF EXISTS recipe_lines_keep_version ON recipe_lines;
CREATE CONSTRAINT TRIGGER recipe_lines_keep_version AFTER INSERT OR UPDATE OR DELETE ON recipe_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION keep_recipe_version();

-- Every recipe that exists now starts with one version, at its last change.
INSERT INTO recipe_versions (tenant_id, recipe_id, valid_from, content, content_hash, seeded)
SELECT r.tenant_id, r.id, r.updated_at, recipe_version_content(r.id), md5(recipe_version_content(r.id)::text), true
  FROM recipes r
 WHERE NOT EXISTS (SELECT 1 FROM recipe_versions v WHERE v.recipe_id = r.id)
ON CONFLICT (recipe_id, valid_from) DO NOTHING;
