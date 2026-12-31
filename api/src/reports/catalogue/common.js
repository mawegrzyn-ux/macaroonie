// src/reports/catalogue/common.js
//
// Things reports group by that more than one area shares: venues, the menu
// (dishes, sections, menus) and customers.

import { subject, text, number, money, percent, yesno, choice, moment, count, one, many } from './define.js'

// A dish priced by its options has no menu price of its own: it counts as
// priced when it has an option group or options of its own to price it by.
// What a dish sells (migration 267): its own type, else its section's, else
// its menu's, else food (itemType() in shared/catalogue.js says the same).
const ITEM_TYPE = "COALESCE({t}.item_type, (SELECT COALESCE(s.item_type, m.item_type) FROM menu_sections s JOIN menus m ON m.id = s.menu_id AND m.tenant_id = s.tenant_id WHERE s.id = {t}.section_id AND s.tenant_id = {t}.tenant_id), 'food')"
const TYPES = { food: 'Food and drink', goods: 'Retail goods', service: 'Services' }

const PRICED = '({t}.price_pence IS NOT NULL'
  + ' OR EXISTS (SELECT 1 FROM menu_item_variant_groups g WHERE g.tenant_id = {t}.tenant_id AND g.item_id = {t}.id)'
  + ' OR EXISTS (SELECT 1 FROM menu_item_variants v WHERE v.tenant_id = {t}.tenant_id AND v.item_id = {t}.id))'
// The allergens a dish is tagged with, at any level (contains, may contain, can be removed).
const ALLERGENS = '(SELECT count(*) FROM menu_item_dietary d JOIN menu_dietary_tags g ON g.id = d.tag_id'
  + " WHERE d.tenant_id = {t}.tenant_id AND d.item_id = {t}.id AND g.kind = 'allergen')"

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 10

/**
 * This area's tables that no subject reads, and why (decisions.js gathers
 * them): settings (how something is set up) and out ({ reason: [tables] }).
 */
export const decisions = {
  settings: [
    // A tax rate's own {'SECRETS': "'Secrets and keys'", 'TOKENS': "'Tokens, codes and sessions'", 'CONV': "'Conversations and files'", 'LAYOUTS': "'Layouts and designs with nothing to count'", 'WORKING': "'Working state that changes from minute to minute'", 'REACHED': "'Reached only through the row they belong to'"}t a location or for an order type
    'tax_rate_values',
  ],
}

