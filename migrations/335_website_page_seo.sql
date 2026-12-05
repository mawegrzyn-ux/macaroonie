-- 335_website_page_seo.sql
--
-- Website builder step S1 (docs/WEBSITE_BUILDER.md): search and sharing per
-- page, alt text on pictures, and the site's language.
--
--   website_pages: a page's own title and description for search results,
--     its own social picture, and noindex (hide it from search engines: a
--     robots meta tag, and left out of the sitemap and llms.txt). Empty
--     title, description and picture use the site's.
--   media_items.alt_text: what a picture shows, for screen readers and
--     search engines. The Gallery block uses it, and the Image block and
--     the hero's logo when they have no alt text of their own.
--   tenant_site.language: the site's language (one per site), as a
--     BCP 47 tag from SITE_LANGUAGES in shared/siteConfig.js. It sets
--     <html lang> and og:locale. Empty is English (UK).
--
-- The published snapshot gets noindex = false on every page it holds, so
-- the publish status (publishSvc.js compares pages field by field) doesn't
-- report every page as changed until the next publish. Its tenant_site gets
-- language = null: the live site lays the snapshot over the draft row
-- (siteDataSvc.js), so without the key a language saved in the draft would
-- reach the live site before it is published.

ALTER TABLE website_pages
  ADD COLUMN meta_title       text,
  ADD COLUMN meta_description text,
  ADD COLUMN og_image_url     text,
  ADD COLUMN noindex          boolean NOT NULL DEFAULT false;

ALTER TABLE media_items ADD COLUMN alt_text text;

ALTER TABLE tenant_site ADD COLUMN language text;

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{tenant_pages}', (
         SELECT COALESCE(jsonb_agg('{"noindex": false}'::jsonb || p ORDER BY i), '[]'::jsonb)
           FROM jsonb_array_elements(published_snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)))
 WHERE jsonb_typeof(published_snapshot->'tenant_pages') = 'array';

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{venue_pages}', (
         SELECT COALESCE(jsonb_object_agg(k, (
                  SELECT COALESCE(jsonb_agg('{"noindex": false}'::jsonb || p ORDER BY i), '[]'::jsonb)
                    FROM jsonb_array_elements(v) WITH ORDINALITY AS x(p, i))), '{}'::jsonb)
           FROM jsonb_each(published_snapshot->'venue_pages') AS e(k, v)
          WHERE jsonb_typeof(v) = 'array'))
 WHERE jsonb_typeof(published_snapshot->'venue_pages') = 'object';

UPDATE tenant_site
   SET published_snapshot = jsonb_set(published_snapshot, '{tenant_site,language}', 'null'::jsonb)
 WHERE jsonb_typeof(published_snapshot->'tenant_site') = 'object'
   AND NOT (published_snapshot->'tenant_site' ? 'language');
