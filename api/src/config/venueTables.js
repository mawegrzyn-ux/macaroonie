// src/config/venueTables.js
//
// What someone limited to certain venues gets from each tenant table
// (docs/VENUE_ACCESS.md 3): one class each. The database enforces it (the
// restrictive policy venue_limit, migration 416); this list says what was
// decided, and api/test/venue-sweep.test.mjs fails when a table with a
// tenant_id isn't here or the database disagrees. A new table calls
// venue_policy() in its own migration and gets its line here:
//
//   SELECT venue_policy('my_table', 'venue');              -- venue_id is always set
//   SELECT venue_policy('my_table', 'every');              -- no venue = every venue: seen, read-only
//   SELECT venue_policy('my_table', 'unknown');            -- no venue = not known: hidden
//   SELECT venue_policy('my_settings', 'shared');          -- the whole group's set-up: seen, read-only
//   SELECT venue_policy('my_lines', 'parent', 'my_table_id', 'my_table');
//
//   venue     rows of their venues
//   every     theirs, and rows with no venue, which are for every venue: read-only
//   open      theirs, and rows with no venue, which they may also write (a person's own things)
//   unknown   theirs; a row with no venue is hidden (it may still be written: a log)
//   ends      a transfer, from either end
//   parent    rows whose parent they can see
//   scope     kept from data: only when made with no more venues than theirs now
//   special   a policy of its own (416)
//   shared    the whole group's set-up: read, and any change is an error
//   group     the whole group's: all of it, written too
//   hidden    nothing

const list = (cls, names) => names.trim().split(/\s+/).map(n => [n, cls])

