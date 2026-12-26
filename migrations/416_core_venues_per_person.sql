-- 416: which venues a login can see and work at (docs/VENUE_ACCESS.md,
-- inventory.venues-per-person). Nobody is limited to begin with.
--
-- Someone limited to certain venues has app.venue_ids set in every transaction
-- made for them (config/db.js); the restrictive policies here then let through
-- only rows of those venues. Empty (everyone else, jobs, devices) lets
-- everything through, and keeps today's query plans: the first comparison is
-- one the planner takes as nearly always true.

-- Every table is locked for a moment. Behind a long read, wait 4 seconds at most
-- and let go of all of them: the runner tries again (api/scripts/migrate.js).
SET LOCAL lock_timeout = '4s';

ALTER TABLE users ADD COLUMN venues_limited boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN users.venues_limited IS 'true: only the venues in user_venues (none listed = no venue). Not used for an owner or admin.';

CREATE TABLE user_venues (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  venue_id   uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);
CREATE INDEX user_venues_tenant_idx ON user_venues (tenant_id, venue_id);
ALTER TABLE user_venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_venues FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_venues
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR current_setting('app.bypass_rls', true) = 'on');

-- The venues of the person this transaction is for, or null for every venue.
-- NULLIF: Postgres leaves '' behind once a transaction's setting has ended.
CREATE FUNCTION venue_limit() RETURNS uuid[] LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.venue_ids', true), '')::uuid[] $$;

CREATE FUNCTION venue_limit_word() RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN NULLIF(current_setting('app.venue_ids', true), '') IS NULL THEN 'every' ELSE 'some' END $$;

-- Whether a parent row is seen, through its own policies.
CREATE FUNCTION venue_sees(tbl text, col text, id anyelement) RETURNS boolean LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
DECLARE found_one boolean;
BEGIN
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE %I = $1)', tbl, col) INTO found_one USING id;
  RETURN found_one;
END $$;

