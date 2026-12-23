-- 408_purchasing_wave8b.sql
--
-- Inventory wave 8, ordering from suppliers, second part (23 Dec 2026):
--
--   inventory.email-po-background: an order's email goes in the background.
--     purchase_order_emails holds one row for each time someone asked for it to be
--     sent; the job claims a row (waiting -> sending) before it sends, and a row is
--     only ever claimed once, so a job that runs twice never emails an order twice.
--       waiting  asked for, not sent yet          sending  claimed: being sent
--       sent     the provider took it             failed   it didn't go, and why
--       unsure   it may have gone (cut off while sending): a person checks
--       dropped  no longer wanted (cancelled, or marked sent by hand meanwhile)
--   inventory.approval-rules: purchasing_settings.place_up_to, the order value (ex
--     VAT) someone with Purchasing Manage but no Purchasing approval may place
--     themselves; null (every group today): their orders always ask.
--   inventory.delivery-details-more: purchase_orders.sent_details, the delivery
--     phone, slot, account and lines the supplier was sent.
--   inventory.shared-device-order-form: supply_orders.requested_device_id, the
--     shared device a request was sent from, so only that one offers to take it back
--     before anyone has given their PIN.

CREATE TABLE purchase_order_emails (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  po_id       uuid        NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  status      text        NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'sent', 'failed', 'unsure', 'dropped')),
  asked_by    text,
  asked_at    timestamptz NOT NULL DEFAULT now(),
  claimed_at  timestamptz,
  finished_at timestamptz,
  sent_to     text,
  error       text
);
CREATE INDEX purchase_order_emails_po ON purchase_order_emails (tenant_id, po_id, asked_at DESC);
-- One email of an order on its way at a time: a second tap finds the first.
CREATE UNIQUE INDEX purchase_order_emails_open ON purchase_order_emails (po_id) WHERE status IN ('waiting', 'sending');
CREATE INDEX purchase_order_emails_due ON purchase_order_emails (asked_at) WHERE status IN ('waiting', 'sending');

ALTER TABLE purchase_order_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_emails FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_order_emails_tenant ON purchase_order_emails
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

ALTER TABLE purchasing_settings ADD COLUMN place_up_to numeric(12,2) CHECK (place_up_to > 0);
ALTER TABLE purchase_orders ADD COLUMN sent_details jsonb;
ALTER TABLE supply_orders ADD COLUMN requested_device_id uuid REFERENCES shared_devices(id) ON DELETE SET NULL;
