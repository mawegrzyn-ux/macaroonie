-- 420_stock_central_kitchen.sql
--
-- A central kitchen that supplies the venues (docs/INVENTORY.md 6.5). None to
-- begin with. Nothing here moves stock: food is made with stock_production and
-- travels as a stock_transfers transfer, and what was sent and arrived of a
-- request is read from its transfers (shared/centralKitchen.js).
--
--   central_kitchens        a venue that supplies others; its days, notice and
--                           time to ask by under a supplier's names, on its clock
--   central_kitchen_items   what it supplies; keep_base: what it keeps back for itself
--   central_kitchen_venues  whom it supplies
--   kitchen_asks            what a venue asked it for, for a day (from: the kitchen,
--                           to: who asked). version goes up with every change, send and
--                           cancel. settled_at: all of it is sent (worked out,
--                           settleAsk()); closed_at: a person said nothing more is
--                           coming, closed_with the transfer they said it on
--   stock_transfers.ask_id  the request a transfer was sent for

CREATE TABLE central_kitchens (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id       uuid        NOT NULL UNIQUE REFERENCES venues(id) ON DELETE CASCADE,
  is_active      boolean     NOT NULL DEFAULT true,
  delivery_days  smallint[]  NOT NULL DEFAULT '{}' CHECK (delivery_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  lead_days      integer     NOT NULL DEFAULT 1 CHECK (lead_days BETWEEN 0 AND 14),
  cutoff_time    time,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     text
);
CREATE INDEX central_kitchens_tenant ON central_kitchens (tenant_id);

CREATE TABLE central_kitchen_items (
  kitchen_id  uuid          NOT NULL REFERENCES central_kitchens(id) ON DELETE CASCADE,
  item_id     uuid          NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  tenant_id   uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sort_order  integer       NOT NULL DEFAULT 0,
  keep_base   numeric(16,4) CHECK (keep_base IS NULL OR keep_base > 0),
  PRIMARY KEY (kitchen_id, item_id)
);
CREATE INDEX central_kitchen_items_item ON central_kitchen_items (tenant_id, item_id);

CREATE TABLE central_kitchen_venues (
  kitchen_id  uuid NOT NULL REFERENCES central_kitchens(id) ON DELETE CASCADE,
  venue_id    uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  PRIMARY KEY (kitchen_id, venue_id)
);
CREATE INDEX central_kitchen_venues_venue ON central_kitchen_venues (tenant_id, venue_id);

CREATE TABLE kitchen_asks (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kitchen_id     uuid        NOT NULL REFERENCES central_kitchens(id) ON DELETE CASCADE,
  from_venue_id  uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  to_venue_id    uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  day            date        NOT NULL,
  note           text        CHECK (note IS NULL OR length(note) <= 500),
  version        integer     NOT NULL DEFAULT 1,
  asked_at       timestamptz NOT NULL DEFAULT now(),
  asked_by       text,
  changed_at     timestamptz,
  changed_by     text,
  cancelled_at   timestamptz,
  cancelled_by   text,
  settled_at     timestamptz,
  closed_at      timestamptz,
  closed_by      text,
  closed_note    text        CHECK (closed_note IS NULL OR length(closed_note) <= 500),
  closed_with    uuid        REFERENCES stock_transfers(id) ON DELETE SET NULL,
  save_key       uuid,
  save_hash      text,
  CHECK (from_venue_id <> to_venue_id)
);
CREATE INDEX kitchen_asks_kitchen ON kitchen_asks (tenant_id, from_venue_id, day);
CREATE INDEX kitchen_asks_asker ON kitchen_asks (tenant_id, to_venue_id, day);
CREATE UNIQUE INDEX kitchen_asks_save_key ON kitchen_asks (tenant_id, to_venue_id, save_key) WHERE save_key IS NOT NULL;

CREATE TABLE kitchen_ask_lines (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ask_id      uuid          NOT NULL REFERENCES kitchen_asks(id) ON DELETE CASCADE,
  item_id     uuid          NOT NULL REFERENCES inv_items(id) ON DELETE CASCADE,
  sort_order  integer       NOT NULL DEFAULT 0,
  qty         numeric(16,4) NOT NULL CHECK (qty > 0),
  unit        text          NOT NULL,
  qty_base    numeric(16,4) NOT NULL CHECK (qty_base > 0),
  UNIQUE (ask_id, item_id)
);
CREATE INDEX kitchen_ask_lines_item ON kitchen_ask_lines (tenant_id, item_id);

ALTER TABLE stock_transfers ADD COLUMN ask_id uuid REFERENCES kitchen_asks(id) ON DELETE SET NULL;
CREATE INDEX stock_transfers_ask ON stock_transfers (ask_id) WHERE ask_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['central_kitchens', 'central_kitchen_items', 'central_kitchen_venues', 'kitchen_asks', 'kitchen_ask_lines']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($f$CREATE POLICY %I ON %I
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
             OR current_setting('app.bypass_rls', true) = 'on')$f$, t || '_tenant', t);
  END LOOP;
END $$;

-- For someone limited to certain venues (docs/VENUE_ACCESS.md).
SELECT venue_policy('central_kitchens', 'shared');
SELECT venue_policy('central_kitchen_items', 'shared');
SELECT venue_policy('central_kitchen_venues', 'venue');
SELECT venue_policy('kitchen_asks', 'ends');
SELECT venue_policy('kitchen_ask_lines', 'parent', 'ask_id', 'kitchen_asks');