export const VENUE_TABLES = Object.fromEntries([
  ...list('venue', `
    ai_captures central_kitchen_venues booking_holds booking_rules bookings cash_daily_reports cash_expense_categories cash_income_sources
    cash_payment_channels cash_sc_sources cash_staff cash_venue_settings cash_wage_defaults cash_wage_reports
    checklist_instances checklist_templates cost_alerts cost_target_states deliveroo_item_links deliveroo_settings
    display_entries display_now
    delivery_app_days delivery_app_invoices delivery_app_links delivery_app_orders delivery_app_pushes delivery_app_refunds
    deposit_requests deposit_rules disallowed_table_pairs dish_cost_days exception_day_templates
    exception_sitting_slot_caps exception_sittings ext_checks floor_areas forecast_day_marks forecast_day_parts
    forecast_venue_settings form_drafts fs_capture_times fs_cooking_checks fs_cooking_items fs_cooking_sessions
    fs_cooking_settings fs_delivery_checks fs_equipment fs_hold_capture_times fs_hold_checks fs_hold_stations
    fs_temp_logs gloriafood_orders gloriafood_venue_links hs_action_log hs_dashboards inv_quote_venue_prices
    kds_balance_turns kds_dish_times kds_flow_edges kds_log kds_orders kds_prep_times kds_stations kiosk_sessions
    local_info_sources menu_times ops_task_days ops_task_log ops_task_states order_list_pars order_list_venues
    ordering_item_availability ordering_settings orders override_sittings override_slot_caps pos_card_payments
    pos_card_readers pos_charge_rules pos_check_charges pos_check_discounts pos_check_lines pos_check_vat pos_checks
    pos_connection_venues pos_days pos_devices pos_event_rejections pos_events pos_payments pos_print_jobs pos_printers
    pos_receipts pos_revenue_streams pos_settings pos_till_taps pos_venue_state print_design_variations purchase_orders
    purchase_returns remote_agents remote_sessions rota_entries rota_pay_adjustments rota_tip_moves rota_week_pot_lines
    rota_week_pot_manual rota_week_pot_payees rota_week_staff sales_forecast_notes sales_forecast_proposals
    sales_forecast_saves sales_forecasts scene_crews scene_drawings scene_links scene_plan_versions scene_plans schedule_date_overrides schedule_exceptions screen_messages screen_plays screen_walls
    screens shared_devices sitting_slot_caps stock_adjustments stock_areas stock_count_rota stock_counts stock_periods
    stock_production stock_usage_days stock_usage_late stock_usage_marks stock_usage_venues stock_venue_settings
    stock_void_waste stock_waste supplier_venues supply_orders table_combinations table_occupancy tables task_notices
    tax_rate_values venue_email_settings venue_schedule_templates venue_sections venue_sittings website_config venues text_venue_settings text_messages text_links work_ready work_level_venues`),
  ...list('every', `
    cost_scenarios email_templates ext_map_rules gloriafood_map_rules inv_preferred kds_flows local_info_items menus
    no_order_rules pepper_rules print_design_uses recipe_links screen_designs screen_playlists stock_key_lists team_suggestions website_pages whatsapp_numbers`),
  ...list('open', 'home_pins inv_price_history'),
  ...list('unknown', `
    ai_actions loyalty_ledger loyalty_redemptions purchase_invoices review_scrape_jobs reviews voucher_history
    voucher_holds voucher_issues voucher_sales whatsapp_chats`),
  ...list('ends', 'kitchen_asks stock_transfers'),
  ...list('parent', `
    ai_attachments ai_booking_codes ai_booking_grants ai_decks ai_messages ai_pending_actions whatsapp_messages
    cash_expenses cash_fill_values cash_income_entries cash_sc_entries cash_takings_entries cash_wage_entries
    checklist_instance_items checklist_template_items ext_check_discounts ext_check_lines ext_check_payments
    ext_check_taxes ext_line_parts hs_dashboard_widgets local_info_feedback menu_callouts menu_item_dietary
    menu_item_option_codes menu_item_variant_groups menu_item_variant_prices menu_item_variants menu_items
    menu_preview_links menu_print_designs menu_releases menu_sections notification_log pos_stream_order_types order_events order_items
    order_payments order_promotions payments pepper_rule_firings purchase_order_emails purchase_order_lines
    purchase_return_lines report_files screen_playlist_items rota_rule_changes rota_tip_move_lines shared_device_changes shared_device_people
    shared_device_pin_tries staff_rota_off staff_shift_rates stock_area_items stock_count_lines stock_key_list_items
    kitchen_ask_lines stock_production_items stock_transfer_lines stock_transfer_receipt_lines stock_transfer_receipts
    stock_usage_late_items stock_variance_reviews stock_void_waste_items stock_waste_items supply_order_lines
    supply_order_suggestions website_allergen_info website_gallery_images website_menu_documents website_opening_hours`),
  ...list('scope', 'ai_conversations report_print_links report_runs'),
  ...list('special', 'email_log promotions'),
  ...list('hidden', 'allergen_checks calorie_checks ext_documents recipe_pack_items recipe_pack_links recipe_pack_recipes recipe_pack_taken recipe_pack_versions recipe_packs report_data_links store_openings'),
  // Set up once for every venue: read by all, changed only with every venue.
  ...list('shared', `
    practice_venues food_keeps work_levels text_settings address_lookup_settings ai_image_keys ai_settings brand_fonts central_kitchen_items central_kitchens costing_settings custom_fields dashboard_tiles display_designs email_look ext_catalog
    hs_action_categories inv_categories inv_item_units inv_items inv_quotes inv_substitutes kds_designs
    kiosk_design_versions kiosk_designs loyalty_programmes loyalty_rewards loyalty_stamp_cards loyalty_wallet_devices
    loyalty_wallet_settings media_categories media_items menu_allergen_notice menu_dietary_tags menu_translations
    menu_variant_groups menu_variant_options nav_items order_list_items order_lists order_types pos_card_accounts
    pos_charges pos_connections pos_courses pos_discounts pos_order_flows pos_roles pos_till_layouts print_designs
    purchasing_settings recipe_lines recipe_option_rules recipe_versions recipes report_layouts rota_settings
    rota_shifts scene_things staff_roles staging_access stock_settings
    supplier_closures suppliers tax_rates tenant_business_details tenant_modules tenant_roles tenant_site
    tip_pot_lines tip_pots user_venues voucher_batches voucher_designs voucher_settings waste_reasons
    website_preview_links website_publishes work_processes work_stations`),
  // Made or changed by a day's work (a guest, a loyalty visit, a voucher spent) or a person's own.
  ...list('group', `
    address_lookup_days ai_access_tokens ai_images ai_oauth_grants ai_requests ai_usage ai_usage_people customers feature_request_upvotes
    feature_requests home_suggestion_hides issue_log loyalty_codes loyalty_member_rewards loyalty_members
    loyalty_sessions pos_pairings push_devices reminders remote_pairings report_schedules report_stars reports scene_models screen_pairings
    stock_batches text_stops usage_events user_notify user_office_pins users voucher_emails voucher_tries vouchers`),
])

