-- 403_stock_wave6.sql
--
-- Inventory wave 6, counts, waste and transfers (23 Dec 2026; docs/INVENTORY.md
-- 6.2 to 6.4, 10.3, 10.5; docs/claude/outstanding/stock.md items 72, 73, 75).

-- inventory.transfers-more: a transfer received in two goes. Each time some of
-- it arrives is a receipt with its moment and who took it in; a line's
-- received_base stays the sum of its receipts (null until anything arrived).
-- The transfer stays in transit (status sent) until the last receipt, which
-- marks it received: what never came is lost in transit at the sender, as
-- before. Cancelled as a mistake (cancel_mistake): it never left, so it
-- moves nothing at either end; cancelled otherwise, what hadn't arrived comes
-- back to the sender when it was cancelled. A sent transfer nothing has
-- arrived of can be changed (edited_at, edited_by).
CREATE TABLE stock_transfer_receipts (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  transfer_id  uuid        NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  received_at  timestamptz NOT NULL DEFAULT now(),
  received_by  text,
  note         text        CHECK (note IS NULL OR length(note) <= 500),
  final        boolean     NOT NULL DEFAULT false
);
CREATE INDEX stock_transfer_receipts_transfer ON stock_transfer_receipts (tenant_id, transfer_id, received_at);

ALTER TABLE stock_transfer_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfer_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_transfer_receipts_tenant ON stock_transfer_receipts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE stock_transfer_receipt_lines (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid          NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  receipt_id  uuid          NOT NULL REFERENCES stock_transfer_receipts(id) ON DELETE CASCADE,
  line_id     uuid          NOT NULL REFERENCES stock_transfer_lines(id) ON DELETE CASCADE,
  qty         numeric(16,4) NOT NULL CHECK (qty >= 0),
  unit        text          NOT NULL CHECK (length(unit) BETWEEN 1 AND 80),
  qty_base    numeric(16,4) NOT NULL CHECK (qty_base >= 0),
  UNIQUE (receipt_id, line_id)
);
CREATE INDEX stock_transfer_receipt_lines_line ON stock_transfer_receipt_lines (tenant_id, line_id);

ALTER TABLE stock_transfer_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_transfer_receipt_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_transfer_receipt_lines_tenant ON stock_transfer_receipt_lines
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

-- Transfers received before keep one receipt each, so every line's moves read receipts.
INSERT INTO stock_transfer_receipts (tenant_id, transfer_id, received_at, received_by, note, final)
SELECT t.tenant_id, t.id, t.received_at, t.received_by, t.receive_note, true
  FROM stock_transfers t
 WHERE t.status = 'received' AND t.received_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM stock_transfer_receipts r WHERE r.transfer_id = t.id);
INSERT INTO stock_transfer_receipt_lines (tenant_id, receipt_id, line_id, qty, unit, qty_base)
SELECT l.tenant_id, r.id, l.id, COALESCE(l.received_qty, l.received_base), COALESCE(l.received_unit, 'base'), l.received_base
  FROM stock_transfer_lines l
  JOIN stock_transfer_receipts r ON r.transfer_id = l.transfer_id AND r.tenant_id = l.tenant_id
 WHERE l.received_base IS NOT NULL
ON CONFLICT (receipt_id, line_id) DO NOTHING;

ALTER TABLE stock_transfers
  ADD COLUMN cancel_mistake boolean NOT NULL DEFAULT false,
  ADD COLUMN edited_at      timestamptz,
  ADD COLUMN edited_by      text;

-- inventory.waste-options: a dish logged with its options, a meal deal with the dishes that
-- were in it (each with its options), as the till's voids carry them: kept with the entry
-- ([{ option_id, qty, label }], [{ dish_id, name, options }]) to show what was logged.
ALTER TABLE stock_waste
  ADD COLUMN options jsonb,
  ADD COLUMN picks   jsonb;

-- inventory.stock-person: who started, submitted and approved a count, and who counted each
-- line, kept as a reference that outlives a changed sign-in email (user:<users.id>, or
-- staff:<id> for a till PIN person, who may now count on a shared device) beside the name
-- shown. The second person rule compares these too.
ALTER TABLE stock_counts
  ADD COLUMN started_ref   text,
  ADD COLUMN submitted_ref text,
  ADD COLUMN approved_ref  text;
ALTER TABLE stock_count_lines ADD COLUMN counted_ref text;

-- inventory.count-lists-rota: a key-item list is the group's (venue_id null, counted at any
-- venue) or one venue's own; a key count keeps its list's items as they were when it started
-- (key_item_ids), so an item added to the list while counting waits for the next count.
ALTER TABLE stock_key_lists ADD COLUMN venue_id uuid REFERENCES venues(id) ON DELETE CASCADE;
DROP INDEX IF EXISTS stock_key_lists_name;
CREATE UNIQUE INDEX stock_key_lists_name ON stock_key_lists (tenant_id, COALESCE(venue_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
ALTER TABLE stock_counts ADD COLUMN key_item_ids uuid[];

-- The count rota: a venue counts on any weekdays, each day a full count or a key-item list's.
-- It replaces the one count day a venue had (count_weekday, count_kind, key_list_id), copied
-- over. A list deleted takes its days off the rota. A day counted late (after its day, before
-- the next count of its kind) is chased on Today, at the venue.
CREATE TABLE stock_count_rota (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  venue_id     uuid        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  weekday      smallint    NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  kind         text        NOT NULL CHECK (kind IN ('full', 'key')),
  key_list_id  uuid        REFERENCES stock_key_lists(id) ON DELETE CASCADE,
  CHECK ((kind = 'key') = (key_list_id IS NOT NULL)),
  UNIQUE (venue_id, weekday)
);
CREATE INDEX stock_count_rota_venue ON stock_count_rota (tenant_id, venue_id);

ALTER TABLE stock_count_rota ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_count_rota FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_count_rota_tenant ON stock_count_rota
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
         OR current_setting('app.bypass_rls', true) = 'on');

INSERT INTO stock_count_rota (tenant_id, venue_id, weekday, kind, key_list_id)
SELECT s.tenant_id, s.venue_id, s.count_weekday, CASE WHEN s.count_kind = 'key' AND s.key_list_id IS NOT NULL THEN 'key' ELSE 'full' END,
       CASE WHEN s.count_kind = 'key' THEN s.key_list_id END
  FROM stock_venue_settings s
 WHERE s.count_weekday IS NOT NULL
ON CONFLICT (venue_id, weekday) DO NOTHING;

ALTER TABLE stock_venue_settings
  DROP COLUMN count_weekday,
  DROP COLUMN count_kind,
  DROP COLUMN key_list_id;

-- inventory.count-moment: a count taken mid-trading splits that day's sales. What sold before
-- the count (before_qty, in the item's base unit, part of qty_base) sits on the ledger at the
-- last sale before it (before_at), inside the count; the rest at the day's last sale, as
-- before. Null when no count fell between the day's first and last sale.
ALTER TABLE stock_usage_days
  ADD COLUMN before_qty numeric(16,4),
  ADD COLUMN before_at  timestamptz;

-- When a count was first submitted: a delivery booked in after it is never pulled into the count
-- (inventory.count-moment), even when a line is fixed after the count is sent back.
ALTER TABLE stock_counts ADD COLUMN first_submitted_at timestamptz;
-- When a rota day was set: Today chases a missed count only from then.
ALTER TABLE stock_count_rota ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