-- Gives a table its class (api/src/config/venueTables.js says what each means).
-- A new table calls it in its own migration.
CREATE FUNCTION venue_policy(tbl text, class text, col text DEFAULT 'venue_id', parent text DEFAULT NULL, no_parent_seen boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  every_venue constant text := '(SELECT venue_limit_word()) <> ''some''';
  mine text := format('%I = ANY ((SELECT venue_limit())::uuid[])', col);
  none text := format('%I IS NULL', col);
  seen text;
  written text;
  pk text := 'id';
BEGIN
  IF class = 'venue' THEN seen := mine; written := mine;
  ELSIF class = 'every' THEN seen := none || ' OR ' || mine; written := mine;
  ELSIF class = 'open' THEN seen := none || ' OR ' || mine; written := seen;
  ELSIF class = 'unknown' THEN seen := mine; written := none || ' OR ' || mine;
  ELSIF class = 'hidden' THEN seen := 'false'; written := 'false';
  ELSIF class = 'shared' THEN seen := 'true'; written := 'false';
  ELSIF class = 'ends' THEN
    seen := 'from_venue_id = ANY ((SELECT venue_limit())::uuid[]) OR to_venue_id = ANY ((SELECT venue_limit())::uuid[])';
    written := seen;
  ELSIF class = 'scope' THEN
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS venue_scope uuid[] DEFAULT venue_limit()', tbl);
    seen := 'venue_scope <@ (SELECT venue_limit())'; written := seen;
  ELSIF class = 'parent' THEN
    IF parent = 'stock_void_waste' THEN pk := 'line_id'; END IF;
    seen := format('venue_sees(%L, %L, %I)', parent, pk, col);
    IF no_parent_seen THEN seen := none || ' OR ' || seen; END IF;
    written := seen;
  ELSE RAISE EXCEPTION 'venue_policy: no class %', class;
  END IF;
  EXECUTE format('CREATE POLICY venue_limit ON %I AS RESTRICTIVE USING (%s OR %s) WITH CHECK (%s OR %s)',
                 tbl, every_venue, seen, every_venue, written);
  -- What every venue shares is never deleted; changing it fails the check above, out loud.
  IF class IN ('every', 'shared') THEN
    EXECUTE format('CREATE POLICY venue_limit_delete ON %I AS RESTRICTIVE FOR DELETE USING (%s OR %s)', tbl, every_venue,
                   CASE WHEN class = 'every' THEN mine ELSE 'false' END);
  END IF;
END $$;

SELECT venue_policy('venues', 'venue', 'id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ai_captures', 'booking_holds', 'booking_rules', 'bookings', 'cash_daily_reports',
    'cash_expense_categories', 'cash_income_sources', 'cash_payment_channels', 'cash_sc_sources',
    'cash_staff', 'cash_venue_settings', 'cash_wage_defaults', 'cash_wage_reports', 'checklist_instances',
    'checklist_templates', 'cost_alerts', 'cost_target_states', 'deliveroo_item_links', 'deliveroo_settings',
    'deposit_requests', 'deposit_rules', 'disallowed_table_pairs', 'dish_cost_days',
    'exception_day_templates', 'exception_sitting_slot_caps', 'exception_sittings', 'ext_checks',
    'floor_areas', 'forecast_day_marks', 'forecast_day_parts', 'forecast_venue_settings', 'form_drafts',
    'fs_capture_times', 'fs_cooking_checks', 'fs_cooking_items', 'fs_cooking_sessions',
    'fs_cooking_settings', 'fs_delivery_checks', 'fs_equipment', 'fs_hold_capture_times', 'fs_hold_checks',
    'fs_hold_stations', 'fs_temp_logs', 'gloriafood_orders', 'gloriafood_venue_links', 'hs_action_log',
    'hs_dashboards', 'inv_quote_venue_prices', 'kds_balance_turns', 'kds_dish_times', 'kds_flow_edges',
    'kds_log', 'kds_orders', 'kds_prep_times', 'kds_stations', 'kiosk_sessions', 'local_info_sources',
    'menu_times', 'ops_task_days', 'ops_task_log', 'ops_task_states', 'order_list_pars', 'order_list_venues',
    'ordering_item_availability', 'ordering_settings', 'orders', 'override_sittings', 'override_slot_caps',
    'pos_card_payments', 'pos_card_readers', 'pos_charge_rules', 'pos_check_charges', 'pos_check_discounts',
    'pos_check_lines', 'pos_check_vat', 'pos_checks', 'pos_connection_venues', 'pos_days', 'pos_devices',
    'pos_event_rejections', 'pos_events', 'pos_payments', 'pos_print_jobs', 'pos_printers', 'pos_receipts',
    'pos_revenue_streams', 'pos_settings', 'pos_till_taps', 'pos_venue_state', 'print_design_variations',
    'purchase_orders', 'purchase_returns', 'remote_agents', 'remote_sessions', 'rota_entries',
    'rota_pay_adjustments', 'rota_tip_moves', 'rota_week_pot_lines', 'rota_week_pot_manual',
    'rota_week_pot_payees', 'rota_week_staff', 'sales_forecast_notes', 'sales_forecast_proposals',
    'sales_forecast_saves', 'sales_forecasts', 'scene_links', 'scene_plans', 'schedule_date_overrides',
    'schedule_exceptions', 'screen_walls', 'screens', 'shared_devices', 'sitting_slot_caps',
    'stock_adjustments', 'stock_areas', 'stock_count_rota', 'stock_counts', 'stock_periods',
    'stock_production', 'stock_usage_days', 'stock_usage_late', 'stock_usage_marks', 'stock_usage_venues',
    'stock_venue_settings', 'stock_void_waste', 'stock_waste', 'supplier_venues', 'supply_orders',
    'table_combinations', 'table_occupancy', 'tables', 'task_notices', 'tax_rate_values',
    'venue_email_settings', 'venue_schedule_templates', 'venue_sections', 'venue_sittings', 'website_config'
  ] LOOP PERFORM venue_policy(t, 'venue'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'cost_scenarios', 'email_templates', 'ext_map_rules', 'gloriafood_map_rules', 'inv_preferred',
    'kds_flows', 'local_info_items', 'menus', 'no_order_rules', 'pepper_rules', 'print_design_uses',
    'recipe_links', 'stock_key_lists', 'team_suggestions', 'website_pages'
  ] LOOP PERFORM venue_policy(t, 'every'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'ai_image_keys', 'ai_settings', 'brand_fonts', 'costing_settings', 'custom_fields', 'dashboard_tiles',
    'email_look', 'ext_catalog', 'hs_action_categories', 'inv_categories', 'inv_item_units', 'inv_items',
    'inv_quotes', 'inv_substitutes', 'kds_designs', 'kiosk_design_versions', 'kiosk_designs',
    'loyalty_programmes', 'loyalty_rewards', 'loyalty_stamp_cards', 'loyalty_wallet_devices',
    'loyalty_wallet_settings', 'media_categories', 'media_items', 'menu_allergen_notice',
    'menu_dietary_tags', 'menu_translations', 'menu_variant_groups', 'menu_variant_options', 'nav_items',
    'order_list_items', 'order_lists', 'order_types', 'pos_card_accounts', 'pos_charges', 'pos_connections',
    'pos_courses', 'pos_discounts', 'pos_order_flows', 'pos_roles', 'pos_till_layouts', 'print_designs',
    'purchasing_settings', 'recipe_lines', 'recipe_option_rules', 'recipe_versions', 'recipes',
    'report_layouts', 'rota_settings', 'rota_shifts', 'screen_designs', 'screen_playlist_items',
    'screen_playlists', 'staff_roles', 'staging_access', 'stock_settings', 'supplier_closures', 'suppliers',
    'tax_rates', 'tenant_business_details', 'tenant_modules', 'tenant_roles', 'tenant_site', 'tip_pot_lines',
    'tip_pots', 'user_venues', 'voucher_batches', 'voucher_designs', 'voucher_settings', 'waste_reasons',
    'website_preview_links', 'website_publishes'
  ] LOOP PERFORM venue_policy(t, 'shared'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'home_pins', 'inv_price_history'
  ] LOOP PERFORM venue_policy(t, 'open'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'ai_actions', 'loyalty_ledger', 'loyalty_redemptions', 'purchase_invoices', 'review_scrape_jobs',
    'reviews', 'voucher_history', 'voucher_holds', 'voucher_issues', 'voucher_sales'
  ] LOOP PERFORM venue_policy(t, 'unknown'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'stock_transfers'
  ] LOOP PERFORM venue_policy(t, 'ends'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'ai_conversations', 'report_print_links', 'report_runs'
  ] LOOP PERFORM venue_policy(t, 'scope'); END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'allergen_checks', 'calorie_checks', 'ext_documents', 'report_data_links', 'store_openings'
  ] LOOP PERFORM venue_policy(t, 'hidden'); END LOOP;
