// src/routes/menus.js
//
// Structured menu manager — admin CRUD + a single bulk-upsert PATCH that
// rewrites the entire menu tree (sections, items, variants, dietary tag
// links, callouts) in one call. The admin form holds the whole menu in
// React state and posts it on Save; the API delete-and-reinserts under
// the menu_id so we never have to diff thousands of rows.
//
// Public read endpoint at GET /api/menus/public/:menuId returns the same
// shape but unauthenticated and only when the menu's tenant_site is
// published — used by the website menu_inline block + the /menus/:id/print
// printable page.
//
// Publishing (migration 165, services/menuReleases.js): the menu tables are
// the draft that every editor here reads and writes. The public routes (the
// public JSON and the print page) show the live version, the newest
// published release; the print page shows the draft or a scheduled release
// only through a short-lived preview link (POST /:id/preview-link).

import { z } from 'zod'
import { withTenant, sql, systemSql, tenantSql } from '../config/db.js'
import { requireAuth, requirePermission, requireAnyPermission, permissionLevel } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { permissionAtLeast } from '../config/modules.js'
import { SEED_BY_SLUG, ONETHAI_DIETARY_TAGS, ensureStandardAllergens } from '../services/menuSeeds.js'
import { randomUUID } from 'node:crypto'
import { notifyTillsOnWrite } from '../services/posNotify.js'
import {
  loadMenuVersion, menusShowingTag, publishMenu, cancelRelease, publishStatus, menuStatuses, announceMenus,
  publishAllergens, allergenStatus, groupWordFor,
} from '../services/menuReleases.js'
import {
  BLOCK_TYPES, MAX_PAGES, MAX_BLOCKS, MENU_LAYOUT_CSS,
  normalizeLayout, layoutGeometry, buildContext, renderPageHtml, layoutFontsUrl, layoutFonts,
} from '../../../shared/menuLayout.js'
import { endsInGrid } from '../../../shared/printGrid.js'
import { isFontName } from '../../../shared/fonts.js'
import { fontFaceCss } from '../../../shared/brandFonts.js'
import { brandKit, printFromKit } from '../../../shared/themeKit.js'
import { brandSite } from '../services/themeColours.js'
import { brandFontsOf } from '../services/brandFontsSvc.js'
// A font's name: one on the list or a group's own (brand fonts, shared/brandFonts.js).
const FontName = z.string().max(60).refine(isFontName, { message: 'Not a font\'s name' })
import { ALLERGEN_LEVELS, allergenKey, menuTags, noticeOf, tagsByAnyCode, WEAKEST_FIRST } from '../../../shared/menuTags.js'
import { cleanTax } from '../../../shared/tax.js'
import { menuSaveBody } from '../../../shared/menuSave.js'
import { ITEM_TYPES, cleanItemType, itemType, resolveItemTypes, needsAllergens, cleanSku, cleanBarcode, codeProblems, WORD_SETTINGS } from '../../../shared/catalogue.js'
import { comboMenuPrice, variantOptionId } from '../../../shared/orderPricing.js'
import { PICK_SCALE_MIN, PICK_SCALE_MAX, DEAL_USES, DEAL_PRICE_MAX, normaliseDealGroups, comboItemIds, menuCtx } from '../../../shared/combos.js'
import { taxLookups, checkTaxSetting } from '../services/taxSvc.js'
import { translationSources, saveTranslations, aiTranslate, checkLang, AI_BATCH } from '../services/translationSvc.js'
import { chatConfigured } from '../ai/apiKey.js'
import { KIOSK_LANGUAGES, ALLERGEN_NAMES, TK, dishLevels, mergeLevels, normaliseDesign, uiText, TILE_STYLES, ENTRANCE_KEYS } from '../../../shared/kiosk.js'
import { VARIATION_TYPE_KEYS } from '../../../shared/procurement.js'
// The recipes area's: a copied menu's dishes keep their recipe links (inventory phase 2).
import { copyRecipeLinks } from '../services/dishCostSvc.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'

// Changes need Menus manage. Reads stay open to every member of the tenant:
// the website builder, ordering setup, Deliveroo and dashboards read menus.
const PERM = { manage: requirePermission('menus', 'manage') }

// ── Schemas ──────────────────────────────────────────────────

const AllergenLevel = z.enum(ALLERGEN_LEVELS)

const VariantBody = z.object({
  id:          z.string().uuid().optional(),
  label:       z.string().min(1).max(60),
  price_pence: z.number().int().min(0),
  sort_order:  z.number().int().optional(),   // left out = its place in the list (upsertMenuTree)
})

const ItemGroupAttach = z.object({
  group_id:   z.string().uuid(),
  sort_order: z.number().int().optional(),
  overrides:  z.array(z.object({
    option_id:    z.string().uuid(),
    price_pence:  z.number().int().min(0),
  })).default([]),
})

// Combos (migration 171, shared/combos.js): steps the guest goes through
// (Main, Side, Drink), each a choice of this menu's dishes, whole sections
// or choices typed in for the combo, with an extra charge per choice.
// A dish or section choice can change its dishes' option groups in the deal
// (shared/combos.js dealChoices()), keyed by group id or 'variants' (a
// dish's own options, ids 'v:<label>'): leave out, only some options, another
// group instead, how many, and the deal's own extra charge per option
// (prices: option id -> pence). Kept only for groups the dishes have, with
// the tenant's groups and options, and only when set (cleanCombo()).
const DealGroup = z.object({
  use:        z.enum(DEAL_USES).default('all'),
  option_ids: z.array(z.string().min(1).max(80)).max(100).optional(),
  group_id:   z.string().uuid().nullable().optional(),
  min:        z.number().int().min(0).max(20).nullable().optional(),
  max:        z.number().int().min(1).max(20).nullable().optional(),
  prices:     z.record(z.string().min(1).max(80), z.number().int().min(0).max(DEAL_PRICE_MAX)).nullable().optional(),
})
const ComboOption = z.object({
  id:           z.string().uuid(),
  type:         z.enum(['item', 'section', 'custom']),
  item_id:      z.string().uuid().nullable().optional(),
  section_id:   z.string().uuid().nullable().optional(),
  label:        z.string().max(80).nullable().optional(),
  kitchen_name: z.string().max(60).nullable().optional(),
  // Kiosks (migration 172): a typed-in choice's photo and words (a dish shows its own).
  image_url:    z.string().max(2000).nullable().optional(),
  // Migration 199: the picture on the combo's photo (Split photo), any
  // choice type; none = image_url, or a dish's own photo. Stored only when set.
  photo_url:    z.string().max(2000).nullable().optional(),
  groups:       z.record(z.string().min(1).max(80), DealGroup).nullable().optional(),
  description:  z.string().max(300).nullable().optional(),
  price_pence:  z.number().int().min(0).max(100000).default(0),
}).refine(o => (o.type === 'item' ? !!o.item_id : o.type === 'section' ? !!o.section_id : !!(o.label || '').trim()),
  { message: 'A combo choice needs a dish, a section or a name' })
const ComboStep = z.object({
  id:      z.string().uuid(),
  name:    z.string().min(1).max(60),
  min:     z.number().int().min(0).max(20).default(1),
  max:     z.number().int().min(1).max(20).default(1),
  repeat:  z.boolean().default(false),
  auto:    z.boolean().default(true),
  ask:     z.enum(['always', 'button']).default('always'),
  when:    z.object({ step_id: z.string().uuid(), option_ids: z.array(z.string().uuid()).max(100).default([]) }).nullable().default(null),
  // Kiosks (migration 172): how the step's choices show; null = the design's default.
  display: z.enum(['grid', 'list', 'slider', 'wheel']).nullable().optional(),
  // Kiosks: where the picks' pictures go on the combo's photo (split or the
  // corner, migration 201). Stored only when set (cleanCombo()), so steps
  // without it don't read as changed.
  pick_photo: z.enum(['split', 'corner']).nullable().optional(),
  // The size of corner pictures, % of the photo's width (migration 205);
  // kept only with pick_photo 'corner' (cleanCombo()).
  pick_scale: z.number().int().min(PICK_SCALE_MIN).max(PICK_SCALE_MAX).nullable().optional(),
  options: z.array(ComboOption).max(200).default([]),
})
const ComboBody = z.object({
  mode:  z.enum(['manual', 'auto']).default('manual'),
  steps: z.array(ComboStep).max(12).default([]),
})

// A tax setting (migration 170, shared/tax.js): the setting's rate and
// exceptions for order types, locations or revenue streams. Ids are checked
// against the tenant's in the save routes (checkMenuTax()).
const TaxRule = z.object({
  venues:  z.array(z.string().uuid()).max(100).default([]),
  streams: z.array(z.string().uuid()).max(100).default([]),
  types:   z.array(z.string().uuid()).max(50).default([]),
  rate:    z.string().uuid().nullable(),
})
const TaxBody = z.object({
  rate:  z.string().uuid().nullable().optional(),
  rules: z.array(TaxRule).max(50).default([]),
})

const ItemType = z.enum(ITEM_TYPES)

const ItemBody = z.object({
  id:             z.string().uuid().optional(),
  name:           z.string().min(1).max(200),
  native_name:    z.string().max(200).nullable().optional(),
  description:    z.string().nullable().optional(),
  price_pence:    z.number().int().min(0).nullable().optional(),
  calories:       z.number().int().min(0).nullable().optional(),
  notes:          z.string().max(200).nullable().optional(),
  is_featured:    z.boolean().default(false),
  image_url:      z.string().max(2000).nullable().optional(),
  sort_order:     z.number().int().optional(),   // left out = its place in the list (upsertMenuTree)
  // Web ordering (migration 122)
  is_orderable:      z.boolean().default(true),
  tax:               TaxBody.default({}),   // migration 170
  // What the dish is (migration 267, shared/catalogue.js): null = its section's.
  item_type:         ItemType.nullable().optional(),
  // Codes (migration 268): product code and barcode, the dish's own and its
  // options' (shared/catalogue.js codeProblems() checks them on save).
  sku:               z.string().max(40).nullable().optional(),
  barcode:           z.string().max(20).nullable().optional(),
  option_codes:      z.array(z.object({
    option_id: z.string().uuid(),
    sku:       z.string().max(40).nullable().optional(),
    barcode:   z.string().max(20).nullable().optional(),
  })).max(200).default([]),
  min_order_qty:     z.number().int().min(1).max(99).nullable().optional(),   // migration 133
  // Till (migration 156)
  kind:              z.enum(['dish', 'combo']).default('dish'),
  kitchen_name:      z.string().max(60).nullable().optional(),
  pos_course_id:     z.string().uuid().nullable().optional(),
  pos_colour:        z.string().max(20).nullable().optional(),
  combo:             ComboBody.nullable().optional(),
  variants:       z.array(VariantBody).default([]),
  variant_groups: z.array(ItemGroupAttach).default([]),
  // M:N to dietary tags — array of dietary tag CODES (e.g. ['gf', 'spicy'])
  // resolved to ids server-side. allergen_levels gives an allergen's level
  // when it isn't 'contains' (migration 145, shared/menuTags.js).
  dietary:        z.array(z.string().max(32)).default([]),
  allergen_levels: z.record(z.string().max(32), AllergenLevel).default({}),
})

const SectionBody = z.object({
  id:         z.string().uuid().optional(),
  title:      z.string().min(1).max(120),
  subtitle:   z.string().max(120).nullable().optional(),
  highlight:  z.boolean().default(false),
  image_url:  z.string().max(2000).nullable().optional(),
  sort_order: z.number().int().optional(),   // left out = its place in the list (upsertMenuTree)
  // Print layout (migration 120): start in a new column / on a new
  // printed page, and never split this section.
  print_break_before:  z.enum(['none', 'column', 'page']).default('none'),
  print_keep_together: z.boolean().default(false),
  // Tax (migration 170): used when a dish has none of its own.
  tax:        TaxBody.default({}),
  // What its dishes are (migration 267): null = the menu's.
  item_type:  ItemType.nullable().optional(),
  // Where the section shows (migration 136): everywhere, printed menus
  // only (website_hidden), or nowhere (hidden).
  visibility: z.enum(['show', 'website_hidden', 'hidden']).default('show'),
  // Till (migration 156): the course its dishes go in, button colour.
  pos_course_id: z.string().uuid().nullable().optional(),
  pos_colour:    z.string().max(20).nullable().optional(),
  items:      z.array(ItemBody).default([]),
})

// menus.print_settings (migration 120). Every key optional; a missing key
// means the original layout, so an untouched menu prints as it always did.
const PrintSettings = z.object({
  font_scale:    z.number().int().min(70).max(150).optional(),
  margin_mm:     z.number().min(3).max(25).nullable().optional(),
  repeat_header: z.enum(['first', 'full', 'compact']).optional(),
  repeat_footer: z.boolean().optional(),
  page_numbers:  z.boolean().optional(),
  keep_sections: z.boolean().optional(),
  variant_columns: z.number().int().min(1).max(3).optional(),
})

// A print design's layout (menu_print_designs.layout, migrations 121 and
// 135) — the menu designer's hand-placed layout. Rendered by
// shared/menuLayout.js; see the shape there.
const LayoutBlock = z.object({
  id:   z.string().min(1).max(64),
  type: z.enum(BLOCK_TYPES),
  ref:  z.string().uuid().nullable().optional(),
  x:    z.number().int().min(0),
  y:    z.number().int().min(0),
  w:    z.number().int().min(1),
  h:    z.number().int().min(1),
  opts: z.object({
    font_scale:       z.number().int().min(50).max(300).optional(),
    align:            z.enum(['left', 'center', 'right']).optional(),
    box:              z.enum(['none', 'tint', 'outline']).optional(),
    mode:             z.enum(['title', 'full']).optional(),
    columns:          z.number().int().min(1).max(6).optional(),
    show_subtitle:    z.boolean().optional(),
    show_image:       z.boolean().optional(),
    show_rule:        z.boolean().optional(),
    show_description: z.boolean().optional(),
    show_logo:        z.boolean().optional(),
    variant_columns:  z.number().int().min(1).max(3).optional(),
    suffix:           z.string().max(40).optional(),
    variant:          z.enum(['full', 'compact']).optional(),
    text:             z.string().max(2000).optional(),
    style:            z.enum(['heading', 'subheading', 'body', 'script', 'small', 'thin', 'thick', 'dotted', 'double']).optional(),
    url:              z.string().max(2000).optional(),
    fit:              z.enum(['contain', 'cover']).optional(),
    font:             FontName.optional(),
    callout_ids:      z.array(z.string().uuid()).max(50).optional(),
  }).default({}),
})

