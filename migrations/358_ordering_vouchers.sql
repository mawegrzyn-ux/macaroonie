-- 358_ordering_vouchers.sql
--
-- Gift vouchers at the online checkout (docs/VOUCHERS.md 6.7, step O1;
-- 18 Dec 2026). A guest types up to two money voucher codes in the
-- checkout's Gift voucher box; createOrder() holds what each takes
-- (voucher_holds with order_id, migration 330) and writes an order_payments
-- row with gateway 'gift_voucher' for it (order_payments.gateway is free
-- text, so no constraint changes).
--
--   orders.voucher_pence        what the gift vouchers pay of the order (the
--                               card or the counter pays the rest)
--   orders.voucher_settled_key  status:payment_status:refunded the vouchers
--                               were last settled at (settleOrderVouchers(),
--                               as loyalty_settled_key); the minute job
--                               settles an order whose key differs
--
-- Runs again safely.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS voucher_pence integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS voucher_settled_key text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_voucher_pence_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_voucher_pence_check CHECK (voucher_pence >= 0);
  END IF;
END $$;

-- The minute job's candidates: orders a voucher paid for, newest first.
CREATE INDEX IF NOT EXISTS orders_voucher_idx ON orders (created_at) WHERE voucher_pence > 0;
