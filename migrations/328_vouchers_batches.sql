-- 328_vouchers_batches.sql
--
-- Gift vouchers step V4 (30 Nov 2026; docs/VOUCHERS.md sections 4, 8 and
-- 13, D24): printed card batches. A batch is a run of printed cards for a
-- print shop or a venue's own printer: `count` cards of one design, each a
-- voucher of form card made inactive (worthless until the till sells it, V6
-- and T1), with its own code (hash, sealed copy, last 4) and voucher number.
-- api/src/services/voucherSvc.js makeCards() is the one maker of inactive
-- cards; issueVoucher() stays the only place a voucher becomes active.
--
--   voucher_batches   the run: its design, name, how many cards, a fixed
--                     value (value_pence) or none (null: the till sets the
--                     value at the sale, within the design's amounts),
--                     made or cancelled (unsold cards cancelled, sold ones
--                     kept), who made it, and every download of its print
--                     files ([{ by, at, what, part }]: the files hold every
--                     card's code)
--   vouchers.batch_id the batch a card came from (the column is migration
--                     327's; its foreign key comes with its table here). A
--                     voucher in a batch is a printed card.
--
-- Beyond the plan's columns: cancelled_by and cancel_reason, kept with
-- cancelled_at for the record. Every table forces RLS. The batch's report
-- decision is in api/src/reports/catalogue/vouchers.js (decided out: its
-- cards are vouchers, reported as vouchers).

CREATE TABLE IF NOT EXISTS voucher_batches (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  design_id      uuid NOT NULL REFERENCES voucher_designs(id) ON DELETE RESTRICT,
  name           text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  count          integer NOT NULL CHECK (count BETWEEN 1 AND 1000),
  -- null: the value is set at the sale, within the design's amounts.
  value_pence    integer CHECK (value_pence IS NULL OR value_pence > 0),
  status         text NOT NULL DEFAULT 'made' CHECK (status IN ('made', 'cancelled')),
  made_by        text,
  made_at        timestamptz NOT NULL DEFAULT now(),
  -- Each download of a print file: { by, at, what: pdf | sheet | csv, part }.
  downloads      jsonb NOT NULL DEFAULT '[]'::jsonb,
  cancelled_at   timestamptz,
  cancelled_by   text,
  cancel_reason  text,
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS voucher_batches_tenant_idx ON voucher_batches (tenant_id, made_at);
CREATE INDEX IF NOT EXISTS voucher_batches_design_idx ON voucher_batches (tenant_id, design_id);

-- A card's batch. RESTRICT: a batch with cards is cancelled, never deleted.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_batch_id_fkey') THEN
    ALTER TABLE vouchers ADD CONSTRAINT vouchers_batch_id_fkey
      FOREIGN KEY (batch_id) REFERENCES voucher_batches(id) ON DELETE RESTRICT;
  END IF;
  -- Only a printed card comes from a batch.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vouchers_batch_card') THEN
    ALTER TABLE vouchers ADD CONSTRAINT vouchers_batch_card CHECK (batch_id IS NULL OR form = 'card');
  END IF;
END $$;
-- A batch's cards in number order (its print files, its detail).
CREATE INDEX IF NOT EXISTS vouchers_batch_idx ON vouchers (tenant_id, batch_id, voucher_no) WHERE batch_id IS NOT NULL;

-- ── Row-level security, forced (migration 176) ──────────────────────────────
ALTER TABLE voucher_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher_batches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON voucher_batches;
CREATE POLICY tenant_isolation ON voucher_batches
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