// Exported for Pepper's words in the designer (routes/menuAssistAi.js), which takes the same body.
export const LayoutBody = z.object({
  paper_size:  z.enum(['A4', 'A3']).default('A4'),
  orientation: z.enum(['landscape', 'portrait']).default('landscape'),
  margin_mm:   z.number().min(0).max(25).default(10),
  cols:        z.union([z.literal(6), z.literal(12), z.literal(24)]).default(12),
  row_mm:      z.union([z.literal(2.5), z.literal(5), z.literal(10)]).default(5),
  font_scale:  z.number().int().min(70).max(150).default(100),
  variant_columns: z.number().int().min(1).max(3).default(1),
  fold:        z.enum(['none', 'vertical', 'horizontal']).default('none'),
  fold_gap_mm: z.number().min(0).max(40).default(10),
  fold_line:   z.boolean().default(false),
  font_body:    FontName.default('Inter'),
  font_heading: FontName.default('Fraunces'),
  font_script:  FontName.default('Caveat'),
  // Ink colours from the theme maker (shared/themeKit.js); null = standard.
  ink_color:    z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
  accent_color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
  muted_color:  z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
  master:      z.array(LayoutBlock).max(100).default([]),
  pages:       z.array(z.object({
    id:          z.string().min(1).max(64),
    hide_master: z.boolean().default(false),
    blocks:      z.array(LayoutBlock).max(MAX_BLOCKS).default([]),
  })).min(1).max(MAX_PAGES),
}).superRefine((l, ctx) => {
  // The grid the designer clamps blocks to (shared/printGrid.js).
  // LayoutBlock holds each block to whole cells, and its failures don't
  // stop the parse, so only the edges are checked here: the two together
  // are fitsGrid(), what clampToGrid() gives.
  const g = layoutGeometry(l)
  const all = [...l.master, ...l.pages.flatMap(p => p.blocks)]
  for (const b of all) {
    if (!endsInGrid(b, g)) {
      ctx.addIssue({ code: 'custom', message: `Block ${b.id} is outside the page` })
    }
    if ((b.type === 'section' || b.type === 'item') && !b.ref) {
      ctx.addIssue({ code: 'custom', message: `Block ${b.id} needs a section or dish` })
    }
  }
})

const CalloutBody = z.object({
  id:         z.string().uuid().optional(),
  kind:       z.enum(['allergens', 'go_large', 'thai_hot', 'order_book', 'custom']).default('custom'),
  title:      z.string().min(1).max(120),
  body:       z.string().nullable().optional(),
  sort_order: z.number().int().optional(),
})

const MenuMetaBody = z.object({
  name:          z.string().min(1).max(120),
  slug:          z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/),
  venue_id:      z.string().uuid().nullable().optional(),
  tagline:       z.string().max(200).nullable().optional(),
  service_times: z.string().max(200).nullable().optional(),
  intro_line:    z.string().max(5000).nullable().optional(),
  is_published:  z.boolean().default(true),
  sort_order:    z.number().int().default(0),
  print_columns:     z.number().int().min(1).max(6).default(4),
  print_orientation: z.enum(['landscape', 'portrait']).default('landscape'),
  print_paper_size:  z.enum(['A4', 'A3']).default('A4'),
  print_hide_variant_group_headers: z.boolean().default(false),
  print_settings:                   PrintSettings.default({}),
  hide_zero_priced_variants:        z.boolean().default(false),
  hide_unpriced_variants:           z.boolean().default(false),
  tax:                              TaxBody.default({}),   // migration 170
  // What the menu's dishes are unless a section or dish says (migration 267):
  // food, retail goods or services (shared/catalogue.js).
  item_type:                        ItemType.default('food'),
})

const MenuFullBody = MenuMetaBody.extend({
  sections: z.array(SectionBody).default([]),
  callouts: z.array(CalloutBody).default([]),
})

const NoticeBody = z.object({
  title:          z.string().trim().max(100),
  body:           z.string().trim().max(1000),
  removable_note: z.string().trim().min(1).max(100),
  ordering_text:  z.string().trim().max(300),
  used_only:      z.boolean(),
  key_tag_ids:    z.array(z.string().uuid()).max(500).optional(),
})

const DietaryBody = z.object({
  code:       z.string().regex(/^[a-z0-9_-]{1,16}$/),
  label:      z.string().min(1).max(60),
  glyph:      z.string().min(1).max(8),
  colour:     z.string().regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/).default('#7a1a26'),
  sort_order: z.number().int().default(0),
  kind:       z.enum(['dietary', 'allergen']).default('dietary'),   // migration 145
  show_on_menu: z.boolean().default(true),                          // migration 146
})

const VariantOptionBody = z.object({
  id:          z.string().uuid().optional(),
  label:       z.string().min(1).max(60),
  price_pence: z.number().int().min(0).default(0),
  // Left out: the option's place in the list sent (a default of 0 made every
  // option 0, so a new group's options came back sorted by name).
  sort_order:  z.number().int().optional(),
  // Till (migration 156): choosing this option asks another group (Steak -> Cooking).
  child_group_id: z.string().uuid().nullable().optional(),
  // Kiosks (migration 172): a photo, a line of words and a level (0-5) on
  // the group's scale (heat: No spice ... Very spicy).
  image_url:      z.string().max(2000).nullable().optional(),
  // Migration 199: the picture this option puts on the dish's photo (the
  // group's Split photo); empty = image_url.
  photo_url:      z.string().max(2000).nullable().optional(),
  description:    z.string().max(300).nullable().optional(),
  level:          z.number().int().min(0).max(5).nullable().optional(),
})

const VariantGroupBody = z.object({
  name:       z.string().min(1).max(80),
  // Migration 198: what guests and the tills see; empty = the name. Left out
  // of a PATCH = unchanged.
  display_name: z.string().trim().max(80).nullable().optional(),
  sort_order: z.number().int().default(0),
  // Web ordering (migration 122): 'base' options are the dish price,
  // 'extra' options are added on top; how many a guest must / may pick.
  price_mode: z.enum(['base', 'extra']).default('base'),
  min_select: z.number().int().min(0).max(20).default(1),
  max_select: z.number().int().min(1).max(20).default(1),
  // Till (migration 156): offer No / Light / Extra / On the side per option.
  pos_prefixes: z.boolean().default(false),
  // Migration 171: the same option more than once (2 x Extra cheese); an
  // optional group waits behind a button instead of opening by itself.
  allow_repeat: z.boolean().default(false),
  on_request:   z.boolean().default(false),
  // Kiosks (migration 172): how the options show (null = the design's
  // default) and the words at the two ends of a scale (options' level).
  kiosk_display: z.enum(['grid', 'list', 'slider', 'wheel']).nullable().optional(),
  scale_low:     z.string().trim().max(40).nullable().optional(),
  scale_high:    z.string().trim().max(40).nullable().optional(),
  // Migration 201: where the picks' pictures go on the dish's photo on
  // kiosks: shared (split), small in its corner, or not on it (null).
  kiosk_pick_photo: z.enum(['split', 'corner']).nullable().default(null),
  // Migration 205: corner pictures' size, % of the photo's width (null = automatic).
  kiosk_pick_scale: z.number().int().min(PICK_SCALE_MIN).max(PICK_SCALE_MAX).nullable().default(null),
  // Migration 206: the group's own kiosk look (null = the kiosk design's; a
  // design can still give the group its own, shared/kiosk.js groupLook())
  // and what the group does to the dish's recipe, for stock (null = not
  // set). Left out of a PATCH = unchanged.
  kiosk_tiles:    z.enum(TILE_STYLES).nullable().optional(),
  kiosk_pictures: z.boolean().nullable().optional(),
  kiosk_entrance: z.enum(ENTRANCE_KEYS).nullable().optional(),
  variation_type: z.enum(VARIATION_TYPE_KEYS).nullable().optional(),
  options:    z.array(VariantOptionBody).default([]),
})

// A nested group must be one of the tenant's and not the group itself.
async function childGroup(tx, tenantId, id, selfId) {
  if (!id || id === selfId) return null
  const [g] = await tx`SELECT id FROM menu_variant_groups WHERE id = ${id} AND tenant_id = ${tenantId}`
  return g ? g.id : null
}

// ── Loaders ──────────────────────────────────────────────────

/**
 * Each option's own product code and barcode on a dish (migration 268), as
 * item.option_codes [{ option_id, sku, barcode }] by option id; left off a
 * dish with none, so releases made before codes read the same.
 */
async function attachOptionCodes(tx, items) {
  const ids = (items || []).map(i => i.id).filter(Boolean)
  if (!ids.length) return items
  const rows = await tx`
    SELECT item_id, option_id, sku, barcode FROM menu_item_option_codes
     WHERE item_id = ANY(${ids}::uuid[]) ORDER BY item_id, option_id`
  const byItem = {}
  for (const r of rows) (byItem[r.item_id] ||= []).push({ option_id: r.option_id, sku: r.sku, barcode: r.barcode })
  for (const item of items) {
    if (byItem[item.id]) item.option_codes = byItem[item.id]
    else delete item.option_codes
  }
  return items
}

/** Attach resolved variant groups (with effective prices) onto item objects. */
export async function attachVariantGroupsToItems(tx, items) {
  const ids = (items || []).map(i => i.id).filter(Boolean)
  if (!ids.length) return items
  const rows = await tx`
    SELECT ig.item_id, ig.group_id, ig.sort_order AS group_sort,
           g.name AS group_name, g.display_name, g.price_mode, g.min_select, g.max_select, g.allow_repeat, g.on_request,
           o.id AS option_id, o.label, o.price_pence AS default_pence,
           o.sort_order AS option_sort,
           p.price_pence AS override_pence
      FROM menu_item_variant_groups ig
      JOIN menu_variant_groups g ON g.id = ig.group_id
      JOIN menu_variant_options o ON o.group_id = g.id
      LEFT JOIN menu_item_variant_prices p
             ON p.item_id = ig.item_id AND p.option_id = o.id
     WHERE ig.item_id = ANY(${ids}::uuid[])
     ORDER BY ig.sort_order, o.sort_order, o.label
  `
  const byItem = {}
  for (const r of rows) {
    const list = (byItem[r.item_id] ||= [])
    let g = list.find(x => x.group_id === r.group_id)
    if (!g) {
      g = {
        group_id: r.group_id, name: r.group_name, sort_order: r.group_sort,
        price_mode: r.price_mode, min_select: r.min_select, max_select: r.max_select,
        allow_repeat: r.allow_repeat, on_request: r.on_request, options: [],
        // Only when set: releases made before migration 198 have none.
        ...(r.display_name ? { display_name: r.display_name } : {}),
      }
      list.push(g)
    }
    const overridden = r.override_pence != null
    g.options.push({
      option_id:     r.option_id,
      label:         r.label,
      default_pence: r.default_pence,
      price_pence:   overridden ? r.override_pence : r.default_pence,
      overridden,
    })
  }
  for (const item of items) {
    item.variant_groups = byItem[item.id] || []
  }
  return items
}

async function loadVariantGroups(tx, tenantId) {
  const groups = await tx`
    SELECT g.*,
           COALESCE(json_agg(jsonb_build_object(
             'id', o.id, 'label', o.label,
             'price_pence', o.price_pence, 'sort_order', o.sort_order,
             'child_group_id', o.child_group_id
             , 'image_url', o.image_url, 'photo_url', o.photo_url, 'description', o.description, 'level', o.level
           ) ORDER BY o.sort_order, o.label) FILTER (WHERE o.id IS NOT NULL), '[]'::json) AS options
      FROM menu_variant_groups g
      LEFT JOIN menu_variant_options o ON o.group_id = g.id
     WHERE g.tenant_id = ${tenantId}
     GROUP BY g.id
     ORDER BY g.sort_order, g.name
  `
  return groups
}

const AllergenMatrixBody = z.object({
  items: z.array(z.object({
    item_id: z.string().uuid(),
    // tag id -> level; a tag left out = the dish doesn't have it.
    levels:  z.record(z.string().uuid(), AllergenLevel),
  })).max(2000),
  // false = an allergen check's own Accept: the checks aren't worked out again here (inventory.allergen-hooks-more).
  recheck: z.boolean().optional(),
  // true = after saving, publish allergens and dietary tags of every menu
  // (publishAllergens()): nothing else the drafts change goes live.
  publish: z.boolean().optional(),
})

