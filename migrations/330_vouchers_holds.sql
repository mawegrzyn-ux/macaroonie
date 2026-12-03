-- 330_vouchers_holds.sql
--
-- Gift vouchers step V6 (30 Nov 2026; docs/VOUCHERS.md sections 4, 5, 6.1 to
-- 6.4, 6.6, 10 and 13): the device side. A till or kiosk asks the server to
-- reserve what it is about to put on a check, and the sequencer (from T1)
-- checks the event against that reservation by its ids, amounts and status
-- (shared/vouchers.js voucherProblem()), never by its clock. Nothing here
-- activates a voucher, and before T1 no device sends voucher events.
--
--   voucher_holds   a spend reserved on a voucher: money (an amount, for a
--                   payment on a check) or item (one use, for a discount on
--                   the check's covered lines). Taken under the voucher's row
--                   lock (voucherSvc reserveHold(): the voucher FOR UPDATE
--                   first, then its holds), so two holds never add up to more
--                   than the voucher has. reserved -> used (the event that
--                   put it on the check, used_event_id) | released.
--                   expires_at: 2 hours for a till; 30 minutes for a kiosk,
--                   kept to 24 hours once its order is paid (kept_at); an
--                   online order's (O1) its order's expiry plus 15 minutes.
--                   The minute job releases a reserved hold past it whose
--                   check (or order) never reached the cloud.
--   voucher_issues  a voucher sale reserved on a till check: a digital voucher
--                   made pending with its code and number, or a printed card
--                   taken from inactive. kind, form, amount and vat_rate are
--                   the sale's, which the till's voucher.added must match.
--                   reserved -> on_check (its event, event_id) -> done (the
--                   check closed, T1) | released (taken off, or not on a
--                   check in time: a digital voucher cancelled with no value,
--                   a card back to inactive). copy_to_buyer: the buyer asked
--                   for a copy of the email, queued when the sale activates.
--   voucher_tries   wrong or unknown codes counted in Postgres, so the count
--                   holds across PM2 processes (D14): a key per device
--                   ('device:<id>'), its failures in the window from
--                   window_from, and locked_until once there were too many
--                   (a kiosk 10 in 10 minutes, a till 30). W1 and W3 add
--                   their own keys (an address, a code, the tenant).
--
-- Departures from the plan's column list (docs/VOUCHERS.md 4):
-- voucher_issues.copy_to_buyer (the till's sale sheet asks for it, and the
-- emails are queued only when the sale activates at the check's close, T1);
-- updated_at on all three. Every table forces RLS.

CREATE TABLE IF NOT EXISTS voucher_holds (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_id      uuid NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('money', 'item')),
  -- money: what the payment takes; item: what the discount takes off the
  -- covered lines (their units' own dish price), and one use.
  amount_pence    integer NOT NULL CHECK (amount_pence > 0),
  uses            integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  channel         text NOT NULL CHECK (channel IN ('till', 'kiosk', 'online')),
  venue_id        uuid REFERENCES venues(id) ON DELETE CASCADE,
  -- The till's or kiosk's check (a ULID; it may not have reached the cloud
  -- yet) and the payment it is for; an item hold's lines on that check.
  check_id        text,
  payment_id      text,
  line_ids        jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- An online order (O1).
  order_id        uuid,
  device_id       uuid REFERENCES pos_devices(id) ON DELETE SET NULL,
  staff_id        uuid,
  status          text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'used', 'released')),
  used_event_id   text,
  reserved_at     timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  kept_at         timestamptz,
  used_at         timestamptz,
  released_at     timestamptz,
  release_reason  text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'money' OR uses = 1)
);
-- A voucher's live holds (available(), the reserve and the expiry).
CREATE INDEX IF NOT EXISTS voucher_holds_voucher_idx ON voucher_holds (tenant_id, voucher_id) WHERE status = 'reserved';
-- A check's holds (one payment holds once, a line is under one item voucher).
CREATE INDEX IF NOT EXISTS voucher_holds_check_idx ON voucher_holds (tenant_id, check_id) WHERE check_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS voucher_holds_order_idx ON voucher_holds (tenant_id, order_id) WHERE order_id IS NOT NULL;
-- What the minute job looks for.
CREATE INDEX IF NOT EXISTS voucher_holds_due_idx ON voucher_holds (expires_at) WHERE status = 'reserved';
-- One payment of a check takes one voucher, once (a reserve sent again finds it).
CREATE UNIQUE INDEX IF NOT EXISTS voucher_holds_payment_idx ON voucher_holds (tenant_id, check_id, payment_id)
  WHERE payment_id IS NOT NULL AND status <> 'released';

CREATE TABLE IF NOT EXISTS voucher_issues (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_id      uuid NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('money', 'item')),
  form            text NOT NULL CHECK (form IN ('digital', 'card')),
  amount_pence    integer NOT NULL CHECK (amount_pence > 0),
  -- Copied from the voucher's rules (an item voucher's VAT, SPV; null for
  -- money): the projection of the check takes it from here, so a wrong till
  -- payload can't put wrong VAT on the Z.
  vat_rate        numeric(5,2),
  venue_id        uuid REFERENCES venues(id) ON DELETE CASCADE,
  check_id        text NOT NULL,
  device_id       uuid REFERENCES pos_devices(id) ON DELETE SET NULL,
  staff_id        uuid,
  copy_to_buyer   boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'on_check', 'done', 'released')),
  event_id        text,
  expires_at      timestamptz NOT NULL,
  reserved_at     timestamptz NOT NULL DEFAULT now(),
  done_at         timestamptz,
  released_at     timestamptz,
  release_reason  text,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voucher_issues_voucher_idx ON voucher_issues (tenant_id, voucher_id);
CREATE INDEX IF NOT EXISTS voucher_issues_check_idx ON voucher_issues (tenant_id, check_id);
CREATE INDEX IF NOT EXISTS voucher_issues_due_idx ON voucher_issues (expires_at) WHERE status = 'reserved';

CREATE TABLE IF NOT EXISTS voucher_tries (
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key           text NOT NULL,
  failures      integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  window_from   timestamptz NOT NULL DEFAULT now(),
  locked_until  timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voucher_holds', 'voucher_issues', 'voucher_tries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on')$p$, t);
  END LOOP;
END $$;
