-- 341_website_preview_links.sql
--
-- Website S3 part 3: preview links to share (docs/WEBSITE_BUILDER.md S3).
--
--   website_preview_links  a link anyone can open, with no password or
--                          sign-in, that shows one fixed copy of the site on
--                          its own address, preview-{slug}.{root}
--                          (routes/siteRenderer.js): one of the History
--                          versions (website_publishes kind 'publish') or a
--                          frozen copy of what Publish would put live when
--                          the link was made (kind 'frozen'). A link goes
--                          with the copy it shows (ON DELETE CASCADE). The link
--                          is shown once: only its sha256 is kept
--                          (token_hash) with its last characters for the
--                          list (token_hint). own: someone's own 1-hour
--                          Preview from History, left out of the list once
--                          it ends. A link ends at ends_at (1, 7 or 30
--                          days) or when stopped (stopped_at, stopped_by);
--                          a change of the site's address stops them all.
--                          Ended and stopped links are removed a day later
--                          (services/publishSvc.js tidyCopies()), and with
--                          them a version kept past History's 10 only for
--                          them, and a frozen copy no link shows.
--   website_publishes      how gains 'frozen' (the frozen copy's row).
--   tenant_site            "preview-" is reserved in site addresses, as
--                          "staging-" is (082): the preview address of
--                          "foo" is preview-foo, so no site may be called
--                          preview-anything (resolveSiteHost() reads such a
--                          host as a preview, so that site's live address
--                          would stop serving it). Checked on every row: a
--                          site already called preview-... stops this
--                          migration, and the deploy, until its address is
--                          changed (check the server first). The API's
--                          SlugSchema refuses the prefix before the database.

CREATE TABLE IF NOT EXISTS website_preview_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  publish_id  uuid NOT NULL REFERENCES website_publishes(id) ON DELETE CASCADE,
  label       text NOT NULL DEFAULT '' CHECK (char_length(label) <= 80),
  token_hash  text NOT NULL UNIQUE,
  token_hint  text NOT NULL,
  own         boolean NOT NULL DEFAULT false,
  ends_at     timestamptz NOT NULL,
  stopped_at  timestamptz,
  stopped_by  text,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS website_preview_links_tenant_idx ON website_preview_links (tenant_id, ends_at DESC);
CREATE INDEX IF NOT EXISTS website_preview_links_publish_idx ON website_preview_links (publish_id);

ALTER TABLE website_preview_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_preview_links FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON website_preview_links;
CREATE POLICY tenant_isolation ON website_preview_links
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE website_publishes DROP CONSTRAINT IF EXISTS website_publishes_how_check;
ALTER TABLE website_publishes ADD CONSTRAINT website_publishes_how_check
  CHECK (how IN ('now', 'scheduled', 'pepper', 'put_live', 'first', 'frozen'));

ALTER TABLE tenant_site DROP CONSTRAINT IF EXISTS tenant_site_slug_not_preview_prefix;
ALTER TABLE tenant_site ADD CONSTRAINT tenant_site_slug_not_preview_prefix
  CHECK (subdomain_slug IS NULL OR subdomain_slug NOT LIKE 'preview-%');
