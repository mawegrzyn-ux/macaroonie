-- 333_website_block_design.sql
--
-- Website builder step D1 (docs/WEBSITE_BUILDER.md, decision 8): a block's
-- background and colours are its Design tab now, data.design
-- (shared/blockStyle.js), the same for every block. The old per-block
-- options are converted into it and removed:
--
--   text, tabs, columns   background: surface -> a Surface background colour,
--                         accent -> the Accent scheme
--   heading               background (a colour) -> that background colour
--   order_options         bg_style (default dark):    dark, primary -> brand,
--   reviews_band          bg_style (default primary): accent -> accent,
--   scrolling_text        bg_style (default primary): surface -> a Surface
--   cta_strip             bg_style (default primary): background colour
--                         (cta_strip's light band too)
--   hero                  bg_style (default image), image_url, overlay_opacity:
--                         a picture -> a picture background with its shade
--                         (black at the old opacity, 0.4 when unset), no
--                         picture or gradient -> the primary to accent
--                         gradient, surface -> a Surface background colour,
--                         transparent -> nothing
--
-- Blocks can sit anywhere in the stored JSON (home page, location pages,
-- extra pages and pop-ups, inside columns or tabs, and in the published
-- snapshot), so a temporary function walks every value, as 163 did.
-- api/test/website-block-design.test.mjs runs this function on sample blocks.

CREATE FUNCTION mcrn_tmp_block_design(j jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  out  jsonb;
  k    text;
  v    jsonb;
  t    text;
  d    jsonb;
  des  jsonb;
  bg   text;
  pic  text;
  op   numeric;
  grad jsonb := '{"type": "gradient", "from": "primary", "to": "accent", "angle": 135}'::jsonb;
  surf jsonb := '{"type": "colour", "colour": "surface"}'::jsonb;
BEGIN
  IF j IS NULL THEN
    RETURN NULL;
  ELSIF jsonb_typeof(j) = 'array' THEN
    SELECT COALESCE(jsonb_agg(mcrn_tmp_block_design(e) ORDER BY i), '[]'::jsonb)
      INTO out
      FROM jsonb_array_elements(j) WITH ORDINALITY AS x(e, i);
    RETURN out;
  ELSIF jsonb_typeof(j) <> 'object' THEN
    RETURN j;
  END IF;

  out := '{}'::jsonb;
  FOR k, v IN SELECT * FROM jsonb_each(j) LOOP
    out := out || jsonb_build_object(k, mcrn_tmp_block_design(v));
  END LOOP;

  t := out->>'type';
  IF t IS NULL OR jsonb_typeof(out->'data') IS DISTINCT FROM 'object' THEN
    RETURN out;
  END IF;
  d := out->'data';
  des := CASE WHEN jsonb_typeof(d->'design') = 'object' THEN d->'design' ELSE '{}'::jsonb END;

  IF t IN ('text', 'tabs', 'columns') THEN
    IF NOT (d ? 'background') THEN RETURN out; END IF;
    bg := d->>'background';
    IF bg = 'surface' THEN des := des || jsonb_build_object('bg', surf);
    ELSIF bg = 'accent' THEN des := des || '{"scheme": "accent"}'::jsonb;
    END IF;
    d := d - 'background';

  ELSIF t = 'heading' THEN
    IF NOT (d ? 'background') THEN RETURN out; END IF;
    bg := COALESCE(d->>'background', '');
    IF bg <> '' THEN
      des := des || jsonb_build_object('bg', jsonb_build_object('type', 'colour', 'colour', bg));
    END IF;
    d := d - 'background';

  ELSIF t IN ('order_options', 'reviews_band', 'scrolling_text', 'cta_strip') THEN
    -- A block saved before D1 with no bg_style had its type's default band.
    IF NOT (d ? 'bg_style') AND d ? 'design' THEN RETURN out; END IF;
    bg := COALESCE(NULLIF(d->>'bg_style', ''), CASE WHEN t = 'order_options' THEN 'dark' ELSE 'primary' END);
    IF bg = 'primary' THEN des := des || '{"scheme": "brand"}'::jsonb;
    ELSIF bg = 'accent' THEN des := des || '{"scheme": "accent"}'::jsonb;
    ELSIF bg = 'dark' THEN des := des || '{"scheme": "dark"}'::jsonb;
    ELSIF bg IN ('surface', 'light') THEN des := des || jsonb_build_object('bg', surf);
    END IF;
    d := d - 'bg_style';

  ELSIF t = 'hero' THEN
    IF NOT (d ? 'bg_style' OR d ? 'image_url' OR d ? 'overlay_opacity') AND d ? 'design' THEN RETURN out; END IF;
    bg := COALESCE(NULLIF(d->>'bg_style', ''), 'image');
    pic := NULLIF(btrim(COALESCE(d->>'image_url', '')), '');
    IF bg = 'image' AND pic IS NOT NULL THEN
      op := CASE WHEN jsonb_typeof(d->'overlay_opacity') = 'number' THEN (d->>'overlay_opacity')::numeric ELSE 0.4 END;
      des := des || jsonb_build_object('bg',
        jsonb_build_object('type', 'image', 'image_url', pic, 'focal', '[0.5, 0.5]'::jsonb)
        || CASE WHEN op > 0
             THEN jsonb_build_object('overlay', jsonb_build_object('colour', '#000000', 'opacity', LEAST(op, 0.9)))
             ELSE '{}'::jsonb END);
    ELSIF bg IN ('image', 'gradient') THEN des := des || jsonb_build_object('bg', grad);
    ELSIF bg = 'surface' THEN des := des || jsonb_build_object('bg', surf);
    END IF;
    d := d - 'bg_style' - 'image_url' - 'overlay_opacity';

  ELSE
    RETURN out;
  END IF;

  IF des <> '{}'::jsonb THEN d := d || jsonb_build_object('design', des); END IF;
  RETURN jsonb_set(out, '{data}', d);
END $$;

UPDATE tenant_site
   SET home_blocks = mcrn_tmp_block_design(home_blocks)
 WHERE home_blocks IS NOT NULL;

UPDATE tenant_site
   SET published_snapshot = mcrn_tmp_block_design(published_snapshot)
 WHERE published_snapshot IS NOT NULL;

UPDATE website_config
   SET page_blocks = mcrn_tmp_block_design(page_blocks)
 WHERE page_blocks IS NOT NULL;

UPDATE website_pages
   SET blocks = mcrn_tmp_block_design(blocks)
 WHERE blocks IS NOT NULL;

DROP FUNCTION mcrn_tmp_block_design(jsonb);
