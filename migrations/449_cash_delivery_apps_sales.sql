-- 449_cash_delivery_apps_sales.sql
--
-- Deliveroo and Just Eat orders (migration 448) reach sales by channel, the
-- forecast, stock usage, food cost, reports and the Online orders page.
--
--   delivery_app_links.rung_up_on_till   whether the venue also rings these
--         orders up on a till. null, not said: they count in no sales figure
--         and take nothing off stock, so nothing can count twice; false: they
--         do; true: the till's sale does. Cash-up's own fill is as it was.
--   delivery_app_orders.kind             what the app's status means
--         (statusKind() in shared/deliveryApps.js, the one rule, written when
--         an order is stored): only 'sale' counts. Filled here once for the
--         orders already in, by the same words.
--   delivery_app_refunds.counts          refundCounts(), the same way.
--   delivery_app_days.several_days       the report held orders of other days
--         too (a week sent at once): the app's own totals in it aren't this
--         day's, so they are not known.
--   gloriafood_map_rules.source          which names a rule is for: GloriaFood's,
--         or Deliveroo's and Just Eat's (one list for the two).

ALTER TABLE delivery_app_links ADD COLUMN rung_up_on_till boolean;

ALTER TABLE delivery_app_orders ADD COLUMN kind text NOT NULL DEFAULT 'unknown'
  CHECK (kind IN ('sale', 'cancelled', 'rejected', 'refunded', 'unknown'));
UPDATE delivery_app_orders o SET kind = CASE
    WHEN s.w = '' THEN 'unknown'
    WHEN s.w ~ '\m(partial|partially|partly|part) refund' THEN 'sale'
    WHEN s.w ~ '\mrefund' THEN 'refunded'
    WHEN s.w ~ '\mcancel' THEN 'cancelled'
    WHEN s.w ~ '\m(reject|declin|fail|missed|undeliver|not accepted|not delivered)' THEN 'rejected'
    WHEN s.w ~ '\mnot\M' THEN 'unknown'
    WHEN s.w ~ '\m(delivered|complete|completed|collected|picked up|accepted|confirmed|preparing|in progress|ready|on its way|on the way|out for delivery|dispatched)\M' THEN 'sale'
    ELSE 'unknown' END
  FROM (SELECT id, btrim(regexp_replace(lower(COALESCE(status, '')), '[^a-z]+', ' ', 'g')) AS w FROM delivery_app_orders) s
 WHERE s.id = o.id;

ALTER TABLE delivery_app_refunds ADD COLUMN counts boolean NOT NULL DEFAULT true;
UPDATE delivery_app_refunds
   SET counts = NOT (regexp_replace(lower(COALESCE(status, '')), '[^a-z]+', ' ', 'g') ~ '\m(reject|declin|denied|disput|pending|cancel|not)');

ALTER TABLE delivery_app_days ADD COLUMN several_days boolean NOT NULL DEFAULT false;
-- Reports already in: one whose orders are of other calendar days as well.
UPDATE delivery_app_days d SET several_days = true, gross_pence = NULL, net_pence = NULL, app_orders = NULL, app_cancelled = NULL
 WHERE EXISTS (SELECT 1 FROM delivery_app_orders o
                WHERE o.venue_id = d.venue_id AND o.source = d.source AND o.report_date = d.report_date
                  AND (o.placed_on < d.report_date OR o.placed_on > d.report_date + 1));

ALTER TABLE gloriafood_map_rules ADD COLUMN source text NOT NULL DEFAULT 'gloriafood' CHECK (source IN ('gloriafood', 'delivery_apps'));
DROP INDEX gloriafood_map_rules_ref;
CREATE UNIQUE INDEX gloriafood_map_rules_ref ON gloriafood_map_rules (tenant_id, source, venue_id, what, ref) NULLS NOT DISTINCT;

ALTER TABLE dish_cost_days DROP CONSTRAINT IF EXISTS dish_cost_days_channel_check;
ALTER TABLE dish_cost_days ADD CONSTRAINT dish_cost_days_channel_check
  CHECK (channel IN ('till', 'kiosk', 'online', 'imported', 'gloriafood', 'delivery', 'remake'));
