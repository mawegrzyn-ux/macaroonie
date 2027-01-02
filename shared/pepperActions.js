// shared/pepperActions.js
//
// What Pepper did, in words: the changes its tools make (one row each in
// ai_actions) and the ways people reach it. Read by the Pepper page's
// Activity tab and by reports (pepper.actions, pepper.usage, pepper.chats),
// so both say the same thing. A new tool that changes something needs a
// line in ACTION_LABELS, or both show its raw name.

import { ASSISTANT_NAME } from './assistant.js'

/** Where a request or change came from: ai_usage.channel and ai_actions.channel. */
export const CHANNEL_LABELS = {
  staff_chat: ASSISTANT_NAME,
  staff_mcp: 'Staff AI app',
  guest_chat: 'Website chat',
  guest_whatsapp: 'WhatsApp',
  guest_mcp: 'Guest AI app',
  // Pictures from the group's image makers (migration 396): their own row in
  // ai_usage, so they never use up the chat allowance.
  pictures: 'Pictures',
}

/** What a model request was for (ai_requests.use, migration 271; USES in api/src/ai/context.js). */
export const USE_LABELS = {
  chat: ASSISTANT_NAME + '\'s chat',
  smart_builder: 'Report smart builder',
  menu_reader: 'Reading a menu',
  invoice_reader: 'Reading an invoice',
  receipt_reader: 'Reading a receipt',
  statement_reader: 'Reading a card statement',
  local_info: 'Local info',
  theme_maker: 'Making a look',
  translation: 'Translating a menu',
  new_location: 'New location',
  rule_parser: 'Reading a rule',
  item_mapping: 'Mapping another till\'s items',
  recipe_reader: 'Reading recipes',
  yield_suggestion: 'Suggesting a typical yield',
  allergen_reader: 'Reading a product\'s allergens',
  alt_text: 'Writing what a picture shows',
  forecast: 'Sales forecast',
  email_writer: 'Writing a guest email\'s words',
  menu_designer: ASSISTANT_NAME + ' in the printed menu designer',
  screen_designer: ASSISTANT_NAME + ' in the signage screen designer',
  kiosk_designer: ASSISTANT_NAME + ' in the kiosk designer',
  till_designer: ASSISTANT_NAME + ' in the till layout designer',
  website_designer: ASSISTANT_NAME + ' in the website page builder',
  store_designer: ASSISTANT_NAME + ' in the store designer',
  process_writer: 'Drafting the steps of a recipe',
  other: 'Something else',
}

