-- 334_website_scrolling_text_accent.sql
--
-- The theme's accent font (Brand & theme, typography.script_font): the
-- Scrolling text block's font, empty, is that font now. Its old editor and
-- defaults saved 'Caveat' into every block, so those blocks would keep
-- Caveat when the accent font changes. A scrolling_text block whose
-- font_family is 'Caveat' gets '' (the accent font, Caveat unless the theme
-- names another), wherever blocks are stored: the home page, location
-- pages, extra pages and pop-ups, inside columns or tabs, and the published
-- snapshot. A temporary function walks every value, as 333 did.
-- api/test/website-scrolling-text-accent.test.mjs runs it on sample blocks.

CREATE FUNCTION mcrn_tmp_scrolling_accent(j jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  out jsonb;
  k   text;
  v   jsonb;
BEGIN
  IF j IS NULL THEN
    RETURN NULL;
  ELSIF jsonb_typeof(j) = 'array' THEN
    SELECT COALESCE(jsonb_agg(mcrn_tmp_scrolling_accent(e) ORDER BY i), '[]'::jsonb)
      INTO out
      FROM jsonb_array_elements(j) WITH ORDINALITY AS x(e, i);
    RETURN out;
  ELSIF jsonb_typeof(j) <> 'object' THEN
    RETURN j;
  END IF;

  out := '{}'::jsonb;
  FOR k, v IN SELECT * FROM jsonb_each(j) LOOP
    out := out || jsonb_build_object(k, mcrn_tmp_scrolling_accent(v));
  END LOOP;

  IF out->>'type' = 'scrolling_text'
     AND jsonb_typeof(out->'data') = 'object'
     AND out->'data'->>'font_family' = 'Caveat' THEN
    RETURN jsonb_set(out, '{data,font_family}', '""'::jsonb);
  END IF;
  RETURN out;
END $$;

UPDATE tenant_site
   SET home_blocks = mcrn_tmp_scrolling_accent(home_blocks)
 WHERE home_blocks::text LIKE '%scrolling_text%';

UPDATE tenant_site
   SET published_snapshot = mcrn_tmp_scrolling_accent(published_snapshot)
 WHERE published_snapshot::text LIKE '%scrolling_text%';

UPDATE website_config
   SET page_blocks = mcrn_tmp_scrolling_accent(page_blocks)
 WHERE page_blocks::text LIKE '%scrolling_text%';

UPDATE website_pages
   SET blocks = mcrn_tmp_scrolling_accent(blocks)
 WHERE blocks::text LIKE '%scrolling_text%';

DROP FUNCTION mcrn_tmp_scrolling_accent(jsonb);
