-- 445_ordering_phone_orders.sql
--
-- Phone orders (docs/TEXT_MESSAGES.md 5, 31 Dec 2026): staff take an online
-- order at the till while the guest is on the phone, and the guest pays through
-- a link sent by text. It is an online order (orders.channel 'phone') that waits
-- for its payment longer than one made on the website.
--
--   ordering_settings.phone_orders    the venue takes them, whether or not guests
--                                     can order on the website
--   ordering_settings.phone_pay_mins  how long a link can be paid
--   orders.pay_by      until when it can be paid (NULL: the website's half hour)
--   orders.taken_by    who took it at the till
--   orders.basket      the dishes as they were picked, to change it before it is paid
--   orders.replaces_id the unpaid order this one took the place of
--   text_links, text_messages  a link or a text may be about an order
--   pos_roles          'phone_orders': who may take one; every role to begin with

ALTER TABLE ordering_settings ADD COLUMN IF NOT EXISTS phone_orders boolean NOT NULL DEFAULT false;
ALTER TABLE ordering_settings ADD COLUMN IF NOT EXISTS phone_pay_mins int NOT NULL DEFAULT 30 CHECK (phone_pay_mins BETWEEN 5 AND 240);

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_channel_check;
ALTER TABLE orders ADD  CONSTRAINT orders_channel_check CHECK (channel IN ('web', 'pos', 'table_qr', 'phone'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_by      timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS taken_by    text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS basket      jsonb;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS replaces_id uuid REFERENCES orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS orders_phone_recent ON orders (venue_id, created_at DESC) WHERE channel = 'phone';
-- The till's own key: the same tap sent twice is one order.
CREATE UNIQUE INDEX IF NOT EXISTS orders_phone_key ON orders (venue_id, (consent->'phone'->>'key')) WHERE channel = 'phone';

ALTER TABLE text_links ALTER COLUMN booking_id DROP NOT NULL;
ALTER TABLE text_links ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE text_links ADD CONSTRAINT text_links_one CHECK (num_nonnulls(booking_id, order_id) = 1);
CREATE INDEX IF NOT EXISTS text_links_order ON text_links (order_id) WHERE order_id IS NOT NULL;

ALTER TABLE text_messages DROP CONSTRAINT IF EXISTS text_messages_kind_check;
ALTER TABLE text_messages ADD  CONSTRAINT text_messages_kind_check CHECK (kind IN ('test', 'booking_made', 'booking_day', 'order_pay'));
ALTER TABLE text_messages ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS text_messages_order ON text_messages (order_id) WHERE order_id IS NOT NULL;

UPDATE pos_roles SET permissions = permissions || '{"phone_orders": true}'::jsonb WHERE NOT (permissions ? 'phone_orders');