END $$;

SELECT venue_policy('ai_attachments', 'parent', 'conversation_id', 'ai_conversations', true);
SELECT venue_policy('ai_booking_codes', 'parent', 'booking_id', 'bookings');
SELECT venue_policy('ai_booking_grants', 'parent', 'booking_id', 'bookings');
SELECT venue_policy('ai_decks', 'parent', 'conversation_id', 'ai_conversations');
SELECT venue_policy('ai_messages', 'parent', 'conversation_id', 'ai_conversations');
SELECT venue_policy('ai_pending_actions', 'parent', 'conversation_id', 'ai_conversations');
SELECT venue_policy('cash_expenses', 'parent', 'report_id', 'cash_daily_reports');
SELECT venue_policy('cash_fill_values', 'parent', 'report_id', 'cash_daily_reports');
SELECT venue_policy('cash_income_entries', 'parent', 'report_id', 'cash_daily_reports');
SELECT venue_policy('cash_sc_entries', 'parent', 'report_id', 'cash_daily_reports');
SELECT venue_policy('cash_takings_entries', 'parent', 'report_id', 'cash_daily_reports');
SELECT venue_policy('cash_wage_entries', 'parent', 'wage_report_id', 'cash_wage_reports');
SELECT venue_policy('checklist_instance_items', 'parent', 'instance_id', 'checklist_instances');
SELECT venue_policy('checklist_template_items', 'parent', 'template_id', 'checklist_templates');
SELECT venue_policy('ext_check_discounts', 'parent', 'check_id', 'ext_checks');
SELECT venue_policy('ext_check_lines', 'parent', 'check_id', 'ext_checks');
SELECT venue_policy('ext_check_payments', 'parent', 'check_id', 'ext_checks');
SELECT venue_policy('ext_check_taxes', 'parent', 'check_id', 'ext_checks');
SELECT venue_policy('ext_line_parts', 'parent', 'check_id', 'ext_checks');
SELECT venue_policy('hs_dashboard_widgets', 'parent', 'dashboard_id', 'hs_dashboards');
SELECT venue_policy('local_info_feedback', 'parent', 'item_id', 'local_info_items');
SELECT venue_policy('menu_callouts', 'parent', 'menu_id', 'menus');
SELECT venue_policy('menu_item_dietary', 'parent', 'item_id', 'menu_items');
SELECT venue_policy('menu_item_option_codes', 'parent', 'item_id', 'menu_items');
SELECT venue_policy('menu_item_variant_groups', 'parent', 'item_id', 'menu_items');
SELECT venue_policy('menu_item_variant_prices', 'parent', 'item_id', 'menu_items');
SELECT venue_policy('menu_item_variants', 'parent', 'item_id', 'menu_items');
SELECT venue_policy('menu_items', 'parent', 'section_id', 'menu_sections');
SELECT venue_policy('menu_preview_links', 'parent', 'menu_id', 'menus');
SELECT venue_policy('menu_print_designs', 'parent', 'menu_id', 'menus');
SELECT venue_policy('menu_releases', 'parent', 'menu_id', 'menus');
SELECT venue_policy('menu_sections', 'parent', 'menu_id', 'menus');
SELECT venue_policy('notification_log', 'parent', 'booking_id', 'bookings');
SELECT venue_policy('order_events', 'parent', 'order_id', 'orders');
SELECT venue_policy('order_items', 'parent', 'order_id', 'orders');
SELECT venue_policy('order_payments', 'parent', 'order_id', 'orders');
SELECT venue_policy('order_promotions', 'parent', 'order_id', 'orders');
SELECT venue_policy('payments', 'parent', 'booking_id', 'bookings');
SELECT venue_policy('pepper_rule_firings', 'parent', 'rule_id', 'pepper_rules');
SELECT venue_policy('pos_stream_order_types', 'parent', 'stream_id', 'pos_revenue_streams');
SELECT venue_policy('purchase_order_emails', 'parent', 'po_id', 'purchase_orders');
SELECT venue_policy('purchase_order_lines', 'parent', 'po_id', 'purchase_orders');
SELECT venue_policy('purchase_return_lines', 'parent', 'return_id', 'purchase_returns');
SELECT venue_policy('report_files', 'parent', 'run_id', 'report_runs');
SELECT venue_policy('rota_rule_changes', 'parent', 'staff_id', 'cash_staff', true);
SELECT venue_policy('rota_tip_move_lines', 'parent', 'move_id', 'rota_tip_moves');
SELECT venue_policy('shared_device_changes', 'parent', 'device_id', 'shared_devices');
SELECT venue_policy('shared_device_people', 'parent', 'device_id', 'shared_devices');
SELECT venue_policy('shared_device_pin_tries', 'parent', 'device_id', 'shared_devices');
SELECT venue_policy('staff_rota_off', 'parent', 'staff_id', 'cash_staff');
SELECT venue_policy('staff_shift_rates', 'parent', 'staff_id', 'cash_staff');
SELECT venue_policy('stock_area_items', 'parent', 'area_id', 'stock_areas');
SELECT venue_policy('stock_count_lines', 'parent', 'count_id', 'stock_counts');
SELECT venue_policy('stock_key_list_items', 'parent', 'list_id', 'stock_key_lists');
SELECT venue_policy('stock_production_items', 'parent', 'production_id', 'stock_production');
SELECT venue_policy('stock_transfer_lines', 'parent', 'transfer_id', 'stock_transfers');
SELECT venue_policy('stock_transfer_receipt_lines', 'parent', 'receipt_id', 'stock_transfer_receipts');
SELECT venue_policy('stock_transfer_receipts', 'parent', 'transfer_id', 'stock_transfers');
SELECT venue_policy('stock_usage_late_items', 'parent', 'late_id', 'stock_usage_late');
SELECT venue_policy('stock_variance_reviews', 'parent', 'period_id', 'stock_periods');
SELECT venue_policy('stock_void_waste_items', 'parent', 'line_id', 'stock_void_waste');
SELECT venue_policy('stock_waste_items', 'parent', 'waste_id', 'stock_waste');
SELECT venue_policy('supply_order_lines', 'parent', 'order_id', 'supply_orders');
SELECT venue_policy('supply_order_suggestions', 'parent', 'order_id', 'supply_orders');
SELECT venue_policy('website_allergen_info', 'parent', 'website_config_id', 'website_config');
SELECT venue_policy('website_gallery_images', 'parent', 'website_config_id', 'website_config');
SELECT venue_policy('website_menu_documents', 'parent', 'website_config_id', 'website_config');
SELECT venue_policy('website_opening_hours', 'parent', 'website_config_id', 'website_config');

