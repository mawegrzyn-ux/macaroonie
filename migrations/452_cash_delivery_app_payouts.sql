-- 452_cash_delivery_app_payouts.sql
--
-- The rest of Deliveroo and Just Eat's daily report (migration 448) that is
-- read: its reviews, which go to the Reviews page under To check (reviews,
-- source 'push'), and the latest weekly invoice.
--
--   delivery_app_invoices              one row per venue, app and invoice number,
--         amounts as the app shows them (null: not shown). in_bank_*: what a
--         person saw arrive in the bank, and when; nothing fills it by itself.
--   delivery_app_pushes.extras_read_at  when a report's reviews and invoice were
--         read. null on the ones from before: the job delivery-apps-clear reads them.
--   delivery_app_links.removed_reviews  the keys (a hash, no words) of sent reviews somebody
--         deleted, so that the next report doesn't bring them back.

CREATE TABLE delivery_app_invoices (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id         uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  source           text        NOT NULL CHECK (source IN ('deliveroo', 'just_eat')),
  number           text        NOT NULL,
  period_start     date,
  period_end       date,
  issued_on        date,
  payout_on        date,
  orders           integer,
  sales_pence      integer,
  commission_pence integer,
  ads_pence        integer,
  vat_pence        integer,
  invoice_pence    integer,
  payout_pence     integer,
  generated_at     timestamptz,
  in_bank_pence    integer,
  in_bank_on       date,
  in_bank_by       text,
  in_bank_at       timestamptz,
  received_at      timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, source, number),
  CHECK ((in_bank_pence IS NULL) = (in_bank_on IS NULL))
);
CREATE INDEX delivery_app_invoices_tenant ON delivery_app_invoices (tenant_id);
ALTER TABLE delivery_app_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_app_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY delivery_app_invoices_tenant ON delivery_app_invoices
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
SELECT venue_policy('delivery_app_invoices', 'venue');
SELECT practice_policy('delivery_app_invoices');

ALTER TABLE delivery_app_pushes ADD COLUMN extras_read_at timestamptz;
CREATE INDEX delivery_app_pushes_extras ON delivery_app_pushes (received_at) WHERE extras_read_at IS NULL;
ALTER TABLE delivery_app_links ADD COLUMN removed_reviews text[] NOT NULL DEFAULT '{}';