// Allergen matrix: a menu's sections and dishes (names only) with each
// dish's tags as { tag id: level } (dietary tags are always 'contains'),
// plus every tag of the tenant, allergens first.
// Hidden sections are included (marked by visibility) so staff can still
// answer allergen questions about them.
export async function loadAllergenMatrix(tx, menuId, tenantId, { version = 'draft' } = {}) {
  if (version === 'live') return liveAllergenMatrix(tx, menuId, tenantId)
  const [menu] = await tx`
    SELECT m.id, m.name, m.updated_at, m.item_type, v.name AS venue_name
      FROM menus m LEFT JOIN venues v ON v.id = m.venue_id
     WHERE m.id = ${menuId} AND m.tenant_id = ${tenantId}
  `
  if (!menu) return null
  const [tags, sections, items, links] = await Promise.all([
    tx`SELECT id, code, label, glyph, colour, sort_order, kind, standard_key, show_on_menu FROM menu_dietary_tags
        WHERE tenant_id = ${tenantId} ORDER BY kind, sort_order, label`,
    tx`SELECT id, title, visibility, sort_order, item_type FROM menu_sections
        WHERE menu_id = ${menuId} AND tenant_id = ${tenantId} ORDER BY sort_order, title`,
    tx`SELECT i.id, i.section_id, i.name, i.native_name, i.description, i.sort_order, i.item_type
         FROM menu_items i JOIN menu_sections s ON s.id = i.section_id
        WHERE s.menu_id = ${menuId} AND i.tenant_id = ${tenantId}
        ORDER BY i.sort_order, i.name`,
    tx`SELECT mid.item_id, mid.tag_id, mid.level FROM menu_item_dietary mid
         JOIN menu_items i ON i.id = mid.item_id
         JOIN menu_sections s ON s.id = i.section_id
        WHERE s.menu_id = ${menuId} AND mid.tenant_id = ${tenantId}`,
  ])
  const tagsByItem = {}
  for (const l of links) (tagsByItem[l.item_id] ||= {})[l.tag_id] = l.level
  const bySection = {}
  const sectionById = new Map(sections.map(s => [s.id, s]))
  for (const i of items) {
    // Retail goods and services have no allergens (migration 267): left out.
    if (!needsAllergens(itemType(i, sectionById.get(i.section_id), menu))) continue
    (bySection[i.section_id] ||= []).push({
      id: i.id, name: i.name, native_name: i.native_name, description: i.description,
      levels: tagsByItem[i.id] || {},
    })
  }
  delete menu.item_type
  return {
    menu,
    tags,
    sections: sections.map(s => ({
      id: s.id, title: s.title, visibility: s.visibility || 'show', items: bySection[s.id] || [],
    })),
  }
}

// The allergen matrix of the live version (migration 165): what guests are
// served, for the Allergen lookup. Same shape as the draft matrix.
async function liveAllergenMatrix(tx, menuId, tenantId) {
  // Retail goods and services have no allergens (migration 267): left out.
  const full = resolveItemTypes(await loadMenuVersion(tx, menuId, tenantId))
  if (!full) return null
  const ctx = menuCtx(full)   // before they go: a combo can hold one
  for (const s of full.sections || []) s.items = (s.items || []).filter(i => needsAllergens(i.item_type))
  const [meta] = await tx`
    SELECT m.updated_at, v.name AS venue_name FROM menus m LEFT JOIN venues v ON v.id = ${full.venue_id ?? null}
     WHERE m.id = ${menuId} AND m.tenant_id = ${tenantId}`
  const tags = await tx`SELECT id, code, label, glyph, colour, sort_order, kind, standard_key, show_on_menu FROM menu_dietary_tags
                         WHERE tenant_id = ${tenantId} ORDER BY kind, sort_order, label`
  const idByCode = Object.fromEntries(tags.map(t => [t.code, t.id]))
  const levelsOf = i => {
    const levels = {}
    for (const [code, level] of Object.entries(dishLevels(i))) if (idByCode[code]) levels[idByCode[code]] = level
    return levels
  }
  // Nothing is recorded on a choice (a sauce, a side): the reader is told there are some.
  const hasOptions = i => (i.variant_groups || []).length > 0 || (i.variants || []).length > 0
  // A code no tag has any more: something was recorded, and nobody can say what.
  const lost = i => Object.keys(dishLevels(i)).some(code => !idByCode[code])
  // A combo's allergens are those of every dish it can hold. `gaps`: one of
  // them has none recorded, isn't food (nothing is recorded on it) or was
  // typed in, whatever is recorded on the combo itself. A diet of one dish
  // says nothing about the others: `diets` lists what any of them is marked.
  const allergens = new Set(tags.filter(t => t.kind === 'allergen').map(t => t.id))
  const comboLevels = i => {
    const items = comboItemIds(i, ctx).map(id => ctx.itemsById[id])
    const parts = items.map(levelsOf)
    const told = parts.map(l => Object.fromEntries(Object.entries(l).filter(([id]) => allergens.has(id))))
    const typed = (i.combo?.steps || []).some(s => (s.options || []).some(o => o.type === 'custom'))
    return {
      levels: mergeLevels([levelsOf(i), ...told]),
      combo: {
        gaps: typed || !parts.length || lost(i) || items.some(lost) || told.some(l => !Object.keys(l).length),
        diets: [...new Set(parts.flatMap(l => Object.keys(l)))].filter(id => !allergens.has(id)),
      },
    }
  }
  return {
    menu: { id: full.id, name: full.name, updated_at: meta?.updated_at ?? null, venue_name: meta?.venue_name ?? null,
            version: 'live', goes_live_at: full.release_goes_live_at },
    tags,
    sections: (full.sections || []).map(s => ({
      id: s.id, title: s.title, visibility: s.visibility || 'show',
      items: (s.items || []).map(i => ({
        id: i.id, name: i.name, native_name: i.native_name, description: i.description,
        ...(i.kind === 'combo' ? comboLevels(i) : { levels: levelsOf(i), ...(lost(i) ? { lost: true } : {}) }),
        ...(hasOptions(i) || (i.kind === 'combo' && comboItemIds(i, ctx).some(id => hasOptions(ctx.itemsById[id]))) ? { options: true } : {}),
      })),
    })),
  }
}

// The tenant's allergen notice (migration 147), filled in with the default
// words when it has none (shared/menuTags.js noticeOf()).
export async function loadAllergenNotice(tx, tenantId) {
  const [row] = await tx`
    SELECT title, body, removable_note, ordering_text, used_only
      FROM menu_allergen_notice WHERE tenant_id = ${tenantId}
  `
  return noticeOf(row)
}

export async function loadMenuFull(tx, menuId, tenantId) {
  const [menu] = await tx`
    SELECT * FROM menus WHERE id = ${menuId} AND tenant_id = ${tenantId} LIMIT 1
  `
  if (!menu) return null

  const [sections, callouts, tags, itemDietary, allergen_notice] = await Promise.all([
    tx`
      SELECT s.*,
             COALESCE(json_agg(DISTINCT jsonb_build_object(
               'id', i.id, 'name', i.name, 'native_name', i.native_name,
               'description', i.description, 'price_pence', i.price_pence, 'calories', i.calories,
               'notes', i.notes, 'is_featured', i.is_featured, 'image_url', i.image_url,
               'sort_order', i.sort_order, 'is_orderable', i.is_orderable,
               'tax', i.tax, 'item_type', i.item_type, 'sku', i.sku, 'barcode', i.barcode,
               'min_order_qty', i.min_order_qty,
               'kind', i.kind, 'kitchen_name', i.kitchen_name, 'pos_course_id', i.pos_course_id,
               'pos_colour', i.pos_colour, 'combo', i.combo,
               'variants', COALESCE((
                 SELECT json_agg(jsonb_build_object('id', v.id, 'label', v.label, 'price_pence', v.price_pence, 'sort_order', v.sort_order) ORDER BY v.sort_order)
                   FROM menu_item_variants v WHERE v.item_id = i.id
               ), '[]'::json)
             )) FILTER (WHERE i.id IS NOT NULL), '[]'::json) AS items
        FROM menu_sections s
        LEFT JOIN menu_items i ON i.section_id = s.id
       WHERE s.menu_id = ${menuId}
       GROUP BY s.id
       ORDER BY s.sort_order, s.title
    `,
    tx`SELECT * FROM menu_callouts WHERE menu_id = ${menuId} ORDER BY sort_order`,
    tx`SELECT * FROM menu_dietary_tags WHERE tenant_id = ${tenantId} ORDER BY kind = 'allergen', sort_order, label`,
    tx`
      SELECT mid.item_id, t.code, mid.level
        FROM menu_item_dietary mid
        JOIN menu_dietary_tags t ON t.id = mid.tag_id
       WHERE mid.tenant_id = ${tenantId}
       ORDER BY t.kind = 'allergen', t.sort_order, t.label
    `,
    loadAllergenNotice(tx, tenantId),
  ])

  // Sort items + attach dietary codes (in tag order) and allergen levels
  const dietaryByItem = {}
  const levelsByItem = {}
  for (const row of itemDietary) {
    (dietaryByItem[row.item_id] ||= []).push(row.code)
    if (row.level !== 'contains') (levelsByItem[row.item_id] ||= {})[row.code] = row.level
  }
  for (const s of sections) {
    // json_agg(DISTINCT ...) hands the dishes back in no useful order, so
    // equal places are settled by name, then id (never left to chance).
    s.items = (s.items || [])
      .filter(i => i && i.id)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
        || String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)))
    for (const i of s.items) {
      i.dietary = dietaryByItem[i.id] || []
      i.allergen_levels = levelsByItem[i.id] || {}
    }
  }

  await attachVariantGroupsToItems(tx, sections.flatMap(s => s.items || []))
  await attachOptionCodes(tx, sections.flatMap(s => s.items || []))

  const [{ count: design_count }] = await tx`
    SELECT count(*)::int AS count FROM menu_print_designs
     WHERE menu_id = ${menuId} AND tenant_id = ${tenantId}
  `

  return {
    ...menu,
    sections,
    callouts,
    dietary_tags: tags,
    allergen_notice,
    design_count,
  }
}

// A menu's print designs, oldest first (menu_print_designs, migration 135).
async function loadDesigns(tx, menuId, tenantId) {
  return tx`
    SELECT id, name, layout, created_at, updated_at
      FROM menu_print_designs
     WHERE menu_id = ${menuId} AND tenant_id = ${tenantId}
     ORDER BY created_at, id
  `
}

// Points a copied layout at the copy's sections, dishes and footer notes
// (newId: old id -> new id). Blocks whose section or dish is gone are dropped.
function remapLayout(layout, newId) {
  const remap = b => ({
    ...b, ref: b.ref ? (newId[b.ref] ?? null) : null,
    ...(Array.isArray(b.opts?.callout_ids)
      ? { opts: { ...b.opts, callout_ids: b.opts.callout_ids.map(cid => newId[cid]).filter(Boolean) } }
      : {}),
  })
  const keep = b => !(b.type === 'section' || b.type === 'item') || b.ref
  return {
    ...layout,
    master: (layout.master || []).map(remap).filter(keep),
    pages: (layout.pages || []).map(p => ({ ...p, blocks: (p.blocks || []).map(remap).filter(keep) })),
  }
}

// The menu plus what the printed header shows: the group's name, logo and
// brand colour, and for a venue-scoped menu the venue's address and phone.
// Used by the print page and by the menu designer, so both show the same.
// The name is the Brand name by the names rule (loadBusinessNames(), empty:
// the Account name), never a location's own Site name: decisions 11 and 15
// of docs/BUSINESS_NAMES.md. It stays under the key tenant_name, which the
// print templates read and menuDiff.js's MENU_DROP leaves out of releases;
// tenant_name_source ('brand' | 'account') is where it came from, for the
// designer's "Using ..." line.
export async function loadPrintMenu(tx, menuId, tenantId, { version = 'draft', releaseId = null } = {}) {
  // Printed as guests see it: no allergens or calories on retail goods and services.
  const menu = resolveItemTypes(await loadMenuVersion(tx, menuId, tenantId, { version, releaseId }))
  if (!menu) return null
  const names = await loadBusinessNames(tx, tenantId)
  const [meta] = await tx`
    SELECT ts.logo_url, ts.primary_colour,
           ts.theme->'typography'->>'heading_font' AS site_heading_font,
           ts.theme->'typography'->>'body_font'    AS site_body_font
      FROM tenant_site ts
     WHERE ts.tenant_id = ${tenantId}
     LIMIT 1
  `
  let address_line1 = null, postcode = null, phone = null
  if (menu.venue_id) {
    const [v] = await tx`
      SELECT wc.address_line1, wc.postcode, wc.phone
        FROM venues v
        LEFT JOIN website_config wc ON wc.venue_id = v.id
       WHERE v.id = ${menu.venue_id} LIMIT 1
    `
    if (v) { address_line1 = v.address_line1; postcode = v.postcode; phone = v.phone }
  }
  const designs = await loadDesigns(tx, menuId, tenantId)
  const brand = brandKit(await brandSite(tx, tenantId, menu.venue_id))
  return {
    ...menu,
    // Printed menus (and the designer, which draws what prints) only know
    // the tags shown on menus (migration 146).
    dietary_tags: menuTags(menu.dietary_tags),
    designs,
    tenant_name:        names?.brand.name || null,
    tenant_name_source: names?.brand.name ? names.brand.source : null,
    logo_url:           meta?.logo_url ?? null,
    primary_colour:     meta?.primary_colour ?? null,
    // What a new print design starts from (CLAUDE.md rule 33): the brand's fonts and inks, null when none is set.
    brand_look: brand && printFromKit(brand),
    // The website's Brand & theme fonts, offered by the designer's Page setup.
    site_fonts: { heading: meta?.site_heading_font || null, body: meta?.site_body_font || null },
    address_line1, postcode, phone,
  }
}

/**
 * The tenant's menu by id, inside its transaction, or a 404 (a menu id that
 * isn't a uuid, or another tenant's). -> { id, print_design_id }
 * The print design routes and Pepper's words in the designer
 * (routes/menuAssistAi.js) check the menu in the address with it.
 */
export async function menuOf(tx, tenantId, menuId) {
  if (!z.string().uuid().safeParse(menuId).success) throw httpError(404, 'Menu not found')
  const [m] = await tx`
    SELECT id, print_design_id FROM menus
     WHERE id = ${menuId} AND tenant_id = ${tenantId} LIMIT 1
  `
  if (!m) throw httpError(404, 'Menu not found')
  return m
}

// ── Bulk upsert: rewrite the menu tree under one menu_id ─────

/** Every tax setting in a whole-menu body is the tenant's and makes sense (422 if not). */
function checkMenuTax(body, lookups) {
  checkTaxSetting(body.tax, lookups, 'Menu tax')
  for (const s of body.sections || []) {
    checkTaxSetting(s.tax, lookups, 'Tax for ' + s.title)
    for (const it of s.items || []) checkTaxSetting(it.tax, lookups, 'Tax for ' + it.name)
  }
}

/**
 * A choice's changes to its dishes' option groups in the deal, kept to what
 * those dishes have: groups they don't have are dropped, options they don't
 * offer go from 'only' (none left = left out), a group asked instead must
 * be the tenant's. keys: Map(group key -> Set(option ids)) of the dishes.
 * null when nothing is left, so the choice is stored without them.
 */