-- An email about a booking or an order; any other is hidden.
CREATE POLICY venue_limit ON email_log AS RESTRICTIVE
  USING ((SELECT venue_limit_word()) <> 'some'
         OR CASE WHEN booking_id IS NOT NULL THEN venue_sees('bookings', 'id', booking_id)
                 WHEN order_id IS NOT NULL THEN venue_sees('orders', 'id', order_id)
                 ELSE false END)
  WITH CHECK (true);

-- A promotion with no venues is for every venue: seen, changed only when all its venues are theirs.
CREATE POLICY venue_limit ON promotions AS RESTRICTIVE
  USING ((SELECT venue_limit_word()) <> 'some' OR venue_ids = '{}' OR venue_ids && (SELECT venue_limit()))
  WITH CHECK ((SELECT venue_limit_word()) <> 'some' OR (venue_ids <> '{}' AND venue_ids <@ (SELECT venue_limit())));
CREATE POLICY venue_limit_delete ON promotions AS RESTRICTIVE FOR DELETE
  USING ((SELECT venue_limit_word()) <> 'some' OR (venue_ids <> '{}' AND venue_ids <@ (SELECT venue_limit())));

-- A chat holds what every one of its messages was written under: its stamp
-- widens with each, never narrows (null = every venue).
CREATE FUNCTION ai_conversation_widen_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ai_conversations c
     SET venue_scope = CASE WHEN venue_limit() IS NULL THEN NULL
                            ELSE ARRAY(SELECT DISTINCT unnest(c.venue_scope || venue_limit())) END
   WHERE c.id = NEW.conversation_id AND c.venue_scope IS NOT NULL
     AND (venue_limit() IS NULL OR NOT venue_limit() <@ c.venue_scope);
  RETURN NEW;
END $$;
CREATE TRIGGER ai_messages_widen_scope AFTER INSERT ON ai_messages
  FOR EACH ROW EXECUTE FUNCTION ai_conversation_widen_scope();