export const subjects = [
  subject({
    key: 'venue',
    label: 'Venues',
    one: 'venue',
    area: 'shared',
    about: 'Your venues. Every dated subject has its venue, so any report can be split or filtered by it.',
    from: 'venues',
    name: 'name',
    fields: {
      name: text('name'),
      active: yesno('is_active', { label: 'In use' }),
      currency: text({ sql: 'btrim({t}.currency::text)' }, { label: 'Currency' }),
      timezone: text('timezone', { label: 'Time zone' }),
      training: yesno('is_training', { label: 'For training', about: 'Its figures are only in a report that picks it.' }),
    },
    measures: {
      venues: count({ label: 'Venues' }),
    },
    list: ['name', 'active', 'currency', 'timezone'],
    sort: [{ by: 'name', dir: 'asc' }],
    // google_place_id is Google's id for the venue, not a link to anything here.
    skip: ['slug', 'zero_cap_display', 'created_at', 'updated_at', 'google_place_id'],
  }),

  subject({
    key: 'menu.menus',
    label: 'Menus',
    one: 'menu',
    area: 'menus',
    module: 'menus',
    about: 'Your menus as they are being edited now (the draft), for grouping dishes by menu.',
    from: 'menus',
    name: 'name',
    open: { page: '/menus?edit=:id', module: 'menus' },
    fields: {
      name: text('name'),
      published: yesno('is_published', { label: 'Shown to guests' }),
      sells: choice('item_type', TYPES, { label: 'Sells', about: 'Food and drink, retail goods or services.' }),
    },
    measures: {
      menus: count({ label: 'Menus' }),
    },
    links: {
      releases: many('menu.releases', 'menu_id', { label: 'Publishes', about: 'Each time the menu was published, or is to be.' }),
    },
    list: ['name', 'published'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: [
      'venue_id', 'print_design_id',
      // Words and settings for the printed menu and the website.
      'slug', 'tagline', 'service_times', 'intro_line', 'sort_order', 'created_at', 'updated_at',
      'print_columns', 'print_orientation', 'print_paper_size', 'print_hide_variant_group_headers', 'print_settings',
      'hide_zero_priced_variants', 'hide_unpriced_variants', 'needs_first_release', 'tax',
    ],
  }),

  subject({
    key: 'menu.sections',
    label: 'Menu sections',
    one: 'section',
    area: 'menus',
    module: 'menus',
    about: 'The sections (categories) of your menus, as they are being edited now.',
    from: 'menu_sections',
    name: 'name',
    open: { page: '/menus?edit=:menu&section=:id', module: 'menus', with: { menu: 'menu_id' } },
    fields: {
      name: text('title'),
      visibility: choice('visibility', { show: 'Shown', website_hidden: 'Hidden on the website', hidden: 'Hidden everywhere' }, { label: 'Where it shows' }),
      subtitle: text('subtitle'),
    },
    measures: {
      sections: count({ label: 'Sections' }),
    },
    links: {
      menu: one('menu.menus', 'menu_id', { label: 'Menu' }),
    },
    list: ['name', 'menu.name', 'visibility'],
    sort: [{ by: 'name', dir: 'asc' }],
    // A section's own type (migration 267) is read through its dishes' Type.
    skip: ['pos_course_id', 'highlight', 'sort_order', 'created_at', 'image_url', 'print_break_before', 'print_keep_together', 'pos_colour', 'tax', 'item_type'],
  }),

  subject({
    key: 'menu.dishes',
    label: 'Menu dishes',
    one: 'dish',
    area: 'menus',
    module: 'menus',
    about: 'The dishes on your menus, as they are being edited now. Sales keep the name a dish had when it was sold; this is the dish as it is today.',
    from: 'menu_items',
    name: 'name',
    open: { page: '/menus?edit=:menu&dish=:id', module: 'menus', with: { menu: { sql: '{section}.menu_id' } } },
    fields: {
      name: text('name'),
      kind: choice('kind', { dish: 'Dish', combo: 'Meal deal' }, { label: 'Dish or meal deal' }),
      type: choice({ sql: ITEM_TYPE }, TYPES, { label: 'Type', about: 'Food and drink, retail goods or services, from its own setting, its section or its menu.' }),
      price: money('price_pence', { label: 'Menu price', adds: false }),
      featured: yesno('is_featured', { label: 'House favourite' }),
      orderable: yesno('is_orderable', { label: 'Can be ordered online' }),
      calories: number('calories', { decimals: 0 }),
      description: text('description'),
      notes: text('notes'),
      native_name: text('native_name', { label: 'Name in its own language' }),
      kitchen_name: text('kitchen_name', { label: 'Kitchen name' }),
      min_order_qty: number('min_order_qty', { label: 'Smallest online order', decimals: 0 }),
      has_photo: yesno({ sql: "(COALESCE({t}.image_url, '') <> '')" }, { label: 'Has a photo' }),
      has_price: yesno({ sql: PRICED }, { label: 'Has a price', about: 'Its own menu price, or options that price it.' }),
      allergens: number({ sql: ALLERGENS }, { label: 'Allergens tagged', decimals: 0, about: 'How many allergens the dish is tagged with, at any level. None may mean nobody has tagged it yet.' }),
      created_at: moment('created_at', { label: 'Added' }),
    },
    measures: {
      dishes: count({ label: 'Dishes' }),
    },
    links: {
      section: one('menu.sections', 'section_id', { label: 'Section' }),
      tags: many('menu.dish_tags', 'item_id', { label: 'Allergens and dietary tags' }),
      option_groups: many('menu.dish_option_groups', 'item_id', { label: 'Option groups' }),
      option_prices: many('menu.dish_option_prices', 'item_id', { label: 'Its own option prices', about: 'Options whose price this dish sets itself.' }),
      own_options: many('menu.dish_own_options', 'item_id', { label: 'Its own options', about: 'One-off options only this dish has, outside any option group.' }),
    },
    list: ['name', 'section.name', 'section.menu.name', 'price'],
    sort: [{ by: 'name', dir: 'asc' }],
    // Product code and barcode (migration 268) aren't fields: every subject
    // that links to dishes would carry them, and Dishes sold then no longer
    // fits the smart builder's budget for subjects listed in full.
    skip: ['pos_course_id', 'sort_order', 'updated_at', 'pos_colour', 'combo', 'tax', 'sku', 'barcode'],
  }),

  subject({
    key: 'menu.tax_rates',
    label: 'Tax rates',
    one: 'tax rate',
    area: 'menus',
    module: 'menus',
    about: 'The group\'s tax rates (Standard rate, Zero rate) set up on Menus, Tax rates. The rate shown is the usual one: a location or order type may have its own.',
    from: 'tax_rates',
    name: 'name',
    fields: {
      name: text('name'),
      rate: percent('rate', { label: 'Usual rate', about: 'The rate before any location\'s or order type\'s own.' }),
      usual: yesno('is_default', { label: 'The usual rate', about: 'The rate a dish gets when nothing names another.' }),
      active: yesno('is_active', { label: 'In use' }),
    },
    measures: {
      rates: count({ label: 'Tax rates', where: '{t}.is_active' }),
    },
    list: ['name', 'rate', 'usual', 'active'],
    sort: [{ by: 'name', dir: 'asc' }],
    skip: ['sort_order', 'created_at'],
  }),

  subject({
    key: 'guests.customers',
    label: 'Customers',
    one: 'customer',
    area: 'guests',
    module: 'customers',
    about: 'Everyone with a customer record: people who booked a table or ordered online with their details.',
    from: 'customers',
    name: 'name',
    open: { page: '/customers?customer=:id', module: 'customers' },
    fields: {
      name: text('name', { pii: true }),
      email: text('email', { pii: true }),
      phone: text('phone', { pii: true }),
      visits: number('visit_count', { label: 'Visits', decimals: 0, adds: true }),
      newsletter: yesno('marketing_opt_in', { label: 'Gets the newsletter' }),
      anonymised: yesno('is_anonymised', { label: 'Erased' }),
      created_at: moment('created_at', { label: 'First seen' }),
      notes: text('notes', { pii: true }),
      newsletter_since: moment('marketing_opt_in_at', { label: 'Joined the newsletter' }),
      newsletter_source: text('marketing_opt_in_source', { label: 'Joined the newsletter through' }),
      newsletter_left: moment('marketing_opt_out_at', { label: 'Left the newsletter' }),
      anonymised_at: moment('anonymised_at', { label: 'Erased at' }),
    },
    measures: {
      customers: count({ label: 'Customers', where: 'NOT {t}.is_anonymised', about: 'Customers on record; anonymised ones left out.' }),
      subscribers: count({ label: 'On the newsletter', where: '{t}.marketing_opt_in AND NOT {t}.is_anonymised', about: 'Customers who said yes to the newsletter and haven\'t unsubscribed.' }),
    },
    links: {
      bookings: many('bookings.bookings', 'customer_id', { label: 'Bookings' }),
      orders: many('online.orders', 'customer_id', { label: 'Online orders' }),
    },
    list: ['name', 'email', 'phone', 'visits', 'newsletter', 'created_at'],
    sort: [{ by: 'created_at', dir: 'desc' }],
    // custom: the group's own fields (migration 285), offered per group (customCatalogue() in index.js).
    skip: ['updated_at', 'custom'],
  }),
]