function cleanDealGroups(raw, keys, lib) {
  const changes = normaliseDealGroups(raw)
  if (!changes) return null
  const out = {}
  for (const [key, ch] of Object.entries(changes)) {
    const offered = keys.get(key)
    if (!offered) continue
    if (ch.use === 'swap' && !lib.has(ch.group_id)) continue
    const { prices: raw, ...next } = ch
    if (ch.use === 'only') {
      next.option_ids = ch.option_ids.filter(id => offered.has(id))
      if (!next.option_ids.length) { out[key] = { use: 'off' }; continue }
    }
    // Deal prices only for options the deal asks (a swap: the other group's).
    const asked = ch.use === 'swap' ? lib.get(ch.group_id) : ch.use === 'only' ? new Set(next.option_ids) : offered
    const prices = Object.fromEntries(Object.entries(raw || {}).filter(([id]) => asked.has(id)))
    if (Object.keys(prices).length) next.prices = prices
    // 'all' with nothing left to change (prices only for options it lacks) is as on the dish.
    else if (next.use === 'all' && next.min == null && next.max == null) continue
    out[key] = next
  }
  return Object.keys(out).length ? out : null
}

/**
 * A combo trimmed to what this menu has: choices pointing at a dish or
 * section that isn't on it (or at a combo, or at the combo itself) are
 * dropped, and so are conditions on steps or choices that are gone, and a
 * choice's changes to option groups its dishes don't have. The Menus page
 * warns about a step left with no choices.
 * menu: { dishes: Map(id -> { kind, keys }), sectionDishes: Map(section id
 * -> [dish ids]), lib: Map(the tenant's group id -> Set(option ids)) }.
 */
function cleanCombo(combo, selfId, menu) {
  if (!combo) return null
  const { dishes, sectionDishes, lib } = menu
  // The option groups a choice's dishes have, with their options.
  const keysOf = o => {
    const ids = o.type === 'item' ? [o.item_id] : (sectionDishes.get(o.section_id) || [])
    const keys = new Map()
    for (const id of ids) {
      const d = dishes.get(id)
      if (!d || d.kind !== 'dish') continue
      for (const [k, opts] of d.keys) keys.set(k, new Set([...(keys.get(k) || []), ...opts]))
    }
    return keys
  }
  const steps = []
  for (const { pick_photo, pick_scale, ...st } of combo.steps || []) {
    if (pick_photo) st.pick_photo = pick_photo
    if (pick_photo === 'corner' && pick_scale) st.pick_scale = pick_scale
    const options = (st.options || []).filter(o =>
      o.type === 'custom' ? !!(o.label || '').trim()
        : o.type === 'item' ? (o.item_id !== selfId && dishes.get(o.item_id)?.kind === 'dish')
          : sectionDishes.has(o.section_id))
      // A choice's photo_url and its group changes are kept only when set, like a step's pick_photo.
      .map(({ photo_url, groups, ...o }) => {
        const out = photo_url ? { ...o, photo_url } : o
        const deal = o.type === 'custom' ? null : cleanDealGroups(groups, keysOf(o), lib)
        return deal ? { ...out, groups: deal } : out
      })
    const ref = st.when && steps.find(x => x.id === st.when.step_id)
    const when = ref ? { step_id: ref.id, option_ids: (st.when.option_ids || []).filter(id => ref.options.some(o => o.id === id)) } : null
    steps.push({ ...st, min: Math.min(st.min, st.max), ask: st.min === 0 ? st.ask : 'always', when, options })
  }
  return { mode: combo.mode === 'auto' ? 'auto' : 'manual', steps }
}

async function upsertMenuTree(tx, tenantId, menuId, body) {
  // Option groups and their options: only this tenant's (an id that isn't,
  // deleted or another tenant's, is dropped).
  const [groupRows, optionRows] = await Promise.all([
    tx`SELECT id FROM menu_variant_groups WHERE tenant_id = ${tenantId}`,
    tx`SELECT id, group_id FROM menu_variant_options WHERE tenant_id = ${tenantId}`,
  ])
  const ownGroups = new Set(groupRows.map(r => r.id)), ownOptions = new Set(optionRows.map(r => r.id))
  const lib = new Map(groupRows.map(r => [r.id, new Set()]))
  for (const r of optionRows) lib.get(r.group_id)?.add(r.id)
  // Combos may only offer this menu's own dishes and sections, and change
  // only the option groups those dishes have.
  const dishes = new Map()
  const sectionDishes = new Map()
  for (const s of body.sections || []) {
    if (s.id) sectionDishes.set(s.id, [])
    for (const i of s.items || []) {
      if (!i.id) continue
      const keys = new Map()
      if ((i.variants || []).length) keys.set('variants', new Set(i.variants.map(v => variantOptionId(v.label))))
      for (const g of i.variant_groups || []) if (lib.has(g?.group_id)) keys.set(g.group_id, lib.get(g.group_id))
      dishes.set(i.id, { kind: i.kind === 'combo' ? 'combo' : 'dish', keys })
      if (s.id) sectionDishes.get(s.id).push(i.id)
    }
  }
  for (const s of body.sections || []) {
    for (const it of s.items || []) {
      if (it.kind === 'combo') it.combo = cleanCombo(it.combo || { steps: [] }, it.id, { dishes, sectionDishes, lib })
    }
  }
  // Resolve dietary codes → tags ONCE. Codes referenced but missing are
  // silently dropped (operator can add them via the dietary tag editor).
  // A standard allergen's key also resolves (the seeds say 'nuts' for a
  // tenant whose nuts tag has code 'n'), and so does a code a tag had before
  // (an editor open since before it changed).
  const tagByCode = tagsByAnyCode(await tx`SELECT id, code, old_codes, kind, standard_key FROM menu_dietary_tags WHERE tenant_id = ${tenantId}`)

  // Wipe + re-insert. Sections cascade to items → variants → dietary,
  // and callouts cascade from menu_id, so a single delete clears the
  // whole tree. Acceptable because only one admin edits at a time.
  // Sections and dishes are re-inserted under the ids the client sent
  // (new ones get a fresh id), so the designed print layout
  // (menu_print_designs.layout), which points at them by id, survives a save.
  await tx`DELETE FROM menu_sections WHERE menu_id = ${menuId}`
  await tx`DELETE FROM menu_callouts WHERE menu_id = ${menuId}`

  for (const [si, section] of (body.sections || []).entries()) {
    const [s] = await tx`
      INSERT INTO menu_sections (id, menu_id, tenant_id, title, subtitle, highlight, image_url, sort_order,
                                 print_break_before, print_keep_together,
                                 tax, item_type, visibility, pos_course_id, pos_colour)
      VALUES (${section.id ?? randomUUID()}, ${menuId}, ${tenantId}, ${section.title},
              ${section.subtitle ?? null}, ${section.highlight ?? false}, ${section.image_url ?? null},
              ${section.sort_order ?? si},
              ${section.print_break_before ?? 'none'}, ${section.print_keep_together ?? false},
              ${tx.json(cleanTax(section.tax))}, ${cleanItemType(section.item_type)},
              ${section.visibility ?? 'show'}, ${section.pos_course_id ?? null}, ${section.pos_colour ?? null})
      RETURNING id
    `
    for (const [ii, item] of (section.items || []).entries()) {
      const [it] = await tx`
        INSERT INTO menu_items (id, section_id, tenant_id, name, native_name, description, price_pence, calories, notes, is_featured, image_url, sort_order,
                                is_orderable, tax, item_type, sku, barcode, min_order_qty,
                                kind, kitchen_name, pos_course_id, pos_colour, combo)
        VALUES (${item.id ?? randomUUID()}, ${s.id}, ${tenantId}, ${item.name},
                ${item.native_name ?? null}, ${item.description ?? null},
                ${item.price_pence ?? null}, ${item.calories ?? null}, ${item.notes ?? null},
                ${item.is_featured ?? false}, ${item.image_url ?? null},
                ${item.sort_order ?? ii},
                ${item.is_orderable ?? true}, ${tx.json(cleanTax(item.tax))}, ${cleanItemType(item.item_type)},
                ${cleanSku(item.sku)}, ${cleanBarcode(item.barcode)},
                ${item.min_order_qty > 1 ? item.min_order_qty : null},
                ${item.kind === 'combo' ? 'combo' : 'dish'}, ${item.kitchen_name || null}, ${item.pos_course_id ?? null},
                ${item.pos_colour ?? null}, ${item.kind === 'combo' ? tx.json(item.combo || { mode: 'manual', steps: [] }) : null})
        RETURNING id
      `
      // Variants (ad-hoc, per-item)
      for (const [vi, variant] of (item.variants || []).entries()) {
        await tx`
          INSERT INTO menu_item_variants (item_id, tenant_id, label, price_pence, sort_order)
          VALUES (${it.id}, ${tenantId}, ${variant.label}, ${variant.price_pence}, ${variant.sort_order ?? vi})
        `
      }
      // Attached variant groups + optional price overrides
      for (const [gi, g] of (item.variant_groups || []).entries()) {
        if (!ownGroups.has(g?.group_id)) continue
        await tx`
          INSERT INTO menu_item_variant_groups (item_id, group_id, tenant_id, sort_order)
          VALUES (${it.id}, ${g.group_id}, ${tenantId}, ${g.sort_order ?? gi})
          ON CONFLICT DO NOTHING
        `
        for (const ov of (g.overrides || [])) {
          if (!ownOptions.has(ov?.option_id) || ov.price_pence == null) continue
          await tx`
            INSERT INTO menu_item_variant_prices (item_id, option_id, tenant_id, price_pence)
            VALUES (${it.id}, ${ov.option_id}, ${tenantId}, ${ov.price_pence})
            ON CONFLICT (item_id, option_id) DO UPDATE SET price_pence = EXCLUDED.price_pence
          `
        }
      }
      // An option's own codes (migration 268): only the tenant's options.
      for (const oc of (item.option_codes || [])) {
        const sku = cleanSku(oc?.sku), barcode = cleanBarcode(oc?.barcode)
        if (!ownOptions.has(oc?.option_id) || (!sku && !barcode)) continue
        await tx`
          INSERT INTO menu_item_option_codes (item_id, option_id, tenant_id, sku, barcode)
          VALUES (${it.id}, ${oc.option_id}, ${tenantId}, ${sku}, ${barcode})
          ON CONFLICT (item_id, option_id) DO UPDATE SET sku = EXCLUDED.sku, barcode = EXCLUDED.barcode
        `
      }
      // Dietary tag links; an allergen's level from allergen_levels
      for (const code of (item.dietary || [])) {
        const tag = tagByCode[code]
        if (!tag) continue
        const level = tagLevel(tag, (item.allergen_levels || {})[code])
        await tx`
          INSERT INTO menu_item_dietary (item_id, tag_id, tenant_id, level)
          VALUES (${it.id}, ${tag.id}, ${tenantId}, ${level})
          ON CONFLICT DO NOTHING
        `
      }
    }
  }

  for (const [ci, c] of (body.callouts || []).entries()) {
    await tx`
      INSERT INTO menu_callouts (id, menu_id, tenant_id, kind, title, body, sort_order)
      VALUES (${c.id ?? randomUUID()}, ${menuId}, ${tenantId}, ${c.kind || 'custom'},
              ${c.title}, ${c.body ?? null}, ${c.sort_order ?? ci})
    `
  }
}

/**
 * A combo pointed at other rows (a menu copy): dishes and sections through
 * `map` (old id -> new id), steps and choices with fresh ids, conditions
 * following them.
 */
export function remapCombo(combo, map) {
  const ids = {}
  const fresh = id => (ids[id] ||= randomUUID())
  return {
    mode: combo.mode || 'manual',
    steps: (combo.steps || []).map(st => ({
      ...st, id: fresh(st.id),
      when: st.when ? { step_id: fresh(st.when.step_id), option_ids: (st.when.option_ids || []).map(fresh) } : null,
      options: (st.options || []).map(o => ({
        ...o, id: fresh(o.id),
        item_id: o.item_id ? (map[o.item_id] || o.item_id) : null,
        section_id: o.section_id ? (map[o.section_id] || o.section_id) : null,
      })),
    })),
  }
}

// menuSaveBody(): a loaded menu as the whole-tree PATCH body. The one
// implementation is shared/menuSave.js (other areas build on it); exported
// here too for the callers that import it from this file.
export { menuSaveBody }

/**
 * A release as a PATCH body for the draft (restore / discard changes).
 * Option groups, options and tags deleted since it was published are left
 * out, so the write can't fail on them.
 */
async function restorableBody(tx, tenantId, version) {
  const body = MenuFullBody.parse(menuSaveBody(version))
  const [groups, options] = await Promise.all([
    tx`SELECT id FROM menu_variant_groups WHERE tenant_id = ${tenantId}`,
    tx`SELECT o.id FROM menu_variant_options o JOIN menu_variant_groups g ON g.id = o.group_id WHERE g.tenant_id = ${tenantId}`,
  ])
  const g = new Set(groups.map(r => r.id))
  const o = new Set(options.map(r => r.id))
  for (const s of body.sections) {
    for (const it of s.items) {
      it.variant_groups = it.variant_groups
        .filter(vg => g.has(vg.group_id))
        .map(vg => ({ ...vg, overrides: vg.overrides.filter(ov => o.has(ov.option_id)) }))
    }
  }
  return body
}

// Only allergens have levels; a dietary tag is on a dish or not.
function tagLevel(tag, level) {
  return tag.kind === 'allergen' && ALLERGEN_LEVELS.includes(level) ? level : 'contains'
}

/**
 * A code that means another tag on the menus published before can't be given
 * to this one: a code that tag had (menu_dietary_tags.old_codes), or its
 * standard allergen's own.
 */
async function refuseOldCode(tx, tenantId, code, tagId = null) {
  const [was] = await tx`
    SELECT label FROM menu_dietary_tags
     WHERE tenant_id = ${tenantId} AND (${code} = ANY(old_codes) OR (standard_key = ${code} AND code <> ${code})) AND id IS DISTINCT FROM ${tagId}::uuid LIMIT 1`
  if (was) throw httpError(422, `"${code}" means ${was.label} on menus you published before. Pick another short code.`)
}

