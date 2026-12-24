-- 411_purchasing_invoices_credits.sql
--
-- Inventory wave 9, invoices and returns (docs/claude/areas/purchasing.md).

-- ── inventory.invoice-matching ───────────────────────────────
-- What the supplier's invoice charged for a line, in the line's packs, and which
-- of the invoice's lines (their places in purchase_invoices.lines) that was.
ALTER TABLE purchase_order_lines
  ADD COLUMN invoice_qty  numeric(12,3) CHECK (invoice_qty IS NULL OR invoice_qty >= 0),
  ADD COLUMN invoice_idxs integer[],
  -- inventory.no-order-more: booked in by someone who doesn't know what it cost; until a price is
  -- added it is no price paid (never £0 in the average).
  ADD COLUMN price_missing boolean NOT NULL DEFAULT false;
UPDATE purchase_order_lines SET price_missing = true
 WHERE quote_id IS NULL AND price = 0 AND COALESCE(invoice_price, 0) = 0 AND received_qty > 0;
CREATE INDEX purchase_order_lines_unpriced ON purchase_order_lines (tenant_id, po_id) WHERE price_missing;

-- A credit asked for without anything going back (charged for, never came; charged too much)
-- is a purchase_returns row of kind 'claim': the same sending, credit note and chasing, no stock move.
ALTER TABLE purchase_returns
  ADD COLUMN kind           text NOT NULL DEFAULT 'return' CHECK (kind IN ('return', 'claim')),
  ADD COLUMN invoice_id     uuid REFERENCES purchase_invoices(id) ON DELETE SET NULL,
  -- inventory.credit-notes-more: an email that certainly didn't leave is tried again by itself.
  ADD COLUMN send_tries     integer NOT NULL DEFAULT 0,
  ADD COLUMN send_next_at   timestamptz,
  ADD COLUMN send_asked_by  text,
  -- An email of it on its way now (claimed first, so it never goes twice).
  ADD COLUMN send_started_at timestamptz,
  ADD COLUMN chased_at      timestamptz,
  ADD COLUMN chased_by      text;
CREATE INDEX purchase_returns_send_next ON purchase_returns (send_next_at) WHERE send_next_at IS NOT NULL;
CREATE INDEX purchase_returns_send_started ON purchase_returns (send_started_at) WHERE send_started_at IS NOT NULL;

ALTER TABLE purchase_return_lines
  ALTER COLUMN po_line_id DROP NOT NULL,
  -- What of the invoice a claim's line is about ('short:<line>', 'over:<line>', 'line:<n>', 'delivery').
  ADD COLUMN claim_key text CHECK (claim_key IS NULL OR length(claim_key) BETWEEN 1 AND 80),
  ADD CONSTRAINT purchase_return_lines_what CHECK (po_line_id IS NOT NULL OR claim_key IS NOT NULL),
  DROP CONSTRAINT purchase_return_lines_return_id_po_line_id_key,
  DROP CONSTRAINT purchase_return_lines_reason_check,
  ADD CONSTRAINT purchase_return_lines_reason_check
    CHECK (reason IN ('damaged', 'wrong_item', 'short_dated', 'quality', 'other', 'short', 'overcharged', 'not_ordered', 'charge'));
CREATE UNIQUE INDEX purchase_return_lines_once ON purchase_return_lines (return_id, po_line_id) WHERE claim_key IS NULL;
CREATE UNIQUE INDEX purchase_return_lines_claim_once ON purchase_return_lines (return_id, claim_key) WHERE claim_key IS NOT NULL;

-- ── inventory.credit-notes-more ──────────────────────────────
-- A supplier's credit note Pepper read, kept as an invoice is, for the return it answers.
ALTER TABLE purchase_invoices
  ADD COLUMN kind      text NOT NULL DEFAULT 'invoice' CHECK (kind IN ('invoice', 'credit_note')),
  ADD COLUMN return_id uuid REFERENCES purchase_returns(id) ON DELETE CASCADE;
CREATE INDEX purchase_invoices_return ON purchase_invoices (tenant_id, return_id) WHERE return_id IS NOT NULL;
CREATE INDEX purchase_invoices_unused ON purchase_invoices (read_at) WHERE applied_at IS NULL;

-- How many days this supplier's credits may take before they are chased; null: 14.
ALTER TABLE suppliers
  ADD COLUMN credit_days integer CHECK (credit_days IS NULL OR credit_days BETWEEN 1 AND 180);

-- ── inventory.no-order-more ──────────────────────────────────
-- Who may book in a delivery without an order at one venue, or from one supplier, where it
-- isn't the group's answer (purchasing_settings.receive_without_order).
CREATE TABLE no_order_rules (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id    uuid        REFERENCES venues(id) ON DELETE CASCADE,
  supplier_id uuid        REFERENCES suppliers(id) ON DELETE CASCADE,
  who         text        NOT NULL CHECK (who IN ('off', 'anyone', 'approvers')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((venue_id IS NULL) <> (supplier_id IS NULL))
);
CREATE UNIQUE INDEX no_order_rules_one ON no_order_rules (tenant_id, COALESCE(venue_id, supplier_id));

ALTER TABLE no_order_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE no_order_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY no_order_rules_tenant ON no_order_rules
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');