// The parent of each 'parent' table: [the column, the table]. The first that is set decides.
const P = (parent, col, names) => names.trim().split(/\s+/).map(n => [n, [col, parent]])
export const VENUE_PARENTS = Object.fromEntries([
  ...P('ai_conversations', 'conversation_id', 'ai_attachments ai_decks ai_messages ai_pending_actions'),
  ...P('whatsapp_chats', 'chat_id', 'whatsapp_messages'),
  ...P('bookings', 'booking_id', 'ai_booking_codes ai_booking_grants notification_log payments'),
  ...P('cash_daily_reports', '?', 'cash_expenses cash_fill_values cash_income_entries cash_sc_entries cash_takings_entries'),
  ...P('cash_wage_reports', '?', 'cash_wage_entries'),
  ...P('checklist_instances', '?', 'checklist_instance_items'),
  ...P('checklist_templates', '?', 'checklist_template_items'),
  ...P('ext_checks', '?', 'ext_check_discounts ext_check_lines ext_check_payments ext_check_taxes ext_line_parts'),
  ...P('hs_dashboards', '?', 'hs_dashboard_widgets'),
  ...P('local_info_items', '?', 'local_info_feedback'),
  ...P('menus', '?', 'menu_callouts menu_preview_links menu_print_designs menu_releases menu_sections'),
  ...P('menu_sections', '?', 'menu_items'),
  ...P('menu_items', '?', 'menu_item_dietary menu_item_option_codes menu_item_variant_groups menu_item_variant_prices menu_item_variants'),
  ...P('orders', '?', 'order_events order_items order_payments order_promotions'),
  ...P('pepper_rules', '?', 'pepper_rule_firings'),
  ...P('purchase_orders', '?', 'purchase_order_emails purchase_order_lines'),
  ...P('purchase_returns', '?', 'purchase_return_lines'),
  ...P('pos_revenue_streams', '?', 'pos_stream_order_types'),
  ...P('report_runs', '?', 'report_files'),
  ...P('cash_staff', '?', 'rota_rule_changes staff_rota_off staff_shift_rates'),
  ...P('rota_tip_moves', '?', 'rota_tip_move_lines'),
  ...P('shared_devices', '?', 'shared_device_changes shared_device_people shared_device_pin_tries'),
  ...P('stock_areas', '?', 'stock_area_items'),
  ...P('stock_counts', '?', 'stock_count_lines'),
  ...P('stock_key_lists', '?', 'stock_key_list_items'),
  ...P('stock_production', '?', 'stock_production_items'),
  ...P('kitchen_asks', 'ask_id', 'kitchen_ask_lines'),
  ...P('stock_transfers', '?', 'stock_transfer_lines stock_transfer_receipts'),
  ...P('stock_transfer_receipts', '?', 'stock_transfer_receipt_lines'),
  ...P('stock_usage_late', '?', 'stock_usage_late_items'),
  ...P('stock_periods', '?', 'stock_variance_reviews'),
  ...P('stock_void_waste', '?', 'stock_void_waste_items'),
  ...P('stock_waste', '?', 'stock_waste_items'),
  ...P('supply_orders', '?', 'supply_order_lines supply_order_suggestions'),
  ...P('website_config', '?', 'website_allergen_info website_gallery_images website_menu_documents website_opening_hours'),
])