/**
 * An allergen on a menu guests see now, or that is set to go live, can't be
 * deleted (or joined to a diet tag): it would be gone from them at once, on
 * menus nobody published again.
 */
async function refuseIfGuestsSee(tx, tenantId, tag) {
  if (tag.kind !== 'allergen') return
  const menus = await menusShowingTag(tx, tenantId, tag.id)
  if (!menus.length) return
  const n = menus.reduce((sum, m) => sum + m.dishes.length, 0)
  throw httpError(409, `${tag.label} is on ${n === 1 ? '1 dish' : n + ' dishes'} of menus guests see now or soon (${menus.map(m => m.name).slice(0, 3).join(', ')}${menus.length > 3 ? ' and more' : ''}), ` +
    'and they would lose it at once. Take it off those dishes in Allergens by dish and publish first, or join it to another allergen.')
}

/** What is saved under a tag's code goes with it to the new one: its translations and its Deliveroo codes. */
async function moveTagCode(tx, tenantId, from, to) {
  await tx`
    UPDATE menu_translations t SET key = ${'tag:' + to}
     WHERE tenant_id = ${tenantId} AND key = ${'tag:' + from}
       AND NOT EXISTS (SELECT 1 FROM menu_translations o WHERE o.tenant_id = t.tenant_id AND o.lang = t.lang AND o.key = ${'tag:' + to})`
  for (const col of ['allergen_map', 'dietary_map']) {
    await tx`
      UPDATE deliveroo_settings SET ${tx(col)} = (${tx(col)} - ${from}::text) || jsonb_build_object(${to}::text, ${tx(col)} -> ${from}::text)
       WHERE tenant_id = ${tenantId} AND ${tx(col)} ? ${from}::text`
  }
}

async function ensureDietaryTags(tx, tenantId, tags) {
  for (const t of tags) {
    await tx`
      INSERT INTO menu_dietary_tags (tenant_id, code, label, glyph, colour, sort_order)
      SELECT ${tenantId}, ${t.code}, ${t.label}, ${t.glyph}, ${t.colour}, ${t.sort_order ?? 0}
       WHERE NOT EXISTS (SELECT 1 FROM menu_dietary_tags WHERE tenant_id = ${tenantId} AND ${t.code} = ANY(old_codes))
      ON CONFLICT (tenant_id, code) DO NOTHING
    `
  }
}

/**
 * Takes a deleted menu out of the settings that pick menus by id: online
 * ordering, revenue streams and the Deliveroo file. Those are uuid arrays
 * with no foreign key, so a stale id stayed behind, the settings page sent
 * it back unseen and every save failed with "A chosen menu wasn't found"; a
 * stream naming only deleted menus showed the till nothing. Migration 222
 * cleared the ids already left behind. Its menu times (menu_times,
 * migration 230) go with the menu (a foreign key).
 */
export async function forgetMenu(tx, tenantId, menuId) {
  await tx`
    UPDATE ordering_settings
       SET menu_ids = array_remove(menu_ids, ${menuId}::uuid), updated_at = now()
     WHERE tenant_id = ${tenantId} AND ${menuId}::uuid = ANY(menu_ids)
  `
  await tx`
    UPDATE pos_revenue_streams SET menu_ids = array_remove(menu_ids, ${menuId}::uuid)
     WHERE tenant_id = ${tenantId} AND ${menuId}::uuid = ANY(menu_ids)
  `
  await tx`
    UPDATE deliveroo_settings SET menu_ids = array_remove(menu_ids, ${menuId}::uuid), updated_at = now()
     WHERE tenant_id = ${tenantId} AND ${menuId}::uuid = ANY(menu_ids)
  `
}

// ── Plugin ───────────────────────────────────────────────────

/**
 * A save of a menu's draft (inventory.allergen-hooks-more): the dishes whose options, kind,
 * declared allergens, dietary tags or calories it changed (menuDishKeys()) have their allergen
 * and calorie checks worked out again by recipes' hook, in the save's transaction (a failure is
 * logged, the save stands). Pepper's menu tools save through these routes, so they are covered.
 */
async function savedWithChecks(tx, req, menuId, write) {
  const { menuDishKeys, changedDishes } = await import('../../../shared/allergenCheck.js')
  const before = menuDishKeys(await loadMenuFull(tx, menuId, req.tenantId))
  await write()
  const after = await loadMenuFull(tx, menuId, req.tenantId)
  const dishIds = changedDishes(before, menuDishKeys(after))
  if (dishIds.length) {
    const { allergensChanged } = await import('../services/allergenCheckSvc.js')
    await allergensChanged(tx, req, { kind: 'menu', dishIds, words: 'The menu ' + (after?.name || '') + ' was saved' })
  }
  return after
}

