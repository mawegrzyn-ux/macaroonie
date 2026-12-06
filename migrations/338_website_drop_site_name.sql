-- 338_website_drop_site_name.sql
--
-- One name for the group (docs/BUSINESS_NAMES.md), pull request 12 of 12,
-- 6 Dec 2026: the group Site name goes. Pull requests 2 to 11 moved every
-- reader onto the names rule (shared/businessNames.js through
-- loadBusinessNames()), so nothing reads tenant_site.site_name any more.
--
-- What stays: tenant_site.brand_name (the Brand name) and
-- website_config.site_name (a location's own Website name, read live while
-- the location uses its own look: decision 9).
--
-- Each step changes the draft and the published copy
-- (tenant_site.published_snapshot) alike, so the Publish window reports no
-- change that nobody made, and touches only rows that hold something to
-- change (updated_at stays put on every other site):
--   1. The header's old Brand text (data.brand_text) is taken out of every
--      saved header: tenant_site.header_config, and each header block (type
--      'header', at any depth: Columns and Tabs hold blocks too) in
--      tenant_site.home_blocks, website_config.page_blocks and
--      website_pages.blocks, and the same in the published copy (its
--      tenant_site.header_config and home_blocks, venue_configs.*.page_blocks,
--      tenant_pages[].blocks and venue_pages.*[].blocks). Nothing has read it
--      since pull request 2 (decision 2).
--   2. The names leave every saved published copy (decision 3: names are read
--      live, never published): the group's site_name and brand_name in
--      published_snapshot.tenant_site, and each location's site_name in
--      published_snapshot.venue_configs. Publish has written none of them
--      since pull request 2.
--   3. tenant_site.site_name is dropped. No view, function, index or policy
--      names it.
-- Running the file again changes nothing.

-- A jsonb value with data.brand_text taken out of every header block in it,
-- at any depth. Dropped at the end.
CREATE OR REPLACE FUNCTION mcrn_tmp_drop_brand_text(j jsonb) RETURNS jsonb
  LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE
  res jsonb;
  k   text;
  v   jsonb;
BEGIN
  IF j IS NULL THEN
    RETURN NULL;
  ELSIF jsonb_typeof(j) = 'array' THEN
    SELECT COALESCE(jsonb_agg(mcrn_tmp_drop_brand_text(e) ORDER BY i), '[]'::jsonb)
      INTO res
      FROM jsonb_array_elements(j) WITH ORDINALITY AS x(e, i);
    RETURN res;
  ELSIF jsonb_typeof(j) <> 'object' THEN
    RETURN j;
  END IF;
  res := '{}'::jsonb;
  FOR k, v IN SELECT e.key, e.value FROM jsonb_each(j) AS e LOOP
    res := res || jsonb_build_object(k, mcrn_tmp_drop_brand_text(v));
  END LOOP;
  IF res->>'type' = 'header' AND jsonb_typeof(res->'data') = 'object' AND (res->'data') ? 'brand_text' THEN
    RETURN jsonb_set(res, '{data}', (res->'data') - 'brand_text');
  END IF;
  RETURN res;
END
$f$;

-- ── 1. The header's Brand text goes, from every saved header ────────────────
UPDATE tenant_site
   SET header_config = header_config - 'brand_text'
 WHERE jsonb_typeof(header_config) = 'object'
   AND (header_config ? 'brand_text');

UPDATE tenant_site
   SET home_blocks = mcrn_tmp_drop_brand_text(home_blocks)
 WHERE home_blocks::text LIKE '%"brand_text"%'
   AND home_blocks IS DISTINCT FROM mcrn_tmp_drop_brand_text(home_blocks);

UPDATE website_config
   SET page_blocks = mcrn_tmp_drop_brand_text(page_blocks)
 WHERE page_blocks::text LIKE '%"brand_text"%'
   AND page_blocks IS DISTINCT FROM mcrn_tmp_drop_brand_text(page_blocks);

UPDATE website_pages
   SET blocks = mcrn_tmp_drop_brand_text(blocks)
 WHERE blocks::text LIKE '%"brand_text"%'
   AND blocks IS DISTINCT FROM mcrn_tmp_drop_brand_text(blocks);

UPDATE tenant_site
   SET published_snapshot = mcrn_tmp_drop_brand_text(published_snapshot) #- '{tenant_site,header_config,brand_text}'
 WHERE published_snapshot::text LIKE '%"brand_text"%'
   AND published_snapshot IS DISTINCT FROM
       (mcrn_tmp_drop_brand_text(published_snapshot) #- '{tenant_site,header_config,brand_text}');

-- ── 2. The names leave every saved published copy ───────────────────────────
UPDATE tenant_site
   SET published_snapshot = published_snapshot #- '{tenant_site,site_name}' #- '{tenant_site,brand_name}'
 WHERE jsonb_typeof(published_snapshot->'tenant_site') = 'object'
   AND ((published_snapshot->'tenant_site') ?| ARRAY['site_name', 'brand_name']);

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{venue_configs}', (
         SELECT COALESCE(jsonb_object_agg(e.k, CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v - 'site_name' ELSE e.v END), '{}'::jsonb)
           FROM jsonb_each(published_snapshot->'venue_configs') AS e(k, v)))
 WHERE jsonb_typeof(published_snapshot->'venue_configs') = 'object'
   AND EXISTS (SELECT 1 FROM jsonb_each(published_snapshot->'venue_configs') AS e(k, v)
                WHERE jsonb_typeof(e.v) = 'object' AND (e.v ? 'site_name'));

-- ── 3. The group Site name goes ─────────────────────────────────────────────
ALTER TABLE tenant_site DROP COLUMN IF EXISTS site_name;

DROP FUNCTION IF EXISTS mcrn_tmp_drop_brand_text(jsonb);
