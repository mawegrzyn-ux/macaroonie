-- 448_cash_delivery_app_orders.sql
--
-- Deliveroo and Just Eat orders, sent to us once a day by another tool that
-- reads the restaurant's partner pages (POST /webhooks/delivery-apps). They
-- are records of past days: never the kitchen, never the live board.
--
--   delivery_app_links    one per venue: the key's hash (the key itself is
--                         shown once and never stored), whether it is on, when
--                         the trading day starts, and the cash-up mapping
--                         ({ income | takings | sc: { <field id>: [term] } },
--                         term = { sign, kind, ref: the app }).
--   delivery_app_pushes   each push as it came, stored before anything else.
--                         People's names are taken out after 30 days, the row
--                         goes after a year (services/deliveryAppsSvc.js).
--   delivery_app_days     one per venue, app and day reported: what the app
--                         itself said of the day. Amounts are null when it
--                         didn't say, which is never nought. unread_orders:
--                         the numbers of its orders that could not be read
--                         ('?' for one with no number), until they are.
--   delivery_app_orders   one per order, never deleted. Deliveroo's numbers
--                         are short and come round again, so an order is known
--                         by venue, app, number and the day it was placed.
--                         Amounts in pence, signed as sent, null when not shown.
--   delivery_app_refunds  refunds, which come days after their order and name
--                         it by its number only. seq: the nth of that order
--                         that day.

CREATE TABLE delivery_app_links (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id        uuid        NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
  key_hash        text        UNIQUE,
  key_hint        text,
  key_made_at     timestamptz,
  key_made_by     text,
  is_on           boolean     NOT NULL DEFAULT true,
  day_starts_at   text        NOT NULL DEFAULT '00:00' CHECK (day_starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  mappings        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  sent_as         text,
  last_push_at    timestamptz,
  last_error      text,
  last_error_at   timestamptz,
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE delivery_app_pushes (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id         uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  received_at      timestamptz NOT NULL DEFAULT now(),
  report_date      date,
  body             jsonb       NOT NULL,
  result           jsonb,
  error            text,
  names_cleared_at timestamptz
);
CREATE INDEX delivery_app_pushes_venue ON delivery_app_pushes (venue_id, received_at DESC);
CREATE INDEX delivery_app_pushes_clear ON delivery_app_pushes (received_at) WHERE names_cleared_at IS NULL;

CREATE TABLE delivery_app_days (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id         uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  source           text        NOT NULL CHECK (source IN ('deliveroo', 'just_eat')),
  report_date      date        NOT NULL,
  status           text        NOT NULL CHECK (status IN ('ok', 'signed_out', 'error')),
  orders_given     boolean     NOT NULL DEFAULT false,
  gross_pence      integer,
  net_pence        integer,
  app_orders       integer,
  app_cancelled    integer,
  refunds_given    boolean     NOT NULL DEFAULT false,
  unread_orders    text[]      NOT NULL DEFAULT '{}',
  unread_refunds   integer     NOT NULL DEFAULT 0,
  generated_at     timestamptz,
  received_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, source, report_date)
);

CREATE TABLE delivery_app_orders (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id           uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  source             text        NOT NULL CHECK (source IN ('deliveroo', 'just_eat')),
  order_number       text        NOT NULL,
  placed_on          date        NOT NULL,
  placed_at          timestamptz NOT NULL,
  status             text,
  service            text,
  payment            text,
  subtotal_pence     integer,
  delivery_fee_pence integer,
  service_fee_pence  integer,
  discount_pence     integer,
  stampcard_pence    integer,
  total_pence        integer,
  items              jsonb       NOT NULL DEFAULT '[]'::jsonb,
  report_date        date        NOT NULL,
  generated_at       timestamptz,
  missing_since      timestamptz,
  received_at        timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, source, order_number, placed_on)
);
CREATE INDEX delivery_app_orders_placed ON delivery_app_orders (venue_id, placed_at);
CREATE INDEX delivery_app_orders_report ON delivery_app_orders (venue_id, source, report_date);

CREATE TABLE delivery_app_refunds (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id          uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  source            text        NOT NULL CHECK (source IN ('deliveroo', 'just_eat')),
  order_number      text        NOT NULL,
  refunded_on       date        NOT NULL,
  seq               integer     NOT NULL DEFAULT 1,
  refunded_at       timestamptz NOT NULL,
  status            text,
  order_total_pence integer,
  refund_pence      integer,
  reason            text,
  report_date       date        NOT NULL,
  generated_at      timestamptz,
  received_at       timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, source, order_number, refunded_on, seq)
);
CREATE INDEX delivery_app_refunds_at ON delivery_app_refunds (venue_id, refunded_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['delivery_app_links', 'delivery_app_pushes', 'delivery_app_days', 'delivery_app_orders', 'delivery_app_refunds']
  LOOP
    EXECUTE format('CREATE INDEX %I ON %I (tenant_id)', t || '_tenant', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid OR current_setting(''app.bypass_rls'', true) = ''on'')', t || '_tenant', t);
  END LOOP;
END $$;
SELECT venue_policy('delivery_app_links', 'venue');
SELECT venue_policy('delivery_app_pushes', 'venue');
SELECT venue_policy('delivery_app_days', 'venue');
SELECT venue_policy('delivery_app_orders', 'venue');
SELECT venue_policy('delivery_app_refunds', 'venue');
SELECT practice_policy('delivery_app_links');
SELECT practice_policy('delivery_app_pushes');
SELECT practice_policy('delivery_app_days');
SELECT practice_policy('delivery_app_orders');
SELECT practice_policy('delivery_app_refunds');

ALTER TABLE cash_daily_reports
  ADD COLUMN delivery_apps_filled_at timestamptz,
  ADD COLUMN delivery_apps_filled_by text;
