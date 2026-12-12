-- 347_emails_designs.sql
--
-- The guest email designer (Emails PR 1, 12 Dec 2026; the email designer's
-- spec 5.1). A guest email is a kind (booking.confirmation, order.ready, ...)
-- listed in shared/emails/<area>.js; its design is blocks, not HTML.
--
--   email_templates  kept by name (storeSetup.js copies a location's rows
--                    generically) and reshaped: one row is one kind's design
--                    for the group (venue_id NULL) or for one location. The
--                    old HTML templates are deleted (pre-production) with
--                    body_html and is_active; type is renamed kind and holds
--                    any kind id the registry knows (checked there, so a new
--                    kind needs no migration); design is the block JSON
--                    ({ v: 1, blocks }, shared/emailDesign.js), stored as
--                    the server cleaned it; subject and preheader sit beside
--                    it. One row per group or location and kind: NULLS NOT
--                    DISTINCT, so the group's row (venue_id NULL) is one row
--                    too (two could exist before). It keeps the forced
--                    tenant_isolation policy of migration 176.
--   email_look       the group's look, shared by every kind: the header and
--                    footer blocks ({ v: 1, header, footer }). No row: the
--                    built-in look (defaultLook()).
--
-- No seeds. Each step runs again safely (the rename checks the column).

DELETE FROM email_templates;

ALTER TABLE email_templates DROP COLUMN IF EXISTS body_html;
ALTER TABLE email_templates DROP COLUMN IF EXISTS is_active;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'email_templates' AND column_name = 'type'
  ) THEN
    ALTER TABLE email_templates RENAME COLUMN type TO kind;
  END IF;
END $$;

ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_type_check;
ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_tenant_id_venue_id_type_key;
ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_kind_check;
ALTER TABLE email_templates ADD CONSTRAINT email_templates_kind_check CHECK (kind ~ '^[a-z]+\.[a-z_]+$');

ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS preheader text NOT NULL DEFAULT '';
ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS design jsonb NOT NULL;
ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS updated_by text;

CREATE UNIQUE INDEX IF NOT EXISTS email_templates_scope_kind
  ON email_templates (tenant_id, venue_id, kind) NULLS NOT DISTINCT;

CREATE TABLE IF NOT EXISTS email_look (
  tenant_id   uuid        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  look        jsonb       NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE email_look ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_look FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON email_look;
CREATE POLICY tenant_isolation ON email_look
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
