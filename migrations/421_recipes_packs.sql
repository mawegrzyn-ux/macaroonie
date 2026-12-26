-- 421_recipes_packs.sql
--
-- Recipe packs a franchisor passes to its franchisees (inventory.franchisor-recipes;
-- docs/INVENTORY.md 5.7: the rule, and what never crosses). The first tables one group
-- reads of another's, through services/recipePackLinks.js and nowhere else.
--
-- The franchisor's: recipe_packs, recipe_pack_recipes (what is picked now),
-- recipe_pack_versions (what went out, frozen: an update is refused), recipe_pack_links
-- (one pack, one other group, by a code; taker_tenant_id is the only thing in any of
-- these that names another group, and no person of it is kept).
-- The franchisee's: recipe_pack_items (its item for each of the pack's) and
-- recipe_pack_taken (each recipe taken, with the pack's copy and what was written).
-- They hold one-way keys, never the franchisor's ids.

CREATE TABLE recipe_packs (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  about       text        CHECK (about IS NULL OR length(about) <= 1000),
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recipe_packs_tenant ON recipe_packs (tenant_id, lower(name));

CREATE TABLE recipe_pack_recipes (
  pack_id    uuid NOT NULL REFERENCES recipe_packs(id) ON DELETE CASCADE,
  recipe_id  uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  PRIMARY KEY (pack_id, recipe_id)
);
CREATE INDEX recipe_pack_recipes_recipe ON recipe_pack_recipes (tenant_id, recipe_id);

CREATE TABLE recipe_pack_versions (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pack_id       uuid        NOT NULL REFERENCES recipe_packs(id) ON DELETE CASCADE,
  number        int         NOT NULL CHECK (number > 0),
  content       jsonb       NOT NULL,
  -- A photo's hash (in content) -> its file in the private store.
  photos        jsonb       NOT NULL DEFAULT '{}',
  published_by  text,
  published_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pack_id, number)
);

CREATE FUNCTION recipe_pack_version_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A published version of a recipe pack never changes';
END $$;
CREATE TRIGGER recipe_pack_versions_frozen BEFORE UPDATE ON recipe_pack_versions
  FOR EACH ROW EXECUTE FUNCTION recipe_pack_version_frozen();

CREATE TABLE recipe_pack_links (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pack_id          uuid        NOT NULL REFERENCES recipe_packs(id) ON DELETE CASCADE,
  -- Who the franchisor made the code for, in its own words.
  label            text        NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  code_hash        text        NOT NULL UNIQUE,
  code_expires_at  timestamptz NOT NULL,
  taker_tenant_id  uuid        REFERENCES tenants(id) ON DELETE CASCADE,
  -- Its name as it was when it accepted: what it was told would be seen, and no later one.
  taker_name       text,
  accepted_at      timestamptz,
  ended_at         timestamptz,
  ended_by         text        CHECK (ended_by IN ('us', 'them')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (taker_tenant_id <> tenant_id),
  CHECK ((taker_tenant_id IS NULL) = (accepted_at IS NULL)),
  CHECK ((ended_at IS NULL) = (ended_by IS NULL))
);
CREATE INDEX recipe_pack_links_pack ON recipe_pack_links (tenant_id, pack_id);
CREATE UNIQUE INDEX recipe_pack_links_live ON recipe_pack_links (taker_tenant_id, pack_id)
  WHERE taker_tenant_id IS NOT NULL AND ended_at IS NULL;

CREATE TABLE recipe_pack_items (
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  item_key    text        NOT NULL CHECK (length(item_key) = 32),
  item_id     uuid        NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  -- Whose usable part counts where the two differ.
  yield_from  text        CHECK (yield_from IN ('pack', 'mine')),
  -- Both sides as they were when a person matched them (itemSeen() in shared/recipePacks.js).
  seen        text        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, item_key)
);
CREATE INDEX recipe_pack_items_item ON recipe_pack_items (item_id);

CREATE TABLE recipe_pack_taken (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recipe_key    text        NOT NULL CHECK (length(recipe_key) = 32),
  -- Null once the franchisee deleted it.
  recipe_id     uuid        REFERENCES recipes(id) ON DELETE SET NULL,
  pack_key      text        NOT NULL CHECK (length(pack_key) = 32),
  pack_name     text        NOT NULL,
  from_name     text        NOT NULL,
  version       int         NOT NULL,
  published_at  timestamptz NOT NULL,
  -- The pack's recipe as it was taken; the recipe as it was written; what the last take wrote over.
  content       jsonb       NOT NULL,
  written       jsonb       NOT NULL,
  replaced      jsonb,
  taken_by      text,
  taken_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, recipe_key)
);
CREATE INDEX recipe_pack_taken_recipe ON recipe_pack_taken (recipe_id) WHERE recipe_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['recipe_packs', 'recipe_pack_recipes', 'recipe_pack_versions', 'recipe_pack_links', 'recipe_pack_items', 'recipe_pack_taken']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($f$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$f$, t || '_tenant', t);
    -- Every venue of the group, or nothing (docs/VENUE_ACCESS.md).
    PERFORM venue_policy(t, 'hidden');
  END LOOP;
END $$;

-- A recipe taken from a pack is a draft to check like one Pepper read in, and it, its copies
-- and its variations carry whose pack they came from: they can't go in a pack of one's own.
ALTER TABLE recipes DROP CONSTRAINT IF EXISTS recipes_source_check;
ALTER TABLE recipes ADD CONSTRAINT recipes_source_check CHECK (source IS NULL OR source IN ('reader', 'pepper', 'pack'));
ALTER TABLE recipes ADD COLUMN pack_from text CHECK (pack_from IS NULL OR length(pack_from) <= 400);

-- A take of a pack opened a decided allergen check because something in the dish is unknown now, though
-- nothing differs (askAgain() in services/allergenCheckSvc.js): the check stays, open or dismissed with a
-- reason, until everything in the dish is known (nextCheck() in shared/allergenCheck.js).
ALTER TABLE allergen_checks ADD COLUMN ask_again boolean NOT NULL DEFAULT false;
