-- 378_website_nested_pages.sql
--
-- Pages inside pages (the owner's ask, 22 Dec 2026): a page can sit inside
-- another page, and its address says so: /p/menus/lunch.
--
--   website_pages.parent_id  the page this one sits inside; NULL at the top
--                            level. Deleting a parent row on its own (never
--                            the API: it refuses while pages sit inside)
--                            sends the pages inside it to the top level.
--   website_pages.path       its slugs from the top joined by '/'
--                            (menus/lunch): the address is /p/<path>
--                            (shared/sitePages.js pagePath()). Worked out by
--                            the trigger below, never by a writer.
--
-- A slug is still used once per scope (the group's pages, or one location's:
-- the two unique indexes of migration 043), so a path is too, and a page is
-- also found by its last slug: the site forwards a moved page's old address.
--
-- The rules are shared/pageTree.js's (nestingProblem(): the API checks them
-- first, with the reason in words). The trigger mirrors them as the
-- database's backstop, with MAX_PAGE_DEPTH written as 3, and raises
-- check_violation with a message starting 'website_pages_tree:', which the
-- page routes answer as 409. It reads the parent FOR SHARE, so two people
-- moving pages at once can't make a loop between them.
--
-- The published copies (website_publishes.snapshot) get parent_id null and
-- path = slug on every page, as every page is at the top level until now
-- (a field a copy lacks would show the draft's: publishSvc.js listed()).

ALTER TABLE website_pages ADD COLUMN parent_id uuid REFERENCES website_pages(id) ON DELETE SET NULL;
ALTER TABLE website_pages ADD COLUMN path text;
UPDATE website_pages SET path = slug;
ALTER TABLE website_pages ALTER COLUMN path SET NOT NULL;

CREATE INDEX website_pages_parent_idx ON website_pages (parent_id) WHERE parent_id IS NOT NULL;

UPDATE website_publishes
   SET snapshot = jsonb_set(snapshot, '{tenant_pages}', (
         SELECT COALESCE(jsonb_agg(jsonb_build_object('parent_id', NULL, 'path', p->'slug') || p ORDER BY i), '[]'::jsonb)
           FROM jsonb_array_elements(snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)))
 WHERE jsonb_typeof(snapshot->'tenant_pages') = 'array';

UPDATE website_publishes
   SET snapshot = jsonb_set(snapshot, '{venue_pages}', (
         SELECT COALESCE(jsonb_object_agg(k, (
                  SELECT COALESCE(jsonb_agg(jsonb_build_object('parent_id', NULL, 'path', p->'slug') || p ORDER BY i), '[]'::jsonb)
                    FROM jsonb_array_elements(v) WITH ORDINALITY AS x(p, i))), '{}'::jsonb)
           FROM jsonb_each(snapshot->'venue_pages') AS e(k, v)
          WHERE jsonb_typeof(v) = 'array'))
 WHERE jsonb_typeof(snapshot->'venue_pages') = 'object';

-- The path from the parent, and the rules (shared/pageTree.js).
CREATE OR REPLACE FUNCTION website_pages_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  par record;
BEGIN
  IF NEW.parent_id IS NULL THEN
    NEW.path := NEW.slug;
  ELSE
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: a page can''t sit inside itself';
    END IF;
    SELECT id, kind, system_key, path INTO par
      FROM website_pages
     WHERE id = NEW.parent_id AND tenant_id = NEW.tenant_id AND venue_id IS NOT DISTINCT FROM NEW.venue_id
       FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: the parent isn''t a page of the same site or location';
    END IF;
    IF NEW.kind <> 'page' OR NEW.system_key IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: only a page can sit inside a page';
    END IF;
    IF par.kind <> 'page' OR par.system_key IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: a page can sit only inside a page';
    END IF;
    IF TG_OP = 'UPDATE' AND (par.path = OLD.path OR left(par.path, length(OLD.path) + 1) = OLD.path || '/') THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: a page can''t sit inside a page inside it';
    END IF;
    NEW.path := par.path || '/' || NEW.slug;
    IF array_length(string_to_array(NEW.path, '/'), 1) > 3 THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: pages go 3 levels deep at most (' || NEW.path || ')';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.kind <> 'page' OR NEW.system_key IS NOT NULL)
     AND EXISTS (SELECT 1 FROM website_pages WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id) THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'website_pages_tree: a page with pages inside it stays a page';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER website_pages_tree
  BEFORE INSERT OR UPDATE OF slug, parent_id, kind, system_key, venue_id, tenant_id, path ON website_pages
  FOR EACH ROW EXECUTE FUNCTION website_pages_tree();

-- A page whose path changed takes the pages inside it along: each works its
-- own out again (and theirs in turn). Not an UPDATE OF trigger: a path the
-- BEFORE trigger sets doesn't count as a column the UPDATE named.
CREATE OR REPLACE FUNCTION website_pages_tree_children() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE website_pages SET parent_id = parent_id WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id;
  RETURN NULL;
END $$;

CREATE TRIGGER website_pages_tree_children
  AFTER UPDATE ON website_pages
  FOR EACH ROW WHEN (OLD.path IS DISTINCT FROM NEW.path)
  EXECUTE FUNCTION website_pages_tree_children();
