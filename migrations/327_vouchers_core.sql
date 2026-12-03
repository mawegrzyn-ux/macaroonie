-- 327_vouchers_core.sql
--
-- Gift vouchers step V1 (30 Nov 2026; docs/VOUCHERS.md sections 2, 4 and
-- 12): the vouchers area's core tables, its module and the menu link. The
-- rules are shared/vouchers.js; balances change only through
-- api/src/services/voucherSvc.js (addHistory(), from V2).
--
--   voucher_settings   one row per tenant: Vouchers on or off (starts off; on
--                      needs the tenant's website address, a tenant_site row
--                      with a subdomain, D29), the settings
--                      (normaliseVoucherSettings()) and the voucher number
--                      sequence
--   voucher_designs    what is sold: money or item, draft / on sale / retired,
--                      the product (normaliseProduct()) and the card's layout
--                      (V3), in the order the office drags them into
--   vouchers           each voucher: its number, code (sha256 for look-up, a
--                      sealed copy for display, the last 4 for lists), value,
--                      the design's rules at issue, the sale, the people
--                      (emails sealed), delivery, the guest accounts and dates
--   voucher_history    every movement and note; the balance is the sum of
--                      amount_pence. A hold, refund, check, order, sale,
--                      payment or dispute moves a voucher once (the unique
--                      index)
--   voucher_sales      a website or office purchase (from V2 and W1)
--
-- Money is integer pence. *_secret columns are sealed with seal() and listed
-- in services/vault.js SEALED in this same step (vault seals what was stored
-- before at start-up, by querying each listed table, so an entry can't land
-- before its table). *_hash columns are sha256. Every table forces RLS.
-- vouchers.batch_id gets its foreign key with voucher_batches (V4).

CREATE TABLE IF NOT EXISTS voucher_settings (
  tenant_id    uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled      boolean NOT NULL DEFAULT false,
  settings     jsonb NOT NULL DEFAULT '{}'::jsonb,
  voucher_seq  bigint NOT NULL DEFAULT 0 CHECK (voucher_seq >= 0),
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voucher_designs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind        text NOT NULL CHECK (kind IN ('money', 'item')),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'on_sale', 'retired')),
  product     jsonb NOT NULL DEFAULT '{}'::jsonb,
  layout      jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order  integer NOT NULL DEFAULT 0,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voucher_designs_tenant_idx ON voucher_designs (tenant_id, sort_order);

