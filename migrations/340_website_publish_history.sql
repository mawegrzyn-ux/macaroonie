-- 340_website_publish_history.sql
--
-- Website S3 part 2: publish history and roll back (docs/WEBSITE_BUILDER.md S3).
--
--   website_publishes   one row per publish of a site: the copy of the site
--                       it put live (snapshot, the shape publishSvc.js's
--                       buildPublishSnapshot() makes), how (now, scheduled,
--                       pepper, put_live, first), who (by_name: the
--                       name shown, a PIN person's or the account's email;
--                       never a sub), when, the change list it put live, the
--                       check's error count (null: not checked) and, for a
--                       version put back live, the row it came from and that
--                       row's time (kept when the row goes). kind 'publish'
--                       is a History row; 'frozen' is for part 3's preview
--                       links (a fixed copy of staging, never in History).
--                       The last 10 publishes of a site are kept, never the
--                       live one (publishSvc.js prunes them on each publish).
--   tenant_site         + live_publish_id: the row the live site serves.
--                       published_snapshot and published_at are dropped: the
--                       live site, Last published and every reader of the
--                       live copy read the History row (decision 16), so
--                       History's Live badge can never disagree with what is
--                       served. scheduled_publish_at stays.
--
-- Each site's published copy so far becomes its first row ('first', no name,
-- at its published_at), and the site points at it. That step runs only while
-- the old column is there, through EXECUTE, so a second run (CI runs the set
-- twice; the runner skips a file it has applied) or a database built after
-- the drop never plans a statement naming a column that is gone.

CREATE TABLE IF NOT EXISTS website_publishes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind             text NOT NULL DEFAULT 'publish' CHECK (kind IN ('publish', 'frozen')),
  snapshot         jsonb NOT NULL,
  how              text NOT NULL CHECK (how IN ('now', 'scheduled', 'pepper', 'put_live', 'first')),
  by_name          text,
  published_at     timestamptz NOT NULL DEFAULT now(),
  changes          jsonb NOT NULL DEFAULT '[]'::jsonb,
  check_errors     int,
  restored_from    uuid REFERENCES website_publishes(id) ON DELETE SET NULL,
  restored_from_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS website_publishes_tenant_idx ON website_publishes (tenant_id, kind, published_at DESC);

ALTER TABLE website_publishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_publishes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON website_publishes;
CREATE POLICY tenant_isolation ON website_publishes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE tenant_site ADD COLUMN IF NOT EXISTS live_publish_id uuid REFERENCES website_publishes(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'tenant_site' AND column_name = 'published_snapshot') THEN
    EXECUTE $q$
      INSERT INTO website_publishes (tenant_id, kind, snapshot, how, published_at, created_at)
      SELECT ts.tenant_id, 'publish', ts.published_snapshot, 'first', COALESCE(ts.published_at, now()), now()
        FROM tenant_site ts
       WHERE ts.published_snapshot IS NOT NULL
         AND ts.live_publish_id IS NULL
    $q$;
    EXECUTE $q$
      UPDATE tenant_site ts
         SET live_publish_id = wp.id
        FROM website_publishes wp
       WHERE wp.tenant_id = ts.tenant_id
         AND wp.how = 'first'
         AND ts.live_publish_id IS NULL
         AND ts.published_snapshot IS NOT NULL
    $q$;
  END IF;
END $$;

ALTER TABLE tenant_site DROP COLUMN IF EXISTS published_snapshot;
ALTER TABLE tenant_site DROP COLUMN IF EXISTS published_at;
