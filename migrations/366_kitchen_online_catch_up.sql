-- 366_kitchen_online_catch_up.sql
--
-- The online orders catch-up (19 Dec 2026; outstanding 283;
-- api/src/jobs/online-catch-up.js, services/orderSvc.js
-- catchUpOnlineOrders()): every minute it reads the online orders still in
-- the kitchen's hands, and whether each has had its confirmation and ready
-- emails (email_log, by order and type), across tenants. Two indexes so that
-- stays cheap as orders and the email log grow; the order email worker
-- (jobs/orderEmailWorker.js) looks up the same email_log rows before it
-- sends. Nothing else changes. Runs again safely.

CREATE INDEX IF NOT EXISTS orders_in_kitchen_idx ON orders (placed_at)
  WHERE status IN ('placed', 'accepted', 'preparing', 'ready');

CREATE INDEX IF NOT EXISTS email_log_order_idx ON email_log (order_id, template_type)
  WHERE order_id IS NOT NULL;