CREATE TABLE IF NOT EXISTS voucher_sales (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel             text NOT NULL CHECK (channel IN ('web', 'office')),
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'refunded', 'partially_refunded', 'disputed')),
  -- Whose Stripe account and email settings (a website sale: the tenant's default widget venue).
  venue_id            uuid REFERENCES venues(id) ON DELETE SET NULL,
  -- [{ design_id, amount_pence, for_me, deliver_on }]: no names or emails (those are on the voucher).
  items               jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_pence         integer NOT NULL DEFAULT 0 CHECK (total_pence >= 0),
  vat_pence           integer NOT NULL DEFAULT 0 CHECK (vat_pence >= 0),
  platform_fee_pence  integer NOT NULL DEFAULT 0 CHECK (platform_fee_pence >= 0),
  stripe_account      text,
  gateway_ref         text UNIQUE,
  status_token_hash   text UNIQUE,
  paid_at             timestamptz,
  refunded_pence      integer NOT NULL DEFAULT 0 CHECK (refunded_pence >= 0),
  refunds             jsonb NOT NULL DEFAULT '[]'::jsonb,
  disputes            jsonb NOT NULL DEFAULT '[]'::jsonb,
  buyer_name          text,
  buyer_email_hash    text,
  buyer_email_hint    text,
  buyer_email_secret  text,
  customer_id         uuid REFERENCES customers(id) ON DELETE SET NULL,
  account_id          uuid REFERENCES loyalty_members(id) ON DELETE SET NULL,
  -- An office issue, paid outside Macaroonie (D20).
  paid_by             text CHECK (paid_by IS NULL OR paid_by IN ('bank_transfer', 'invoice', 'card_terminal', 'cash', 'other')),
  reference           text,
  consent             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voucher_sales_tenant_idx ON voucher_sales (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS voucher_sales_buyer_idx ON voucher_sales (tenant_id, buyer_email_hash);

CREATE TABLE IF NOT EXISTS vouchers (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Who and what. voucher_no: 'V' + 7 sequence digits + a Luhn digit, for
  -- staff, receipts and Pepper; never accepted to spend or look one up.
  voucher_no              text NOT NULL,
  design_id               uuid NOT NULL REFERENCES voucher_designs(id) ON DELETE RESTRICT,
  batch_id                uuid,
  sale_id                 uuid REFERENCES voucher_sales(id) ON DELETE SET NULL,
  kind                    text NOT NULL CHECK (kind IN ('money', 'item')),
  form                    text NOT NULL CHECK (form IN ('digital', 'card')),
  status                  text NOT NULL
                            CHECK (status IN ('inactive', 'pending', 'active', 'frozen', 'used', 'expired', 'cancelled')),
  -- The code: sha256 (look-up), the last 4 (lists), sealed (display);
  -- the guest's page has a token of its own.
  code_hash               text NOT NULL,
  code_hint               text NOT NULL,
  code_secret             text,
  page_token_hash         text UNIQUE,
  -- Value. An item voucher: its price as face and balance, one use.
  face_value_pence        integer NOT NULL DEFAULT 0 CHECK (face_value_pence >= 0),
  balance_pence           integer NOT NULL DEFAULT 0 CHECK (balance_pence >= 0),
  uses_left               integer CHECK (uses_left IS NULL OR uses_left >= 0),
  currency                text NOT NULL DEFAULT 'GBP',
  -- The design's rules at issue (rulesAtIssue()); later design edits never change them.
  rules                   jsonb NOT NULL DEFAULT '{}'::jsonb,
  vat_kind                text CHECK (vat_kind IS NULL OR vat_kind IN ('mpv', 'spv')),
  vat_rate                numeric(5,2),
  -- The sale.
  sold_channel            text CHECK (sold_channel IS NULL OR sold_channel IN ('till', 'web', 'office')),
  sold_venue_id           uuid REFERENCES venues(id) ON DELETE SET NULL,
  sold_check_id           text,
  sold_by                 text,
  -- The people. from_name is the name on the gift; for a printed card the
  -- recipient's email is the one given at the sale, for balance checks.
  buyer_name              text,
  from_name               text,
  buyer_email_hash        text,
  buyer_email_hint        text,
  buyer_email_secret      text,
  recipient_name          text,
  recipient_email_hash    text,
  recipient_email_hint    text,
  recipient_email_secret  text,
  message                 text CHECK (message IS NULL OR length(message) <= 300),
  -- Delivery: deliver_at is 09:00 (the settings' send hour) in the selling
  -- venue's time on deliver_on.
  deliver_on              date,
  deliver_at              timestamptz,
  delivered_at            timestamptz,
  first_viewed_at         timestamptz,
  views                   integer NOT NULL DEFAULT 0,
  -- Guest accounts (loyalty_members): whose it is and who bought it.
  -- forgetVoucherPerson() clears them itself, because eraseMember()
  -- anonymises the member row in place.
  holder_account_id       uuid REFERENCES loyalty_members(id) ON DELETE SET NULL,
  buyer_account_id        uuid REFERENCES loyalty_members(id) ON DELETE SET NULL,
  activated_at            timestamptz,
  expires_at              timestamptz,
  last_used_at            timestamptz,
  ended_at                timestamptz,
  cancel_reason           text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, voucher_no),
  UNIQUE (tenant_id, code_hash)
);
CREATE INDEX IF NOT EXISTS vouchers_status_idx ON vouchers (tenant_id, status, expires_at);
CREATE INDEX IF NOT EXISTS vouchers_buyer_email_idx ON vouchers (tenant_id, buyer_email_hash) WHERE buyer_email_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS vouchers_recipient_email_idx ON vouchers (tenant_id, recipient_email_hash) WHERE recipient_email_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS vouchers_holder_idx ON vouchers (tenant_id, holder_account_id) WHERE holder_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS vouchers_buyer_account_idx ON vouchers (tenant_id, buyer_account_id) WHERE buyer_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS vouchers_sold_idx ON vouchers (tenant_id, sold_venue_id, activated_at);
CREATE INDEX IF NOT EXISTS vouchers_design_idx ON vouchers (tenant_id, design_id);
CREATE INDEX IF NOT EXISTS vouchers_sale_idx ON vouchers (sale_id) WHERE sale_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS voucher_history (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_id   uuid NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  -- A value kind (issue, redeem, credit, expire, reinstate, adjust, cancel)
  -- or a note, which moves nothing (amount and uses 0; shortfall records
  -- lost_pence: what an adjust past the balance couldn't take).
  kind         text NOT NULL CHECK (kind IN (
                 'issue', 'redeem', 'credit', 'expire', 'reinstate', 'adjust', 'cancel',
                 'extend', 'resend', 'reissue', 'recipient', 'printed', 'viewed', 'shortfall', 'frozen', 'unfrozen', 'forgotten')),
  amount_pence integer NOT NULL DEFAULT 0,
  uses         integer NOT NULL DEFAULT 0,
  lost_pence   integer NOT NULL DEFAULT 0 CHECK (lost_pence >= 0),
  source_kind  text CHECK (source_kind IS NULL OR source_kind IN (
                 'check', 'order', 'sale', 'hold', 'refund', 'payment', 'dispute', 'staff', 'expiry', 'batch')),
  source_id    text,
  venue_id     uuid REFERENCES venues(id) ON DELETE SET NULL,
  channel      text,
  created_by   text,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (kind IN ('issue', 'redeem', 'credit', 'expire', 'reinstate', 'adjust', 'cancel') OR (amount_pence = 0 AND uses = 0)),
  CHECK (kind = 'shortfall' OR lost_pence = 0)
);
CREATE INDEX IF NOT EXISTS voucher_history_voucher_idx ON voucher_history (tenant_id, voucher_id, created_at);
-- A hold takes once and gives back once; a check, order, sale, payment,
-- refund or dispute moves a voucher once.
CREATE UNIQUE INDEX IF NOT EXISTS voucher_history_once_idx ON voucher_history (voucher_id, kind, source_id)
  WHERE source_kind IN ('hold', 'refund', 'check', 'order', 'sale', 'payment', 'dispute');

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voucher_settings', 'voucher_designs', 'voucher_sales', 'vouchers', 'voucher_history'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;

-- ── The module (api/src/config/modules.js, group vouchers) ──────────────────
-- The switch for every existing tenant (new ones seed from MODULES). The
-- module is on; Vouchers itself starts switched off in voucher_settings.
INSERT INTO tenant_modules (tenant_id, module_key, is_enabled)
SELECT t.id, 'vouchers', true FROM tenants t
ON CONFLICT DO NOTHING;

-- Custom roles have no module defaults, so each takes the level it has on
-- loyalty (whoever runs the loyalty programme runs gift vouchers too). A
-- role given a vouchers level already keeps it. Loyalty offers no Use, so
-- nobody gets Use here: give it on Access > Roles.
UPDATE tenant_roles
   SET permissions = permissions || jsonb_build_object('vouchers',
         CASE WHEN permissions->>'loyalty' IN ('view', 'manage') THEN permissions->>'loyalty' ELSE 'none' END)
 WHERE NOT is_builtin
   AND NOT (permissions ? 'vouchers');

-- ── The menu link ───────────────────────────────────────────────────────────
-- The Gift vouchers page (/vouchers, admin/src/pages/Vouchers.jsx) in every
-- group's saved menu, straight after Loyalty (after Customers where there is
-- no Loyalty link); the links after it move down one. Skipped where the link
-- is already there or no anchor is. New groups and Reset to defaults take it
-- from shared/nav/vouchers.js. A second run changes nothing.
WITH anchors AS (
  SELECT DISTINCT ON (n.tenant_id) n.tenant_id, n.parent_id, n.sort_order
    FROM nav_items n
   WHERE n.route IN ('/loyalty', '/customers')
   ORDER BY n.tenant_id, (n.route = '/loyalty') DESC, n.sort_order
), bumped AS (
  UPDATE nav_items n SET sort_order = n.sort_order + 1
    FROM anchors a
   WHERE n.tenant_id = a.tenant_id
     AND n.parent_id IS NOT DISTINCT FROM a.parent_id
     AND n.sort_order > a.sort_order
     AND NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/vouchers')
  RETURNING 1
)
INSERT INTO nav_items (tenant_id, parent_id, kind, label, icon, route, module, sort_order, hidden_role_ids)
SELECT a.tenant_id, a.parent_id, 'link', 'Gift vouchers', 'Ticket', '/vouchers', 'vouchers', a.sort_order + 1, '{}'::uuid[]
  FROM anchors a
 WHERE NOT EXISTS (SELECT 1 FROM nav_items x WHERE x.tenant_id = a.tenant_id AND x.route = '/vouchers');
