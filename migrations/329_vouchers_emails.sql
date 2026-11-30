-- 329_vouchers_emails.sql
--
-- Gift vouchers step V5 (30 Nov 2026; docs/VOUCHERS.md sections 4, 8 and
-- 13): the voucher emails. Each row is one email to send, or sent: the
-- buyer's copy (for a gift emailed to someone else, a receipt with no code,
-- D15), the voucher delivered to its holder, or the voucher sent again (Use,
-- to the address on file, or after a new code). The minute job
-- (api/src/jobs/vouchers.js, services/voucherEmails.js sendDueEmails())
-- sends the due ones once across PM2 processes: it claims them under a row
-- lock (FOR UPDATE SKIP LOCKED) by moving due_at on, then sends, then
-- stamps sent_at; a failure is tried again later (tries, last_error) and
-- given up after a few (failed_at). The code is never stored here: the job
-- reads it sealed from the voucher at the moment it sends.
--
--   kind       buyer | recipient | resend
--   to_role    whose address: buyer or recipient (a forget clears by it)
--   to_secret  the address, sealed (services/vault.js SEALED, this step);
--              cleared once sent, given up or forgotten
--   to_hint    s***@example.com, all the office sees
--   due_at     when it is sent: a gift's recipient at the settings' send
--              hour on its send date in the selling venue's time (D25),
--              else at once; moved on while one process sends it and after
--              a failed try
--
-- Departures from the plan's column list (docs/VOUCHERS.md 4): to_role,
-- failed_at and created_by are added. Every table forces RLS.

CREATE TABLE IF NOT EXISTS voucher_emails (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  voucher_id  uuid NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  sale_id     uuid REFERENCES voucher_sales(id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN ('buyer', 'recipient', 'resend')),
  to_role     text NOT NULL CHECK (to_role IN ('buyer', 'recipient')),
  to_secret   text,
  to_hint     text,
  due_at      timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  tries       integer NOT NULL DEFAULT 0 CHECK (tries >= 0),
  last_error  text,
  failed_at   timestamptz,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- What the minute job looks for: emails not sent yet, by when they are due.
CREATE INDEX IF NOT EXISTS voucher_emails_due_idx ON voucher_emails (due_at) WHERE sent_at IS NULL;
-- A voucher's emails (the office's drawer, the resend cap).
CREATE INDEX IF NOT EXISTS voucher_emails_voucher_idx ON voucher_emails (tenant_id, voucher_id, created_at);

-- ── Row-level security, forced (migration 176) ──────────────────────────────
ALTER TABLE voucher_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE voucher_emails FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON voucher_emails;
CREATE POLICY tenant_isolation ON voucher_emails
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');
