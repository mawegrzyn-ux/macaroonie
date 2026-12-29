-- 433_ordering_delivery.sql
--
-- Online ordering delivers (29 Dec 2026; docs/claude/areas/ordering.md).
--
-- Per venue (ordering_settings, Ordering setup > Delivery):
--   delivery_enabled          guests may pick Delivery
--   delivery_areas            [{ id, name, postcodes: ['SG12', 'SG12 7', 'SG12 7AB'],
--                             fee_pence, min_order_pence | null }], the rule in shared/delivery.js
--   delivery_travel_mins      time on the road, on top of the ready time
--   max_deliveries_per_slot   deliveries at one time (with max_orders_per_slot, which counts every order)
--   delivery_pay_on_arrival   guests may pay the driver; otherwise a delivery is paid online
--   delivery_instructions     a line guests see
--   special_days              [{ date, name, windows: [{ open, close }] ([] = no orders), early }]:
--                             one date's own hours in place of the week's (New Year's Eve, a day
--                             closed); early = guests can order for it already, further ahead than
--                             max_days_ahead
--
-- Per order:
--   delivery                  { line1, line2, town, postcode, instructions, area_id, area_name,
--                             travel_mins } when fulfilment = 'delivery' (what was agreed when it was
--                             placed; wiped with the guest's other details)
--   delivery_fee_pence        the area's charge, also a line of charges and part of charges_pence
--
-- orders.fulfilment has taken 'delivery' since migration 122. No new table.

ALTER TABLE ordering_settings
  ADD COLUMN IF NOT EXISTS delivery_enabled        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_areas          jsonb   NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS delivery_travel_mins    int     NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS max_deliveries_per_slot int,
  ADD COLUMN IF NOT EXISTS delivery_pay_on_arrival boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_instructions   text,
  ADD COLUMN IF NOT EXISTS special_days            jsonb   NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS delivery           jsonb,
  ADD COLUMN IF NOT EXISTS delivery_fee_pence int NOT NULL DEFAULT 0;

-- The catch-up sweep sends an order for a later day to the kitchen on its day
-- (services/orderSvc.js catchUpOnlineOrders()): it finds them by when they are due.
CREATE INDEX IF NOT EXISTS orders_due_in_kitchen_idx ON orders (promised_at)
  WHERE status IN ('accepted', 'preparing');
