-- 339_website_banner_live.sql
--
-- Website S3 part 1: the emergency banner goes live without a publish.
-- The site now reads the banner from the live tenant_site row on staging and
-- on the live site alike (siteBanner() in shared/siteConfig.js, bundle.banner
-- in api/src/services/siteDataSvc.js), and a publish no longer copies it
-- (SITE_BANNER_FIELDS are off TENANT_SITE_CONTENT_FIELDS in publishSvc.js).
--
-- Every published copy saved so far still holds the banner: migration 082's
-- backfill copied it into published_snapshot.tenant_site, and so did every
-- publish since. This takes the five banner keys out of those copies, so no
-- saved copy holds an old banner that a later reader could bring back. Only
-- that path ever held the banner: locations
-- (website_config, published_snapshot.venue_configs) and pages have no banner
-- of their own.
--
-- It touches only the rows whose copy holds a banner key, so the rest keep
-- their updated_at, and running it again changes nothing.

UPDATE tenant_site
   SET published_snapshot = jsonb_set(
         published_snapshot,
         '{tenant_site}',
         (published_snapshot -> 'tenant_site')
           - ARRAY['banner_enabled', 'banner_text', 'banner_link_url', 'banner_link_text', 'banner_severity']
       )
 WHERE jsonb_typeof(published_snapshot -> 'tenant_site') = 'object'
   AND (published_snapshot -> 'tenant_site')
         ?| ARRAY['banner_enabled', 'banner_text', 'banner_link_url', 'banner_link_text', 'banner_severity'];
