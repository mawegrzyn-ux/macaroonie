-- 337_website_business_names.sql
--
-- One name for the group (docs/BUSINESS_NAMES.md, pull request 1 of 12,
-- 6 Dec 2026). The names rule is shared/businessNames.js:
--   Brand name           tenant_site.brand_name; empty: the Account name
--                        (tenants.name)
--   Website name         a location's own Site name (website_config.site_name)
--                        while it uses its own look; otherwise the Brand name
--   Legal business name  tenant_business_details.legal_name (new); empty:
--                        the Brand name
--
-- tenant_business_details: Settings > Your business (one row per group,
--   made on the first save): the Legal business name, the privacy contact
--   email, the company number and registered office, and the group's
--   newsletter sentence (empty: DEFAULT_NEWSLETTER in the rule). Nothing
--   reads the details yet but the card; each area's readers move onto the
--   rule in pull requests 2 to 11.
--
-- The data, each step on the draft and on the published copy
-- (tenant_site.published_snapshot) alike, so the Publish window reports no
-- change that nobody made:
--   1. Blank names (spaces, empty text) become "not set" (NULL).
--   2. A location's Site name that is a copy of the group's name is cleared,
--      so it follows the Brand name: equal, once trimmed, to the group's Site
--      name, Brand name or Account name as they were BEFORE step 3, in the
--      draft or the published copy. Letter case counts (nothing ever copied a
--      name in another case, so "ONE THAI" was typed on purpose). Names that
--      differ stay.
--   3. The group's Site name is copied into its Brand name where it is set
--      and the Brand name is empty or different (the owner's decision 9:
--      the Site name is what guests saw in the header). The group Site name
--      itself is dropped in pull request 12, once nothing reads it.
--   4. The header's Brand text (header_config.brand_text) is cleared: the
--      header shows the website name.
-- Running the file again changes nothing.

CREATE TABLE IF NOT EXISTS tenant_business_details (
  tenant_id          uuid        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  legal_name         text,
  privacy_email      text,
  company_number     text,
  registered_office  text,
  newsletter_text    text,
  updated_by         text,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_business_details'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;

-- A name as the rule reads it: trimmed (spaces, tabs, line breaks and the
-- no-break space, chr(160)), NULL when nothing is left. Dropped at the end.
CREATE OR REPLACE FUNCTION mcrn_tmp_name(t text) RETURNS text
  LANGUAGE sql IMMUTABLE AS $f$ SELECT NULLIF(btrim(t, E' \t\r\n' || chr(160)), '') $f$;

-- ── 1. Blank names become NULL ──────────────────────────────────────────────
UPDATE tenant_site SET brand_name = NULL WHERE brand_name IS NOT NULL AND mcrn_tmp_name(brand_name) IS NULL;
UPDATE tenant_site SET site_name = NULL WHERE site_name IS NOT NULL AND mcrn_tmp_name(site_name) IS NULL;
UPDATE website_config SET site_name = NULL WHERE site_name IS NOT NULL AND mcrn_tmp_name(site_name) IS NULL;

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site,brand_name}', 'null'::jsonb)
 WHERE jsonb_typeof(published_snapshot->'tenant_site'->'brand_name') = 'string'
   AND mcrn_tmp_name(published_snapshot->'tenant_site'->>'brand_name') IS NULL;
UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site,site_name}', 'null'::jsonb)
 WHERE jsonb_typeof(published_snapshot->'tenant_site'->'site_name') = 'string'
   AND mcrn_tmp_name(published_snapshot->'tenant_site'->>'site_name') IS NULL;
UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{venue_configs}', (
         SELECT COALESCE(jsonb_object_agg(e.k, CASE
                  WHEN jsonb_typeof(e.v->'site_name') = 'string' AND mcrn_tmp_name(e.v->>'site_name') IS NULL
                  THEN jsonb_set(e.v, '{site_name}', 'null'::jsonb) ELSE e.v END), '{}'::jsonb)
           FROM jsonb_each(published_snapshot->'venue_configs') AS e(k, v)))
 WHERE jsonb_typeof(published_snapshot->'venue_configs') = 'object'
   AND EXISTS (SELECT 1 FROM jsonb_each(published_snapshot->'venue_configs') AS e(k, v)
                WHERE jsonb_typeof(e.v->'site_name') = 'string' AND mcrn_tmp_name(e.v->>'site_name') IS NULL);

-- ── 2. Location names that copy the group's old names are cleared ───────────
-- Compared with the group's names before step 3 changes the Brand name.
UPDATE website_config wc
   SET site_name = NULL
  FROM tenants t
  LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
 WHERE t.id = wc.tenant_id
   AND wc.site_name IS NOT NULL
   AND mcrn_tmp_name(wc.site_name) IN (
         mcrn_tmp_name(t.name),
         mcrn_tmp_name(ts.site_name),
         mcrn_tmp_name(ts.brand_name),
         mcrn_tmp_name(ts.published_snapshot->'tenant_site'->>'site_name'),
         mcrn_tmp_name(ts.published_snapshot->'tenant_site'->>'brand_name'));

UPDATE tenant_site ts
   SET published_snapshot = jsonb_set(ts.published_snapshot, '{venue_configs}', (
         SELECT COALESCE(jsonb_object_agg(e.k, CASE
                  WHEN jsonb_typeof(e.v) = 'object' AND mcrn_tmp_name(e.v->>'site_name') IN (
                         mcrn_tmp_name(t.name),
                         mcrn_tmp_name(ts.site_name),
                         mcrn_tmp_name(ts.brand_name),
                         mcrn_tmp_name(ts.published_snapshot->'tenant_site'->>'site_name'),
                         mcrn_tmp_name(ts.published_snapshot->'tenant_site'->>'brand_name'))
                  THEN jsonb_set(e.v, '{site_name}', 'null'::jsonb) ELSE e.v END), '{}'::jsonb)
           FROM jsonb_each(ts.published_snapshot->'venue_configs') AS e(k, v)))
  FROM tenants t
 WHERE t.id = ts.tenant_id
   AND jsonb_typeof(ts.published_snapshot->'venue_configs') = 'object';

-- ── 3. The group's Site name becomes its Brand name ─────────────────────────
UPDATE tenant_site
   SET brand_name = mcrn_tmp_name(site_name)
 WHERE mcrn_tmp_name(site_name) IS NOT NULL
   AND brand_name IS DISTINCT FROM mcrn_tmp_name(site_name);

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site,brand_name}',
         to_jsonb(mcrn_tmp_name(published_snapshot->'tenant_site'->>'site_name')))
 WHERE jsonb_typeof(published_snapshot->'tenant_site') = 'object'
   AND mcrn_tmp_name(published_snapshot->'tenant_site'->>'site_name') IS NOT NULL
   AND (published_snapshot->'tenant_site'->>'brand_name') IS DISTINCT FROM mcrn_tmp_name(published_snapshot->'tenant_site'->>'site_name');

-- ── 4. The header's Brand text goes ─────────────────────────────────────────
UPDATE tenant_site
   SET header_config = header_config - 'brand_text'
 WHERE jsonb_typeof(header_config) = 'object'
   AND (header_config ? 'brand_text');

UPDATE tenant_site
   SET published_snapshot = published_snapshot #- '{tenant_site,header_config,brand_text}'
 WHERE jsonb_typeof(published_snapshot->'tenant_site'->'header_config') = 'object'
   AND ((published_snapshot->'tenant_site'->'header_config') ? 'brand_text');

DROP FUNCTION IF EXISTS mcrn_tmp_name(text);