/** What each tool that changes something did, by its name (ai_actions.tool). */
export const ACTION_LABELS = {
  create_booking: 'Made a booking', confirm_booking: 'Made a booking', change_booking: 'Moved a booking',
  cancel_booking: 'Cancelled a booking', set_booking_status: 'Changed status', update_guest_details: 'Updated guest details',
  show_screen_message: 'Showed a message on the screens', take_message_off: 'Took a message off the screens',
  switch_station: 'Closed or opened a kitchen station', print_ticket_again: 'Printed tickets again',
  change_ordering_hours: 'Changed today\'s online ordering hours', change_ordering_setup: 'Changed how online orders are taken', change_delivery: 'Changed where a venue delivers',
  change_recipe: 'Changed a recipe', set_recipe_live: 'Set a recipe live, or back to draft',
  change_points: 'Changed loyalty points', give_reward: 'Gave a loyalty reward', take_back_reward: 'Took a loyalty reward back',
  add_loyalty_member: 'Added a loyalty member', update_loyalty_member: 'Changed a loyalty member',
  change_screen_shows: 'Changed what a screen shows', set_login: 'Stopped a login, or let someone back in',
  seat_walk_in: 'Seated a walk-in', change_booking_length: 'Changed how long a booking is', move_to_table: 'Moved a booking to another table',
  add_booking_note: 'Added a note', request_booking_code: 'Emailed a booking code',
  log_temperature: 'Logged a fridge temperature', log_hold_check: 'Logged a hold temperature',
  log_cooking_check: 'Logged a cooking check', log_delivery: 'Logged a delivery',
  add_corrective_action: 'Added a corrective action', tick_checklist: 'Ticked a checklist',
  add_hs_action: 'Added an H&S action', complete_hs_action: 'Updated an H&S action',
  add_inventory_item: 'Added an item', update_inventory_item: 'Changed an item',
  add_supplier_price: 'Added a supplier price', update_supplier_price: 'Changed a supplier price',
  set_preferred_supplier: 'Chose a supplier', add_supplier: 'Added a supplier', update_supplier: 'Changed a supplier',
  create_order_list: 'Made an order list', update_order_list: 'Changed an order list', set_pars: 'Set usual amounts',
  import_price_list: 'Imported a price list', switch_items: 'Switched items off or on',
  update_prices_by_code: 'Updated prices by product code', update_order: 'Changed an order', place_order: 'Placed an order',
  import_supplier_basket: 'Brought a supplier\'s basket into an order',
  set_out_of_stock: 'Marked a supplier price out of stock or back in stock',
  request_order: 'Sent an order for approval', send_back_order: 'Sent an order back', split_order: 'Split an order',
  send_purchase_order: 'Sent an order to a supplier', change_purchase_order: 'Changed an order to a supplier',
  cancel_purchase_order: 'Cancelled an order to a supplier', receive_delivery: 'Booked in a delivery', book_in_without_order: 'Booked in a delivery without an order',
  // Inventory phase 9b (migration 321).
  start_return: 'Returned goods to a supplier',
  send_return: 'Sent a return to a supplier', record_credit_note: 'Recorded a supplier\'s credit note',
  fill_suggested_order: 'Put suggested amounts on an order',
  create_menu: 'Made a menu', update_menu: 'Changed a menu', duplicate_menu: 'Copied a menu',
  add_dishes: 'Added dishes', update_dish: 'Changed a dish', remove_dishes: 'Removed dishes',
  update_section: 'Changed a menu section', remove_section: 'Removed a menu section', change_prices: 'Changed menu prices',
  publish_menu: 'Published a menu', cancel_menu_publish: 'Cancelled a menu publish',
  set_rota: 'Changed the rota', copy_rota_week: 'Copied a rota week', add_pay_adjustment: 'Added a pay adjustment',
  fill_wages_from_rota: 'Filled wages from the rota', adjust_tips: 'Moved or adjusted tips', set_tip_pot_amounts: 'Entered tip amounts',
  add_staff_member: 'Added a staff member', update_staff_member: 'Changed a staff member', set_staff_leaving: 'Set a leaving date',
  add_time_off: 'Took someone off the rota', remove_time_off: 'Removed time off the rota',
  record_cash_day: 'Entered cash-up figures', add_expense: 'Added an expense', submit_cash_day: 'Submitted a cash day', submit_cash_week: 'Submitted a cash week',
  mark_wages_paid: 'Marked wages paid', fill_cash_from_till: 'Filled the cash-up from a till system',
  update_online_order: 'Moved an online order', refund_online_order: 'Refunded an online order',
  pause_online_orders: 'Paused or restarted online orders', set_sold_out: 'Changed sold out dishes',
  update_customer: 'Changed a customer', unsubscribe_customer: 'Unsubscribed a customer', anonymise_customer: 'Anonymised a customer',
  close_dates: 'Closed for dates', remove_closure: 'Removed a closure', update_booking_rules: 'Changed booking rules',
  publish_website: 'Published the website', set_website_banner: 'Changed the notice across the site', switch_promotion: 'Turned a promotion on or off',
  change_brand: 'Changed the brand\'s name or pictures', change_look: 'Changed the brand\'s look', set_own_look: 'Gave a venue its own look, or took it back',
  use_practice_layout: 'Used a practice layout at the live venue',
  moderate_review: 'Changed a review', record_reviews: 'Recorded reviews', reload_screen: 'Reloaded a signage screen', report_issue: 'Logged an issue', request_feature: 'Requested a feature',
  make_rule: 'Made a rule', change_rule: 'Changed a rule', switch_rule: 'Switched a rule on or off', delete_rule: 'Deleted a rule',
  send_notice: 'Sent a notice', count_stock: 'Recorded a stock count', make_picture: 'Made a picture',
  approve_count: 'Approved a stock count', adjust_stock: 'Adjusted stock', change_storage_areas: 'Changed storage areas',
  close_stock_period: 'Closed a stock period',
  log_waste: 'Logged waste', send_transfer: 'Sent stock to another venue', receive_transfer: 'Received a stock transfer',
  create_location: 'Created a new location',
  add_local_event: 'Added a local event', run_local_capture: 'Ran a local info capture',
  delete_local_info: 'Deleted local info entries',
  // Gift vouchers step P2.
  resend_voucher: 'Sent a gift voucher again', extend_voucher: 'Extended a gift voucher', cancel_voucher: 'Cancelled a gift voucher',
  build_report: 'Saved a report', change_report: 'Changed a report', copy_report: 'Copied a report',
  delete_report: 'Deleted a report', share_report: 'Shared a report', export_report: 'Kept a report file',
  schedule_report: 'Scheduled a report', change_schedule: 'Changed a report schedule',
  pause_schedule: 'Paused or resumed a report schedule', send_report: 'Emailed a report',
  remind_me: 'Set a reminder', change_reminder: 'Changed a reminder',
  snooze_task: 'Snoozed a task', skip_task: 'Skipped a task', assign_task: 'Assigned a task',
  read_recipes: 'Read recipes in as drafts', make_recipe: 'Wrote a draft recipe', link_recipes: 'Linked dishes to recipes',
  save_scenario: 'Saved a cost scenario', push_scenario_prices: 'Put a scenario\'s prices in a menu\'s draft',
  mark_cost_alerts_seen: 'Marked cost alerts seen', accept_allergen_check: 'Changed what a dish declares, from its allergen check',
  read_product_allergens: 'Saved a product\'s allergens from its spec sheet',
  // How we work (migration 444).
  write_process: 'Wrote the steps of a process', change_process: 'Changed the steps of a process',
  change_stations: 'Changed the stations', change_station_page: 'Changed a station\'s page', delete_process: 'Deleted the steps of a process',
  // Kitchen flows.
  switch_kitchen_flow: 'Switched the kitchen flow', make_kitchen_flow: 'Made a kitchen flow',
  change_kitchen_flow: 'Changed a kitchen flow', delete_kitchen_flow: 'Deleted a kitchen flow',
  write_role_description: 'Wrote a role\'s description', suggest_pages_to_role: 'Suggested pages to a role',
  // The sales forecast's (forecast area): its words come ahead of the tool, which arrives with Pepper's words (F5).
  set_sales_forecast: 'Set a sales forecast',
  // The platform backlog's (platform admins only): their rows belong to no
  // group, so no group's Activity tab or report shows them.
  add_backlog_item: 'Added a platform backlog item', move_backlog_item: 'Moved a platform backlog item',
  update_backlog_item: 'Changed a platform backlog item',
}