export default async function menusRoutes(app) {
  // An allergen check a menu save opens again tells the group's rules once answered (inventory.allergen-notices).
  const { firesRuleEvents } = await import('../services/allergenCheckSvc.js')
  firesRuleEvents(app)

  // ════════════════════════════════════════════════════════════
  //   PUBLIC (unauthenticated) read — for website + print routes
  // ════════════════════════════════════════════════════════════

  app.get('/public/:menuId', async (req, reply) => {
    // Resolve the tenant via the menu's own row, then re-load with
    // RLS context. Only return when the tenant_site is published OR
    // the menu's own venue page is live (gate matches the public site).
    if (!z.string().uuid().safeParse(req.params.menuId).success) throw httpError(404, 'Menu not found')
    const [meta] = await systemSql`
      SELECT m.tenant_id, ts.is_published AS site_published
        FROM menus m
        LEFT JOIN tenant_site ts ON ts.tenant_id = m.tenant_id
       WHERE m.id = ${req.params.menuId}
       LIMIT 1
    `
    if (!meta || !meta.site_published) throw httpError(404, 'Menu not found or not published')
    // The live version (migration 165): its own "shown to guests" setting decides.
    const data = resolveItemTypes(await withTenant(meta.tenant_id, tx => loadMenuVersion(tx, req.params.menuId, meta.tenant_id)))
    if (!data || !data.is_published) throw httpError(404, 'Menu not found or not published')
    // Website only shows sections set to show everywhere (migration 136)
    // and tags shown on menus (migration 146).
    data.sections = (data.sections || []).filter(s => (s.visibility || 'show') === 'show')
    data.dietary_tags = menuTags(data.dietary_tags)
    reply.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=120')
    return data
  })

  // ── Public print view — A4-landscape printable HTML ────────
  // Returns a self-contained printable page; the browser handles "Save
  // as PDF" via its own print dialog. No external PDF dependency.
  app.get('/:id/print', async (req, reply) => {
    const notFound = () => {
      reply.code(404)
      return reply.view('site/not-found.eta', { message: 'Menu not found', rootDomain: 'macaroonie.com' })
    }
    if (!z.string().uuid().safeParse(req.params.id).success) return notFound()
    const [meta] = await systemSql`SELECT tenant_id FROM menus WHERE id = ${req.params.id} LIMIT 1`
    if (!meta) return notFound()
    // The live version, or with ?preview=<link id> (POST /:id/preview-link,
    // an hour) the draft or a scheduled release, for the admin's Print button.
    let version = { version: 'live' }
    let preview = false
    if (req.query?.preview) {
      if (!z.string().uuid().safeParse(req.query.preview).success) return notFound()
      const [link] = await tenantSql(meta.tenant_id)`
        SELECT release_id FROM menu_preview_links
         WHERE id = ${req.query.preview} AND menu_id = ${req.params.id} AND tenant_id = ${meta.tenant_id}
           AND expires_at > now()`
      if (!link) {
        reply.code(410)
        return reply.view('site/not-found.eta', { message: 'This preview link has run out. Press Print again in Menus.', rootDomain: 'macaroonie.com' })
      }
      version = link.release_id ? { releaseId: link.release_id } : { version: 'draft' }
      preview = true
    }
    const menu = await withTenant(meta.tenant_id, tx => loadPrintMenu(tx, req.params.id, meta.tenant_id, version))
    if (!menu) return notFound()

    reply.header('Cache-Control', preview ? 'private, no-store' : 'public, max-age=60, stale-while-revalidate=300')

    // ?view=dietary: dish names and their dietary tags (icons only) as a
    // two-column list, whatever print design the menu uses.
    // Sections hidden everywhere don't print (migration 136). The designed
    // print drops them in buildContext() instead, so the designer can
    // tell a hidden section from a deleted one. The key is the tenant's
    // allergen notice for the printed dishes (allergenKey(), migration 147).
    const printed = { ...menu, sections: (menu.sections || []).filter(s => s.visibility !== 'hidden') }
    const key = allergenKey(menu.dietary_tags, printed.sections, menu.allergen_notice)
    if (req.query?.view === 'dietary') {
      return reply.view('menu_print_dietary.eta', { menu: printed, key })
    }

    // A print design (menu designer) replaces the automatic layout: the one
    // picked with ?design=<id>, else the menu's chosen one
    // (menus.print_design_id). ?auto=1 shows the automatic layout.
    const wanted = req.query?.design || menu.print_design_id
    const design = !req.query?.auto && wanted ? (menu.designs || []).find(d => d.id === wanted) : null
    if (design) {
      const layout = normalizeLayout(design.layout)
      const ctx = buildContext(menu, layout)
      const g = layoutGeometry(layout)
      return reply.view('menu_print_designed.eta', {
        menu,
        css: MENU_LAYOUT_CSS,
        fontsUrl: layoutFontsUrl(layout),
        // The group's own fonts the layout names (brand fonts, migration 377).
        fontCss: fontFaceCss(await brandFontsOf(meta.tenant_id), { names: layoutFonts(layout) }),
        pagesHtml: layout.pages.map((_, i) => renderPageHtml(layout, ctx, i)),
        pageW: g.pageW,
        pageH: g.pageH,
        paperSize: layout.paper_size,
        orientation: layout.orientation,
      })
    }
    return reply.view('menu_print.eta', { menu: printed, key, comboMenuPrice })
  })

  // ── Authenticated admin routes — scoped so addHook doesn't ──
  // reach the public routes above. Fastify's addHook applies to
  // every route in the same encapsulation scope regardless of
  // registration order, so the public routes must live outside.
  await app.register(async function adminMenuRoutes(app) {
    app.addHook('preHandler', requireAuth)
    // Open tills show these menus: tell them to reload (services/posNotify.js).
    app.addHook('onResponse', notifyTillsOnWrite)
    // A menu saved, restored or deleted, or an option group changed, changes what its dishes take off
    // stock (their options, a meal deal's steps, their type, a section that holds drinks): usage from
    // sales works the open days out again (inventory.usage-marks-more).
    const { marksUsageOnChange } = await import('../services/stockUsageSvc.js')
    marksUsageOnChange(app, { only: ['PATCH /:id', 'DELETE /:id', 'POST /:id/releases/:releaseId/restore', 'PATCH /variant-groups/:id', 'DELETE /variant-groups/:id'] })

  // ════════════════════════════════════════════════════════════
  //   MENUS — list / get / create / patch / delete
  // ════════════════════════════════════════════════════════════

  // What the group calls its menus (migration 269): { word, setting, types }.
  app.get('/word', async (req) => withTenant(req.tenantId, tx => groupWordFor(tx, req.tenantId)))
  // setting: null = from the menus' types, or menus / catalogues / menus_and_catalogues.
  app.put('/word', { preHandler: PERM.manage }, async (req) => {
    const { setting } = z.object({ setting: z.enum(WORD_SETTINGS).nullable() }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      await tx`UPDATE tenants SET catalogue_word = ${setting}, updated_at = now() WHERE id = ${req.tenantId}`
      return groupWordFor(tx, req.tenantId)
    })
  })

  app.get('/', async (req) => {
    const venue_id = req.query?.venue_id || null
    return withTenant(req.tenantId, async tx => {
      const rows = await (venue_id
        ? tx`SELECT m.*, v.name AS venue_name,
                    (SELECT count(*)::int FROM menu_print_designs d WHERE d.menu_id = m.id) AS design_count
               FROM menus m LEFT JOIN venues v ON v.id = m.venue_id
              WHERE m.tenant_id = ${req.tenantId} AND m.venue_id = ${venue_id} ORDER BY m.sort_order, m.name`
        : tx`SELECT m.*, v.name AS venue_name,
                    (SELECT count(*)::int FROM menu_print_designs d WHERE d.menu_id = m.id) AS design_count
               FROM menus m LEFT JOIN venues v ON v.id = m.venue_id
              WHERE m.tenant_id = ${req.tenantId} ORDER BY m.sort_order, m.name`)
      // ?status=1 (Menus page): live / scheduled / changes waiting per menu (migration 165).
      if (req.query?.status) {
        const st = await menuStatuses(tx, req.tenantId, rows.map(r => r.id))
        for (const r of rows) r.publish = st[r.id] || null
      }
      return rows
    })
  })

  // The draft (what the Menus page edits); ?version=live = what guests see.
  app.get('/:id', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const version = req.query?.version === 'live' ? 'live' : 'draft'
    // The draft straight from the tables: option groups by their own names
    // (the editor), with display_name beside them.
    const data = await withTenant(req.tenantId, tx => (version === 'live'
      ? loadMenuVersion(tx, req.params.id, req.tenantId, { version })
      : loadMenuFull(tx, req.params.id, req.tenantId).then(full => (full ? { ...full, version: 'draft' } : null))))
    if (!data) throw httpError(404, version === 'live' ? 'This menu has not been published yet' : 'Menu not found')
    return data
  })

  // ── Publishing (migration 165) ─────────────────────────────
  // What is live, what is scheduled, and what the draft changes.
  app.get('/:id/publish', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    return withTenant(req.tenantId, tx => publishStatus(tx, req.tenantId, req.params.id))
  })

  // { at?: ISO time (empty or past = now), note? }
  app.post('/:id/publish', { preHandler: PERM.manage }, async (req, reply) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const body = z.object({
      at:   z.string().datetime({ offset: true }).nullable().optional(),
      note: z.string().trim().max(200).nullable().optional(),
    }).parse(req.body || {})
    const result = await withTenant(req.tenantId, tx =>
      publishMenu(tx, req.tenantId, req.params.id, { at: body.at || null, note: body.note || null, by: req.user?.email ?? null }))
    if (result.immediate) announceMenus(req.tenantId, [req.params.id], req.log)
    return reply.code(201).send(result)
  })

  // Cancel a scheduled publish before it goes live.
  app.delete('/:id/releases/:releaseId', { preHandler: PERM.manage }, async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.releaseId).success) {
      throw httpError(404, 'Publish not found')
    }
    return withTenant(req.tenantId, tx =>
      cancelRelease(tx, req.tenantId, req.params.id, req.params.releaseId, req.user?.email ?? null))
  })

  // Copy a release (the live one = Discard changes, or an older one) into
  // the draft. Nothing goes live until it is published again.
  app.post('/:id/releases/:releaseId/restore', { preHandler: PERM.manage }, async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.releaseId).success) {
      throw httpError(404, 'Publish not found')
    }
    return withTenant(req.tenantId, async tx => {
      const version = await loadMenuVersion(tx, req.params.id, req.tenantId, { releaseId: req.params.releaseId })
      if (!version) throw httpError(404, 'Publish not found')
      const body = await restorableBody(tx, req.tenantId, version)
      return savedWithChecks(tx, req, req.params.id, () => writeMenu(tx, req.tenantId, req.params.id, body))
    })
  })

  // { release_id?: null = the draft } -> a print page link that works for an hour.
  app.post('/:id/preview-link', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const { release_id } = z.object({ release_id: z.string().uuid().nullable().optional() }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const [m] = await tx`SELECT id FROM menus WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!m) throw httpError(404, 'Menu not found')
      if (release_id) {
        const [r] = await tx`SELECT id FROM menu_releases WHERE id = ${release_id} AND menu_id = ${m.id}
                              AND tenant_id = ${req.tenantId} AND cancelled_at IS NULL`
        if (!r) throw httpError(404, 'Publish not found')
      }
      await tx`DELETE FROM menu_preview_links WHERE tenant_id = ${req.tenantId} AND expires_at < now() - interval '1 day'`
      const [link] = await tx`
        INSERT INTO menu_preview_links (tenant_id, menu_id, release_id, expires_at, created_by)
        VALUES (${req.tenantId}, ${m.id}, ${release_id ?? null}, now() + interval '1 hour', ${req.user?.email ?? null})
        RETURNING id, expires_at`
      return { id: link.id, expires_at: link.expires_at, path: `/api/menus/${m.id}/print?preview=${link.id}` }
    })
  })

  // Menu designer: the menu with its print header details, and saving the
  // designed layout on its own (never through the whole-tree PATCH).
  app.get('/:id/design', async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const data = await withTenant(req.tenantId, tx => loadPrintMenu(tx, req.params.id, req.tenantId))
    if (!data) throw httpError(404, 'Menu not found')
    return data
  })

  // ── Print designs (menu_print_designs, migration 135) ─────
  // A menu can have any number of named designs. menus.print_design_id is
  // the one the print page uses (null = automatic layout). Designs save
  // on their own, never through the whole-tree PATCH.
  const DesignName = z.string().trim().min(1).max(80)
  const designOf = async (tx, req) => {
    if (!z.string().uuid().safeParse(req.params.designId).success) throw httpError(404, 'Design not found')
    const [d] = await tx`
      SELECT id FROM menu_print_designs
       WHERE id = ${req.params.designId} AND menu_id = ${req.params.id} AND tenant_id = ${req.tenantId}
    `
    if (!d) throw httpError(404, 'Design not found')
    return d
  }

  // Every menu's print designs, for Brand & theme's Apply the brand.
  app.get('/print-designs', async (req) => {
    return withTenant(req.tenantId, tx => tx`
      SELECT d.id, d.name, d.layout, d.updated_at, m.id AS menu_id, m.name AS menu_name
        FROM menu_print_designs d JOIN menus m ON m.id = d.menu_id AND m.tenant_id = d.tenant_id
       WHERE d.tenant_id = ${req.tenantId}
       ORDER BY m.sort_order, m.name, d.created_at`)
  })

  // { name, layout } — a new design. A menu's first design is also made
  // the one used for printing.
  app.post('/:id/designs', { preHandler: PERM.manage}, async (req, reply) => {
    const body = z.object({ name: DesignName, layout: LayoutBody }).parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const menu = await menuOf(tx, req.tenantId, req.params.id)
      const [{ count }] = await tx`
        SELECT count(*)::int AS count FROM menu_print_designs
         WHERE menu_id = ${menu.id} AND tenant_id = ${req.tenantId}
      `
      const [d] = await tx`
        INSERT INTO menu_print_designs (tenant_id, menu_id, name, layout)
        VALUES (${req.tenantId}, ${menu.id}, ${body.name}, ${tx.json(body.layout)})
        RETURNING id, name, layout, created_at, updated_at
      `
      if (count === 0 && !menu.print_design_id) {
        await tx`UPDATE menus SET print_design_id = ${d.id}, updated_at = now()
                  WHERE id = ${menu.id} AND tenant_id = ${req.tenantId}`
      }
      return d
    })
    return reply.code(201).send(row)
  })

  // { name?, layout? }
  app.put('/:id/designs/:designId', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({ name: DesignName.optional(), layout: LayoutBody.optional() }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await menuOf(tx, req.tenantId, req.params.id)
      const d = await designOf(tx, req)
      const [row] = await tx`
        UPDATE menu_print_designs
           SET name   = COALESCE(${body.name ?? null}, name),
               layout = COALESCE(${body.layout ? tx.json(body.layout) : null}::jsonb, layout),
               updated_at = now()
         WHERE id = ${d.id} AND tenant_id = ${req.tenantId}
         RETURNING id, name, layout, created_at, updated_at
      `
      return row
    })
  })

  // Deleting the design used for printing sends printing back to the
  // automatic layout (ON DELETE SET NULL).
  app.delete('/:id/designs/:designId', { preHandler: PERM.manage}, async (req) => {
    return withTenant(req.tenantId, async tx => {
      await menuOf(tx, req.tenantId, req.params.id)
      const d = await designOf(tx, req)
      await tx`DELETE FROM menu_print_designs WHERE id = ${d.id} AND tenant_id = ${req.tenantId}`
      return { ok: true }
    })
  })

  // { design_id } — the design the print page uses; null = automatic layout.
  app.put('/:id/print-design', { preHandler: PERM.manage}, async (req) => {
    const { design_id } = z.object({ design_id: z.string().uuid().nullable() }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const menu = await menuOf(tx, req.tenantId, req.params.id)
      if (design_id) {
        const [d] = await tx`
          SELECT id FROM menu_print_designs
           WHERE id = ${design_id} AND menu_id = ${menu.id} AND tenant_id = ${req.tenantId}
        `
        if (!d) throw httpError(404, 'Design not found')
      }
      const [row] = await tx`
        UPDATE menus SET print_design_id = ${design_id}, updated_at = now()
         WHERE id = ${menu.id} AND tenant_id = ${req.tenantId}
         RETURNING id, print_design_id
      `
      return row
    })
  })

  app.post('/', { preHandler: PERM.manage}, async (req, reply) => {
    const body = MenuMetaBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      const tax = checkTaxSetting(body.tax, await taxLookups(tx, req.tenantId), 'Menu tax')
      return tx`
      INSERT INTO menus (tenant_id, venue_id, name, slug, tagline, service_times, intro_line, is_published, sort_order, print_columns, print_orientation, print_paper_size, print_hide_variant_group_headers, print_settings, hide_zero_priced_variants, hide_unpriced_variants, tax, item_type)
      VALUES (${req.tenantId}, ${body.venue_id ?? null}, ${body.name}, ${body.slug},
              ${body.tagline ?? null}, ${body.service_times ?? null}, ${body.intro_line ?? null},
              ${body.is_published}, ${body.sort_order}, ${body.print_columns}, ${body.print_orientation}, ${body.print_paper_size},
              ${body.print_hide_variant_group_headers}, ${tx.json(body.print_settings)}, ${body.hide_zero_priced_variants}, ${body.hide_unpriced_variants},
              ${tx.json(tax)}, ${cleanItemType(body.item_type) || 'food'})
      RETURNING *
    `
    })
    return reply.code(201).send(row)
  })

  // ── Duplicate — full copy (meta + sections/items/variants/dietary/
  // callouts, print designs, and the dishes' recipe links) under a new menu
  // row in the same scope. Unpublished by default so a copy doesn't go live
  // before the operator reviews it.
  app.post('/:id/duplicate', { preHandler: PERM.manage}, async (req, reply) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const created = await withTenant(req.tenantId, async tx => {
      const full = await loadMenuFull(tx, req.params.id, req.tenantId)
      if (!full) return null

      // Free slug in the same (tenant, venue) scope: slug-copy, slug-copy-2, …
      const existing = await tx`
        SELECT slug FROM menus
         WHERE tenant_id = ${req.tenantId}
           AND venue_id IS NOT DISTINCT FROM ${full.venue_id}
      `
      const taken = new Set(existing.map(r => r.slug))
      let slug = `${full.slug}-copy`
      for (let n = 2; taken.has(slug); n++) slug = `${full.slug}-copy-${n}`

      const [row] = await tx`
        INSERT INTO menus (tenant_id, venue_id, name, slug, tagline, service_times, intro_line, is_published, sort_order, print_columns, print_orientation, print_paper_size, print_hide_variant_group_headers, print_settings, hide_zero_priced_variants, hide_unpriced_variants, tax, item_type)
        VALUES (${req.tenantId}, ${full.venue_id ?? null}, ${full.name + ' (copy)'}, ${slug},
                ${full.tagline ?? null}, ${full.service_times ?? null}, ${full.intro_line ?? null},
                false, ${full.sort_order ?? 0}, ${full.print_columns ?? 4},
                ${full.print_orientation ?? 'landscape'}, ${full.print_paper_size ?? 'A4'},
                ${!!full.print_hide_variant_group_headers}, ${tx.json(full.print_settings ?? {})},
                ${!!full.hide_zero_priced_variants}, ${!!full.hide_unpriced_variants}, ${tx.json(cleanTax(full.tax))}, ${cleanItemType(full.item_type) || 'food'})
        RETURNING *
      `

      // Fresh ids for the copy, remembered so the designed print layout
      // can be pointed at the copy's sections and dishes.
      const newId = {}
      const body = menuSaveBody(full)
      const sections = body.sections.map(s => ({
        ...s,
        id: (newId[s.id] = randomUUID()),
        items: s.items.map(it => ({ ...it, id: (newId[it.id] = randomUUID()) })),
      }))
      const callouts = body.callouts.map(c => ({ ...c, id: (newId[c.id] = randomUUID()) }))

      // Combos point at the copy's own dishes and sections.
      for (const sec of sections) {
        for (const it of sec.items) {
          if (it.combo) it.combo = remapCombo(it.combo, newId)
        }
      }

      await upsertMenuTree(tx, req.tenantId, row.id, { sections, callouts })

      // The dishes' recipe links, their own option rules and the sections'
      // cost % targets come along onto the copy's ids (migration 302).
      await copyRecipeLinks(tx, req.tenantId, newId, req.user?.email ?? req.user?.sub ?? null, { menu: { id: row.id, name: row.name } })

      // Every print design comes along, pointed at the copy's rows, and the
      // copy prints with the same design as the original.
      for (const d of await loadDesigns(tx, full.id, req.tenantId)) {
        const [copy] = await tx`
          INSERT INTO menu_print_designs (tenant_id, menu_id, name, layout, created_at)
          VALUES (${req.tenantId}, ${row.id}, ${d.name}, ${tx.json(remapLayout(d.layout, newId))}, ${d.created_at})
          RETURNING id
        `
        if (d.id === full.print_design_id) {
          await tx`UPDATE menus SET print_design_id = ${copy.id} WHERE id = ${row.id} AND tenant_id = ${req.tenantId}`
          row.print_design_id = copy.id
        }
      }
      return row
    })
    if (!created) throw httpError(404, 'Menu not found')
    return reply.code(201).send(created)
  })

  app.patch('/:id', { preHandler: PERM.manage}, async (req) => {
    const body = MenuFullBody.parse(req.body)
    return withTenant(req.tenantId, tx => savedWithChecks(tx, req, req.params.id, () => writeMenu(tx, req.tenantId, req.params.id, body)))
  })

  // (The whole-tree write, shared by PATCH and restore.)
  async function writeMenu(tx, tenantId, menuId, body) {
      checkMenuTax(body, await taxLookups(tx, tenantId))
      // Codes (migration 268): good barcodes, each code once in the menu.
      const codeIssue = codeProblems(body)[0]
      if (codeIssue) throw httpError(422, codeIssue)
      const [updated] = await tx`
        UPDATE menus
           SET name = ${body.name},
               slug = ${body.slug},
               venue_id = ${body.venue_id ?? null},
               tagline = ${body.tagline ?? null},
               service_times = ${body.service_times ?? null},
               intro_line = ${body.intro_line ?? null},
               is_published = ${body.is_published},
               sort_order = ${body.sort_order},
               print_columns = ${body.print_columns},
               print_orientation = ${body.print_orientation},
               print_paper_size = ${body.print_paper_size},
               print_hide_variant_group_headers = ${body.print_hide_variant_group_headers},
               print_settings = ${tx.json(body.print_settings)},
               hide_zero_priced_variants = ${body.hide_zero_priced_variants},
               hide_unpriced_variants = ${body.hide_unpriced_variants},
               tax = ${tx.json(cleanTax(body.tax))},
               item_type = ${cleanItemType(body.item_type) || 'food'},
               updated_at = now()
         WHERE id = ${menuId} AND tenant_id = ${tenantId}
         RETURNING *
      `
      if (!updated) throw httpError(404, 'Menu not found')
      await upsertMenuTree(tx, tenantId, menuId, body)
  }

  app.delete('/:id', { preHandler: PERM.manage}, async (req) => {
    const [row] = await withTenant(req.tenantId, async tx => {
      const rows = await tx`
        DELETE FROM menus WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
        RETURNING id
      `
      if (rows.length) await forgetMenu(tx, req.tenantId, rows[0].id)
      return rows
    })
    if (!row) throw httpError(404, 'Menu not found')
    return { ok: true }
  })

  // ════════════════════════════════════════════════════════════
  //   ALLERGEN MATRIX — every dish of a menu against every tag
  // ════════════════════════════════════════════════════════════
  //
  // Read by the Allergen matrix page and the dashboard Allergen lookup.
  // Saving writes only menu_item_dietary for the dishes sent, so it never
  // touches the rest of the menu tree (no whole-tree PATCH). With
  // publish: true it then publishes every menu's allergens and dietary tags
  // (publishAllergens() in services/menuReleases.js), and nothing else.

  // The draft (Allergen matrix page); ?version=live = what guests are served
  // (Allergen lookup). The lookup is open to Allergen lookup or Menus; the
  // draft only to Menus (OUTSTANDING 44, item 1).
  app.get('/:id/allergens', { preHandler: requireAnyPermission(['menus', 'allergens'], 'view') }, async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const version = req.query?.version === 'live' ? 'live' : 'draft'
    if (version === 'draft' && !permissionAtLeast(await permissionLevel(req, 'menus'), 'view')) {
      throw httpError(403, 'Your role doesn\'t have access to Menus. The Allergy check page shows what guests are served.')
    }
    const data = await withTenant(req.tenantId, tx => loadAllergenMatrix(tx, req.params.id, req.tenantId, { version }))
    if (!data) throw httpError(404, version === 'live' ? 'This menu has not been published yet' : 'Menu not found')
    return data
  })

  // Menus whose allergens or dietary tags aren't all live yet (the matrix's notice).
  app.get('/allergens/unpublished', async (req) => {
    return withTenant(req.tenantId, tx => allergenStatus(tx, req.tenantId))
  })

  // Publish allergens and dietary tags of every menu, nothing else.
  app.post('/allergens/publish', { preHandler: PERM.manage }, async (req) => {
    const result = await withTenant(req.tenantId, tx =>
      publishAllergens(tx, req.tenantId, { by: req.user?.email ?? null }))
    if (result.live_menu_ids.length) announceMenus(req.tenantId, result.live_menu_ids, req.log)
    return result
  })

  // One dish's calories on the draft (inventory.one-dish-calories): writes menu_items.calories only,
  // never the rest of the tree (no whole-tree PATCH), so an edit made on the Menus page meanwhile
  // stands. Used by Accept on a calorie check; never publishes.
  app.put('/:id/items/:itemId/calories', { preHandler: requirePermission('menus', 'manage') }, async (req) => {
    const uuidOk = v => z.string().uuid().safeParse(v).success
    if (!uuidOk(req.params.id) || !uuidOk(req.params.itemId)) throw httpError(404, 'Dish not found')
    // recheck: false = a calorie check's own Accept, which records its decision itself.
    const body = z.object({ calories: z.number().int().min(0).max(100000).nullable(), recheck: z.boolean().optional() }).strict().parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const [dish] = await tx`
        UPDATE menu_items i SET calories = ${body.calories}
          FROM menu_sections s
         WHERE i.id = ${req.params.itemId} AND i.tenant_id = ${req.tenantId}
           AND s.id = i.section_id AND s.tenant_id = i.tenant_id AND s.menu_id = ${req.params.id}
        RETURNING i.id, i.name, i.calories`
      if (!dish) throw httpError(404, 'Dish not found')
      await tx`UPDATE menus SET updated_at = now() WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (body.recheck !== false) {
        const { allergensChanged } = await import('../services/allergenCheckSvc.js')
        await allergensChanged(tx, req, { kind: 'menu', dishIds: [dish.id], words: dish.name + '\'s calories saved' })
      }
      return { id: dish.id, name: dish.name, calories: dish.calories }
    })
  })

  app.put('/:id/allergens', { preHandler: requirePermission('menus', 'manage') }, async (req) => {
    if (!z.string().uuid().safeParse(req.params.id).success) throw httpError(404, 'Menu not found')
    const body = AllergenMatrixBody.parse(req.body)
    const result = await withTenant(req.tenantId, async tx => {
      // Publishing locks every menu (publishAllergens()); take the locks
      // before the save touches this menu's row, in the same order.
      if (body.publish) await tx`SELECT id FROM menus WHERE tenant_id = ${req.tenantId} ORDER BY id FOR UPDATE`
      const [menu] = await tx`
        SELECT id FROM menus WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!menu) throw httpError(404, 'Menu not found')
      const itemIds = [...new Set(body.items.map(i => i.item_id))]
      const owned = itemIds.length ? await tx`
        SELECT i.id FROM menu_items i
          JOIN menu_sections s ON s.id = i.section_id
         WHERE s.menu_id = ${menu.id} AND i.tenant_id = ${req.tenantId}
           AND i.id = ANY(${itemIds}::uuid[])
      ` : []
      if (owned.length !== itemIds.length) throw httpError(422, 'Some dishes are not on this menu any more. Reload and try again.')
      const tagRows = await tx`SELECT id, kind FROM menu_dietary_tags WHERE tenant_id = ${req.tenantId}`
      const tagById = Object.fromEntries(tagRows.map(t => [t.id, t]))
      if (itemIds.length) {
        await tx`
          DELETE FROM menu_item_dietary
           WHERE tenant_id = ${req.tenantId} AND item_id = ANY(${itemIds}::uuid[])
        `
        const rows = []
        for (const it of body.items) {
          for (const [tagId, level] of Object.entries(it.levels)) {
            const tag = tagById[tagId]
            if (tag) rows.push({ item_id: it.item_id, tag_id: tagId, tenant_id: req.tenantId, level: tagLevel(tag, level) })
          }
        }
        if (rows.length) {
          await tx`INSERT INTO menu_item_dietary ${tx(rows, 'item_id', 'tag_id', 'tenant_id', 'level')} ON CONFLICT DO NOTHING`
        }
        await tx`UPDATE menus SET updated_at = now() WHERE id = ${menu.id}`
        // The dishes whose declaration was saved: their checks worked out again (inventory.allergen-hooks-more),
        // unless the save is an allergen check's own Accept (recheck: false), which records its decision itself.
        if (body.recheck !== false) {
          const { allergensChanged } = await import('../services/allergenCheckSvc.js')
          await allergensChanged(tx, req, { kind: 'menu', dishIds: itemIds, words: 'Allergens saved on Allergens by dish' })
        }
      }
      const matrix = await loadAllergenMatrix(tx, menu.id, req.tenantId)
      if (!body.publish) return matrix
      const published = await publishAllergens(tx, req.tenantId, { by: req.user?.email ?? null })
      return { ...matrix, published }
    })
    if (result.published?.live_menu_ids.length) announceMenus(req.tenantId, result.published.live_menu_ids, req.log)
    return result
  })

  // ════════════════════════════════════════════════════════════
  //   DIETARY TAGS — list / create / patch / delete
  // ════════════════════════════════════════════════════════════

  app.get('/dietary/all', async (req) => {
    return withTenant(req.tenantId, tx => tx`
      SELECT * FROM menu_dietary_tags WHERE tenant_id = ${req.tenantId}
      ORDER BY kind = 'allergen', sort_order, label
    `)
  })

  app.post('/dietary', { preHandler: PERM.manage}, async (req, reply) => {
    const body = DietaryBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      await refuseOldCode(tx, req.tenantId, body.code)
      return tx`
        INSERT INTO menu_dietary_tags (tenant_id, code, label, glyph, colour, sort_order, kind, show_on_menu)
        VALUES (${req.tenantId}, ${body.code}, ${body.label}, ${body.glyph}, ${body.colour}, ${body.sort_order}, ${body.kind}, ${body.show_on_menu})
        RETURNING *`
    })
    return reply.code(201).send(row)
  })

  // ── Allergen notice (migration 147) ─────────────────────────
  // The words and the key shown under menus. Which tags the key lists is
  // menu_dietary_tags.in_key (sent as key_tag_ids, returned by /dietary/all).
  app.get('/allergen-notice', async (req) => {
    return withTenant(req.tenantId, tx => loadAllergenNotice(tx, req.tenantId))
  })

  app.put('/allergen-notice', { preHandler: PERM.manage}, async (req) => {
    const body = NoticeBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await tx`
        INSERT INTO menu_allergen_notice (tenant_id, title, body, removable_note, ordering_text, used_only)
        VALUES (${req.tenantId}, ${body.title}, ${body.body}, ${body.removable_note}, ${body.ordering_text}, ${body.used_only})
        ON CONFLICT (tenant_id) DO UPDATE SET
          title = EXCLUDED.title, body = EXCLUDED.body, removable_note = EXCLUDED.removable_note,
          ordering_text = EXCLUDED.ordering_text, used_only = EXCLUDED.used_only
      `
      if (body.key_tag_ids) {
        await tx`
          UPDATE menu_dietary_tags SET in_key = (id = ANY(${body.key_tag_ids}::uuid[]))
           WHERE tenant_id = ${req.tenantId}
        `
      }
      return loadAllergenNotice(tx, req.tenantId)
    })
  })

  // Adds whichever of the 14 standard allergens the tenant doesn't have.
  app.post('/dietary/standard-allergens', { preHandler: PERM.manage}, async (req) => {
    const added = await withTenant(req.tenantId, tx => ensureStandardAllergens(tx, req.tenantId))
    return { added: added.length }
  })

  // Drag order of one list (allergens or dietary tags): ids in their new order.
  app.patch('/dietary/reorder', { preHandler: PERM.manage}, async (req) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE menu_dietary_tags SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
      return { ok: true }
    })
  })

  app.patch('/dietary/:id', { preHandler: PERM.manage}, async (req) => {
    const body = DietaryBody.partial().parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      const [tag] = await tx`
        SELECT * FROM menu_dietary_tags WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!tag) throw httpError(404, 'Dietary tag not found')
      if (body.kind === 'dietary' && tag.standard_key) {
        throw httpError(422, `${tag.label} is one of the 14 standard allergens, so it stays an allergen.`)
      }
      // The menus published before keep the code it has now (migration 406).
      if (body.code && body.code !== tag.code) {
        await refuseOldCode(tx, req.tenantId, body.code, tag.id)
        body.old_codes = [...new Set([...tag.old_codes, tag.code])].filter(c => c !== body.code)
        fields.push('old_codes')
      }
      const [row] = await tx`
        UPDATE menu_dietary_tags SET ${tx(body, ...fields)}
         WHERE id = ${tag.id} AND tenant_id = ${req.tenantId}
         RETURNING *
      `
      if (row.code !== tag.code) await moveTagCode(tx, req.tenantId, tag.code, row.code)
      // A dietary tag has no levels: an allergen turned into one keeps
      // every dish it was on, as plain "has it".
      if (body.kind === 'dietary' && tag.kind === 'allergen') {
        await tx`
          UPDATE menu_item_dietary SET level = 'contains'
           WHERE tag_id = ${tag.id} AND tenant_id = ${req.tenantId} AND level <> 'contains'
        `
      }
      return row
    })
  })

  // Moves every dish link of a tag onto another tag, then deletes it.
  // A dish that has both keeps the stronger level, as the menus guests see
  // do (shared/menuTags.js withCodesNow()).
  app.post('/dietary/:id/merge', { preHandler: PERM.manage}, async (req) => {
    const { into_id } = z.object({ into_id: z.string().uuid() }).parse(req.body)
    if (into_id === req.params.id) throw httpError(422, 'Pick a different tag to merge into')
    return withTenant(req.tenantId, async tx => {
      const pair = await tx`
        SELECT id, kind, label, code, old_codes FROM menu_dietary_tags
         WHERE tenant_id = ${req.tenantId} AND id = ANY(${[req.params.id, into_id]}::uuid[])
      `
      const from = pair.find(t => t.id === req.params.id)
      const into = pair.find(t => t.id === into_id)
      if (!from || !into) throw httpError(404, 'Dietary tag not found')
      if (into.kind !== 'allergen') await refuseIfGuestsSee(tx, req.tenantId, from)
      const moved = await tx`
        INSERT INTO menu_item_dietary (item_id, tag_id, tenant_id, level)
        SELECT item_id, ${into.id}, tenant_id, CASE WHEN ${into.kind === 'allergen'}::boolean THEN level ELSE 'contains' END
          FROM menu_item_dietary
         WHERE tag_id = ${from.id} AND tenant_id = ${req.tenantId}
        ON CONFLICT (item_id, tag_id) DO UPDATE SET level = EXCLUDED.level
         WHERE array_position(${WEAKEST_FIRST}::text[], EXCLUDED.level::text)
             > array_position(${WEAKEST_FIRST}::text[], menu_item_dietary.level::text)
        RETURNING item_id
      `
      await tx`DELETE FROM menu_dietary_tags WHERE id = ${from.id} AND tenant_id = ${req.tenantId}`
      // The menus published before have the joined tag's code: it means this one now.
      await tx`UPDATE menu_dietary_tags SET old_codes = ${[...new Set([...into.old_codes, from.code, ...from.old_codes])]}::text[]
                WHERE id = ${into.id} AND tenant_id = ${req.tenantId}`
      await tx`
        UPDATE menus SET updated_at = now()
         WHERE tenant_id = ${req.tenantId} AND id IN (
           SELECT s.menu_id FROM menu_items i JOIN menu_sections s ON s.id = i.section_id
            WHERE i.id = ANY(${moved.map(r => r.item_id)}::uuid[]))
      `
      return { ok: true, moved: moved.length }
    })
  })

  app.delete('/dietary/:id', { preHandler: PERM.manage}, async (req) => {
    return withTenant(req.tenantId, async tx => {
      const [tag] = await tx`SELECT id, label, kind FROM menu_dietary_tags WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!tag) throw httpError(404, 'Dietary tag not found')
      await refuseIfGuestsSee(tx, req.tenantId, tag)
      await tx`DELETE FROM menu_dietary_tags WHERE id = ${tag.id} AND tenant_id = ${req.tenantId}`
      return { ok: true }
    })
  })

  // ════════════════════════════════════════════════════════════
  //   VARIANT GROUPS — tenant-wide reusable option sets
  // ════════════════════════════════════════════════════════════

  app.get('/variant-groups', async (req) => {
    return withTenant(req.tenantId, tx => loadVariantGroups(tx, req.tenantId))
  })

  app.post('/variant-groups', { preHandler: PERM.manage}, async (req, reply) => {
    const body = VariantGroupBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [g] = await tx`
        INSERT INTO menu_variant_groups (tenant_id, name, display_name, sort_order, price_mode, min_select, max_select, pos_prefixes, allow_repeat, on_request,
                                         kiosk_display, scale_low, scale_high, kiosk_pick_photo, kiosk_pick_scale,
                                         kiosk_tiles, kiosk_pictures, kiosk_entrance, variation_type)
        VALUES (${req.tenantId}, ${body.name}, ${body.display_name || null}, ${body.sort_order}, ${body.price_mode},
                ${Math.min(body.min_select, body.max_select)}, ${body.max_select}, ${body.pos_prefixes},
                ${body.allow_repeat}, ${body.on_request},
                ${body.kiosk_display ?? null}, ${body.scale_low || null}, ${body.scale_high || null}, ${body.kiosk_pick_photo},
                ${body.kiosk_pick_photo === 'corner' ? body.kiosk_pick_scale : null},
                ${body.kiosk_tiles ?? null}, ${body.kiosk_pictures ?? null}, ${body.kiosk_entrance ?? null}, ${body.variation_type ?? null})
        RETURNING *
      `
      const options = []
      for (const [i, o] of (body.options || []).entries()) {
        const [opt] = await tx`
          INSERT INTO menu_variant_options (group_id, tenant_id, label, price_pence, sort_order, child_group_id, image_url, photo_url, description, level)
          VALUES (${g.id}, ${req.tenantId}, ${o.label}, ${o.price_pence}, ${o.sort_order ?? i},
                  ${await childGroup(tx, req.tenantId, o.child_group_id, g.id)},
                  ${o.image_url || null}, ${o.photo_url || null}, ${o.description || null}, ${o.level ?? null})
          RETURNING *
        `
        options.push(opt)
      }
      return { ...g, options }
    })
    return reply.code(201).send(row)
  })

  app.patch('/variant-groups/:id', { preHandler: PERM.manage}, async (req) => {
    const body = VariantGroupBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const [g] = await tx`
        UPDATE menu_variant_groups
           SET name = ${body.name}, sort_order = ${body.sort_order},
               display_name = ${body.display_name === undefined ? tx`display_name` : (body.display_name || null)},
               price_mode = ${body.price_mode},
               min_select = ${Math.min(body.min_select, body.max_select)}, max_select = ${body.max_select},
               pos_prefixes = ${body.pos_prefixes},
               allow_repeat = ${body.allow_repeat}, on_request = ${body.on_request},
               kiosk_display = ${body.kiosk_display ?? null}, scale_low = ${body.scale_low || null}, scale_high = ${body.scale_high || null},
               kiosk_pick_photo = ${body.kiosk_pick_photo},
               kiosk_pick_scale = ${body.kiosk_pick_photo === 'corner' ? body.kiosk_pick_scale : null},
               kiosk_tiles = ${body.kiosk_tiles === undefined ? tx`kiosk_tiles` : body.kiosk_tiles},
               kiosk_pictures = ${body.kiosk_pictures === undefined ? tx`kiosk_pictures` : body.kiosk_pictures},
               kiosk_entrance = ${body.kiosk_entrance === undefined ? tx`kiosk_entrance` : body.kiosk_entrance},
               variation_type = ${body.variation_type === undefined ? tx`variation_type` : body.variation_type},
               updated_at = now()
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
         RETURNING *
      `
      if (!g) throw httpError(404, 'Option group not found')

      const keepIds = []
      const options = []
      for (const [i, o] of (body.options || []).entries()) {
        if (o.id) {
          const [opt] = await tx`
            UPDATE menu_variant_options
               SET label = ${o.label}, price_pence = ${o.price_pence}, sort_order = ${i},
                   child_group_id = ${await childGroup(tx, req.tenantId, o.child_group_id, g.id)},
                   image_url = ${o.image_url || null}, photo_url = ${o.photo_url || null}, description = ${o.description || null}, level = ${o.level ?? null}
             WHERE id = ${o.id} AND group_id = ${g.id} AND tenant_id = ${req.tenantId}
             RETURNING *
          `
          if (opt) { keepIds.push(opt.id); options.push(opt) }
        } else {
          const [opt] = await tx`
            INSERT INTO menu_variant_options (group_id, tenant_id, label, price_pence, sort_order, child_group_id, image_url, photo_url, description, level)
            VALUES (${g.id}, ${req.tenantId}, ${o.label}, ${o.price_pence}, ${i},
                    ${await childGroup(tx, req.tenantId, o.child_group_id, g.id)},
                    ${o.image_url || null}, ${o.photo_url || null}, ${o.description || null}, ${o.level ?? null})
            RETURNING *
          `
          keepIds.push(opt.id)
          options.push(opt)
        }
      }
      if (keepIds.length) {
        await tx`
          DELETE FROM menu_variant_options
           WHERE group_id = ${g.id} AND tenant_id = ${req.tenantId}
             AND NOT (id = ANY(${keepIds}::uuid[]))
        `
      } else {
        await tx`DELETE FROM menu_variant_options WHERE group_id = ${g.id} AND tenant_id = ${req.tenantId}`
      }
      return { ...g, options }
    })
  })

  app.delete('/variant-groups/:id', { preHandler: PERM.manage}, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM menu_variant_groups WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      RETURNING id
    `)
    if (!row) throw httpError(404, 'Option group not found')
    return { ok: true }
  })

  // A copy of a group with every setting and option, placed just after it,
  // named "<name> (copy)". Not attached to any dish. Translations of the
  // options (and the scale words) come along under the new ids; an option
  // that opened the group itself opens the copy.
  app.post('/variant-groups/:id/copy', { preHandler: PERM.manage }, async (req, reply) => {
    const row = await withTenant(req.tenantId, async tx => {
      const [src] = await tx`
        SELECT * FROM menu_variant_groups WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!src) throw httpError(404, 'Option group not found')
      await tx`
        UPDATE menu_variant_groups SET sort_order = sort_order + 1
         WHERE tenant_id = ${req.tenantId} AND sort_order > ${src.sort_order}
      `
      const { id: _id, created_at: _c, updated_at: _u, ...cols } = src
      const [g] = await tx`
        INSERT INTO menu_variant_groups ${tx({
          ...cols,
          name: (src.name.slice(0, 73) + ' (copy)'),
          sort_order: src.sort_order + 1,
        })}
        RETURNING *
      `
      const opts = await tx`
        SELECT * FROM menu_variant_options
         WHERE group_id = ${src.id} AND tenant_id = ${req.tenantId}
         ORDER BY sort_order, label
      `
      const options = []
      const keys = [['group:' + src.id + ':scale_low', 'group:' + g.id + ':scale_low'],
                    ['group:' + src.id + ':scale_high', 'group:' + g.id + ':scale_high']]
      for (const o of opts) {
        const { id: oldId, group_id: _g, ...ocols } = o
        const [opt] = await tx`
          INSERT INTO menu_variant_options ${tx({
            ...ocols,
            group_id: g.id,
            child_group_id: o.child_group_id === src.id ? g.id : o.child_group_id,
          })}
          RETURNING *
        `
        options.push(opt)
        for (const f of ['label', 'description']) keys.push(['option:' + oldId + ':' + f, 'option:' + opt.id + ':' + f])
      }
      for (const [from, to] of keys) {
        await tx`
          INSERT INTO menu_translations (tenant_id, lang, key, text, updated_by)
          SELECT tenant_id, lang, ${to}, text, updated_by FROM menu_translations
           WHERE tenant_id = ${req.tenantId} AND key = ${from}
          ON CONFLICT DO NOTHING
        `
      }
      return { ...g, options }
    })
    return reply.code(201).send(row)
  })

  // ════════════════════════════════════════════════════════════
  //   TRANSLATIONS — the menu's words in other languages for kiosks
  //   (migration 172, services/translationSvc.js, shared/kiosk.js TK)
  // ════════════════════════════════════════════════════════════

  // Every word a kiosk can show, the language's translations, and whether
  // Claude can suggest the missing ones. builtin: the words a kiosk already
  // has in this language without a translation (its own words, the 14
  // allergens' names), shown on the page as hints. source: the language the
  // menu is written in (the first kiosk design's; English with none). No
  // lang: the first language a kiosk offers besides the menu's own, else the
  // first other language.
  app.get('/translations', { preHandler: requirePermission('menus', 'view') }, async (req) => {
    return withTenant(req.tenantId, async tx => {
      const designs = await tx`SELECT settings FROM kiosk_designs WHERE tenant_id = ${req.tenantId} ORDER BY created_at`
      const normal = designs.map(d => normaliseDesign(d.settings))
      const source = normal[0]?.languages.source || 'en'
      const used = new Set(normal.flatMap(d => d.languages.enabled))
      const others = KIOSK_LANGUAGES.map(l => l.code).filter(c => c !== source)
      const lang = req.query.lang ? checkLang(String(req.query.lang)) : (others.find(c => used.has(c)) || others[0])
      const [sources, rows, standard] = await Promise.all([
        translationSources(tx, req.tenantId),
        tx`SELECT key, text, updated_by, updated_at FROM menu_translations WHERE tenant_id = ${req.tenantId} AND lang = ${lang}`,
        tx`SELECT code, standard_key FROM menu_dietary_tags WHERE tenant_id = ${req.tenantId} AND standard_key IS NOT NULL`,
      ])
      const builtin = {}
      for (const s of sources) {
        if (s.key.startsWith('ui:')) builtin[s.key] = uiText(lang, s.key.slice(3))
      }
      for (const t of standard) {
        const name = ALLERGEN_NAMES[lang]?.[t.standard_key]
        if (name) builtin[TK.tag(t.code)] = name
      }
      return {
        lang,
        source,
        designs: designs.length,
        languages: KIOSK_LANGUAGES.map(l => ({ ...l, on_a_kiosk: used.has(l.code) })),
        sources,
        texts: Object.fromEntries(rows.map(r => [r.key, r.text])),
        builtin,
        ai: await chatConfigured(),
      }
    })
  })

  app.put('/translations', { preHandler: PERM.manage }, async (req) => {
    const body = z.object({
      lang:  z.string().regex(/^[a-z]{2}$/),
      texts: z.record(z.string().max(200), z.string().max(2000)),
    }).refine(b => Object.keys(b.texts).length <= 5000, { message: 'Too many words in one save' }).parse(req.body)
    return withTenant(req.tenantId, tx => saveTranslations(tx, req.tenantId, body.lang, body.texts, req.user?.email ?? null))
  })

  // Claude's suggestions for words without a translation (or the keys given),
  // AI_BATCH at a time. Nothing is saved: the page shows them to check first.
  app.post('/translations/ai', { preHandler: PERM.manage }, async (req) => {
    const body = z.object({
      lang:   z.string().regex(/^[a-z]{2}$/),
      source: z.string().regex(/^[a-z]{2}$/).default('en'),
      keys:   z.array(z.string().max(200)).max(1000).optional(),
      skip:   z.array(z.string().max(200)).max(5000).default([]),
    }).parse(req.body)
    checkLang(body.lang)
    const { todo } = await withTenant(req.tenantId, async tx => {
      const sources = await translationSources(tx, req.tenantId)
      const have = new Set((await tx`SELECT key FROM menu_translations WHERE tenant_id = ${req.tenantId} AND lang = ${body.lang}`).map(r => r.key))
      const skip = new Set(body.skip)
      const wanted = body.keys ? new Set(body.keys) : null
      // Built-in kiosk words come in every language already.
      return { todo: sources.filter(s => (wanted ? wanted.has(s.key) : !have.has(s.key) && !s.key.startsWith('ui:')) && !skip.has(s.key)) }
    })
    const batch = todo.slice(0, AI_BATCH)
    const texts = await aiTranslate(req.tenantId, {
      lang: body.lang, source: body.source, items: batch, person: { sub: req.user?.sub, email: req.user?.email },
    })
    return { texts, left: Math.max(0, todo.length - batch.length) }
  })

  // ════════════════════════════════════════════════════════════
  //   SEED — POST /menus/seed/:slug → create a sample One Thai menu
  // ════════════════════════════════════════════════════════════

  app.post('/seed/:slug', { preHandler: PERM.manage}, async (req, reply) => {
    const seed = SEED_BY_SLUG[req.params.slug]
    if (!seed) throw httpError(404, `Unknown seed: ${req.params.slug}`)
    const venue_id = req.body?.venue_id || null

    const created = await withTenant(req.tenantId, async tx => {
      // Ensure the seed's dietary tags and the standard allergens exist
      // before items can reference them.
      await ensureDietaryTags(tx, req.tenantId, ONETHAI_DIETARY_TAGS)
      await ensureStandardAllergens(tx, req.tenantId)

      // Make the slug unique within the chosen scope (tenant or venue).
      let slug = seed.slug
      let n = 2
      while (true) {
        const [hit] = venue_id
          ? await tx`SELECT 1 FROM menus WHERE tenant_id = ${req.tenantId} AND venue_id = ${venue_id} AND slug = ${slug} LIMIT 1`
          : await tx`SELECT 1 FROM menus WHERE tenant_id = ${req.tenantId} AND venue_id IS NULL AND slug = ${slug} LIMIT 1`
        if (!hit) break
        slug = `${seed.slug}-${n++}`
      }

      const [m] = await tx`
        INSERT INTO menus (tenant_id, venue_id, name, slug, tagline, service_times, intro_line, is_published, sort_order, print_columns)
        VALUES (${req.tenantId}, ${venue_id}, ${seed.name}, ${slug},
                ${seed.tagline ?? null}, ${seed.service_times ?? null}, ${seed.intro_line ?? null},
                true, 0, ${seed.print_columns ?? 4})
        RETURNING *
      `
      await upsertMenuTree(tx, req.tenantId, m.id, seed)
      return loadMenuFull(tx, m.id, req.tenantId)
    })

    return reply.code(201).send(created)
  })

  }) // end adminMenuRoutes
}
