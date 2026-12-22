-- 377_website_brand_fonts.sql
--
-- A group's own fonts (brand fonts, 22 Dec 2026; shared/brandFonts.js): font
-- files uploaded on Brand & theme, drawn wherever a brand font goes (the
-- website and the page builder, the booking widget, the kiosk, menu screens,
-- printed menus, gift vouchers and guest emails).
--
--   brand_fonts: one row per file, each one weight and style of a family
--     (Acme Sans 400 normal, Acme Sans 700 italic ...). format is what the
--     file's first bytes say it is (woff2, woff, ttf or otf), never its name
--     or the browser's type. url and storage_key are where storageSvc.js put
--     it ({tenant}/fonts/{uuid}.{ext}). licence_by is who ticked "We have a
--     licence to use this font", with the email at the time. 20 files a group
--     and 2 MB a file at most (the route checks both: BRAND_FONT_LIMITS).
--     The live site reads these as they are, not from a published copy:
--     removing a font changes its words to the fallback at once.

CREATE TABLE IF NOT EXISTS brand_fonts (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  family      text        NOT NULL CHECK (char_length(family) BETWEEN 1 AND 60),
  weight      smallint    NOT NULL DEFAULT 400 CHECK (weight BETWEEN 100 AND 900 AND weight % 100 = 0),
  style       text        NOT NULL DEFAULT 'normal' CHECK (style IN ('normal', 'italic')),
  format      text        NOT NULL CHECK (format IN ('woff2', 'woff', 'ttf', 'otf')),
  url         text        NOT NULL,
  storage_key text        NOT NULL,
  bytes       integer     NOT NULL CHECK (bytes > 0),
  filename    text,
  licence_by  text        NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, family, weight, style)
);
CREATE INDEX IF NOT EXISTS brand_fonts_family ON brand_fonts (tenant_id, family);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['brand_fonts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
