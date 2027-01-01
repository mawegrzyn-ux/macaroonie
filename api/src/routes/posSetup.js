// src/routes/posSetup.js
//
// Till (POS) setup and reports for the admin portal, /api/pos. docs/POS.md.
//
//   GET    /venues/:venueId/setup                 everything the setup page shows
//   PATCH  /venues/:venueId/settings              till settings (receipt, VAT number, tenders, Cash Recon map, ...)
//   POST   /venues/:venueId/revenue-streams       + PATCH/DELETE /revenue-streams/:id, PUT /venues/:venueId/revenue-streams/order
//                                                 (a stream's order types: on/off, ask for a name / tent number;
//                                                 the order types themselves are tenant-wide, routes/taxSetup.js)
//   POST   /venues/:venueId/printers              + PATCH/DELETE /printers/:id (migration 191: connection 'hub'
//                                                 = a network printer the venue hub prints to, 'device' = plugged
//                                                 into a till or kitchen screen, printed by its browser, or into the
//                                                 venue hub's computer with local_id = which USB printer, migration
//                                                 195). Kitchen tickets go where the kitchen flow's printer boxes are
//   POST   /venues/:venueId/link                  { code, device_id? | name, kind?, settings? } link a device
//                                                 showing a code (migration 184): a new till, kitchen screen,
//                                                 kiosk or venue hub (hub/), or a new device for one already
//                                                 here. The only way a device is added: Store tech and the
//                                                 installer app
//   PATCH  /devices/:id                           name, settings (mode, revenue stream, receipt printer, floor area;
//                                                 a kiosk's design and card reader; a hub's auto_update)
//   POST   /devices/:id/update                    a venue hub installs its latest version at its next quiet moment
//   DELETE /devices/:id                           revoke
//   Self-order kiosks (docs/POS.md section 10; shared/kiosk.js; the kiosks themselves are devices of kind 'kiosk'):
//   GET    /kiosk-designs  POST /kiosk-designs  PUT/DELETE /kiosk-designs/:id   tenant-wide designs
//   POST   /kiosk-designs/:id/preview             { venue_id, revenue_stream_id, menu? 'live' | 'draft' } -> a signed
//                                                  preview link + menus_changed (menus with changes not published)
//   PUT    /kiosk-designs/:id/share               { venue_id, revenue_stream_id?, menu?, expires_on? } a lasting link
//                                                  for people outside the group (migrations 187, 188)
//   POST   /kiosk-designs/:id/share/new-link      a new link; the old one stops working
//   DELETE /kiosk-designs/:id/share               stop sharing
//   POST   /venues/:venueId/floor-areas           + PATCH/DELETE /floor-areas/:id
//   PUT    /floor-areas/:id/layout                tables' positions + decor in one save
//   PUT    /venues/:venueId/staff/:staffId/pos    PIN (or null to remove) and POS role
//   GET    /roles  POST /roles  PATCH/DELETE /roles/:id       POS roles (tenant-wide)
//   GET    /discounts  POST /discounts  PATCH/DELETE /discounts/:id  PUT /discounts/order
//                                                 the company's discounts the till offers (migration 225)
//   GET    /charges  POST /charges  PATCH/DELETE /charges/:id  PUT /charges/order  GET /charges/catalog
//                                                 the company's charges (migration 231, shared/pos/charges.js)
//   GET    /venues/:venueId/charge-rules          + PUT: the location's matrix, which charges a check
//                                                 of each revenue stream and order type gets
//   GET    /courses  POST /courses  PATCH/DELETE /courses/:id  PUT /courses/order
//   Reports (pos_reports):
//   GET    /venues/:venueId/days                  trading days (Z reports), newest first
//   GET    /venues/:venueId/days/:dayId           figures (live for the open day)
//   POST   /venues/:venueId/days/:dayId/fill-recon  write the day into Cash Recon
//   GET    /venues/:venueId/checks?day_id=&status=
//   GET    /checks/:id                            the check with its events
//   GET    /venues/:venueId/conflicts             refused till events
//   PATCH  /conflicts/:id                         mark resolved with a note
//   GET    /venues/:venueId/print-jobs            the print queue
//   POST   /print-jobs/:id/again                  print a failed job again
//   Kitchen screens (docs/POS.md section 9; shared/pos/kitchen.js):
//   POST   /venues/:venueId/kds-stations          + PATCH/DELETE /kds-stations/:id, PUT /venues/:venueId/kds-stations/order
//   POST   /venues/:venueId/kds-flows             a kitchen flow (empty, or a copy of another; migration 177)
//   PATCH  /kds-flows/:id                         rename;  DELETE /kds-flows/:id (not the one in use)
//   PUT    /kds-flows/:id                         a flow's links + where the designer draws each box
//                                                 + the stations it leaves out (off_station_ids, migration 182)
//   PUT    /venues/:venueId/kds-flows/order       the flows' order (the kitchen screen's flow list)
//   PUT    /venues/:venueId/kds-flows/active      put a flow in use: the event kitchen.flow_switched, decided by the
//                                                 sequencer like a kitchen screen's (switchFlow(), 29 Nov 2026)
//   POST   /venues/:venueId/kitchen-test          a signed link to the kitchen test bench (every screen on one page)
//   POST   /venues/:venueId/kitchen-live          a signed link to the live kitchen view (every screen with the real orders, 12 hours)
//   GET    /venues/:venueId/kitchen-report?from=&to=   speed of service per station, by hour, remakes
//   GET    /venues/:venueId/kitchen-report.csv?from=&to=  every bump and remake, for spreadsheets / BI
//   (kitchen screens themselves are devices of kind 'kds', added by POST /venues/:venueId/link;
//   prep times for Finish together Sleepers are routes/kitchenPrep.js, the kitchen area's)
//
// Setup needs pos_setup (view to read, manage to change); reports need
// pos_reports. Every query filters tenant_id itself.

import { z } from 'zod'
import { randomBytes, randomUUID } from 'node:crypto'
import { withTenant } from '../config/db.js'
import { atPracticeLocation, isPractice } from '../services/practice.js'
import { requireAuth, requirePermission, permissionLevel } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import {
  ensureSettings, settingsView, ownVenue, loadDiscounts, loadCharges,
  dayReport, fillReconFromDay, DEFAULT_COURSES,
} from '../services/posSvc.js'
import { reconFields } from '../services/reconFill.js'
import {
  stationSettings, flowProblems, flowWarnings, boxProblems, resolveSharedFlow, shareFlow, flowName, isExcept,
  STATION_KINDS, FLOW_TARGET_KINDS, BUMP_KINDS, NAMED_TARGET_KINDS, KIND_LABELS, SLEEP_MINS_MAX, STATUS_LOOKS, STATUS_ANIMS,
  SHARE_MODES, RUSH_COUNT_MAX, HOLD_MODES, EXTRA_MINS_MAX, dealPicks, KITCHEN_FLOW_SWITCH,
} from '../../../shared/pos/kitchen.js'
import { tableLabelSql } from '../../../shared/pos/tables.js'
import { MAX_TIMERS, TIMER_PER, TIMER_FROM_WHEN, normaliseTimers, timerProblems, resolveTimers } from '../../../shared/pos/kitchenTimers.js'
import { PULL_TIMES } from '../../../shared/pos/pullTimes.js'
import { cleanOrderRange, rangesOverlap, freeOrderRange, ORDER_NO_MAX } from '../../../shared/pos/numbers.js'
import { deviceOrigin, installerOrigin } from '../services/platformHost.js'
import { giveKey, linkCodeHash } from '../services/linkCodes.js'
import { standAt, whoPlays } from '../services/sceneSvc.js'
import { hubRelease } from '../services/hubRelease.js'
import { hubFirstWait } from '../services/hubFirstSvc.js'
import { forgetDevice } from './posApi.js'
import {
  ensureFlows, loadFlows, activeFlowOf, switchFlow, flowPlace, pinActiveFlows, gloriaFoodTypes, GF_TYPES, kitchenTestToken,
  kitchenLiveToken, readKitchenLiveToken, kitchenTimers, checkKdsDesign,
} from '../services/kitchenSvc.js'
import { checkDesign, ownDesign, brandedDesign, previewToken, menuChanges, unpricedDishes } from '../services/kioskSvc.js'
import { normaliseDesign } from '../../../shared/kiosk.js'
import { DEFAULT_POS_ROLES, PERMISSION_KEYS, normalisePermissions, MANAGER_ACTION_KEYS, normaliseApprovals } from '../../../shared/pos/permissions.js'
import { hashPin, PIN_PATTERN, weakPin, pinOverlaps } from '../../../shared/pos/pin.js'
import { TENDER_KEYS, VENUE_TENDERS } from '../../../shared/pos/checks.js'
import { ensureTaxDefaults, loadOrderTypes, loadStreams } from '../services/taxSvc.js'
import { DISCOUNT_SCOPES, DISCOUNTS_MAX, DISCOUNT_AMOUNT_MAX } from '../../../shared/pos/discounts.js'
import {
  CHARGES_MAX, CHARGE_PERCENT_MAX, CHARGE_AMOUNT_MAX, MIN_COVERS_MAX, CHARGE_ITEMS_MAX, CHARGE_SECTIONS_MAX,
} from '../../../shared/pos/charges.js'
import { tillsMayNeedConfig } from '../services/posNotify.js'
import { channelMenuTimes } from '../services/menuTimesSvc.js'
import { venueMenus } from '../services/tillLayoutSvc.js'

const UUID = z.string().uuid()
const TIME = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
const COLOUR = z.string().max(20).nullable().optional()
const HEX_COLOUR = z.string().regex(/^#[0-9a-f]{6}$/i)
const by = req => req.user?.email ?? null

const canSetupView = requirePermission('pos_setup', 'view')
const canSetup = requirePermission('pos_setup', 'manage')
// At a practice copy, the device someone switched on in its picture (the route asks for its code).
const canLink = async (req, reply) => (await atPracticeLocation(req.tenantId) ? canSetupView : canSetup)(req, reply)
const canReports = requirePermission('pos_reports', 'view')
const canReportsManage = requirePermission('pos_reports', 'manage')

/** Tell the venue's tills their config changed (they download it again). */
function configChanged(venueId) {
  broadcast('pos:' + venueId, { type: 'pos.config' })
}

/** A kiosk design changed: every venue with a kiosk downloads its config again. */
async function kiosksChanged(tx, tenantId) {
  const rows = await tx`SELECT DISTINCT venue_id FROM pos_devices WHERE tenant_id = ${tenantId} AND kind = 'kiosk' AND revoked_at IS NULL`
  for (const r of rows) configChanged(r.venue_id)
}

// How often the location's devices ask for changes (migration 216,
// shared/pos/pullTimes.js): seconds, within each one's limits.
const PULL_FIELD = Object.fromEntries(PULL_TIMES.map(d => [d.key,
  z.number().int().refine(v => (d.canBeOff && v === 0) || (v >= d.min && v <= d.max),
    { message: d.label + ': between ' + d.min + ' and ' + d.max + ' seconds' + (d.canBeOff ? ', or 0 for off' : '') }).optional()]))
const PullBody = z.object(PULL_FIELD)
const pullColumns = pull => Object.fromEntries(PULL_TIMES.filter(d => pull[d.key] != null).map(d => [d.column, pull[d.key]]))

const SettingsBody = z.object({
  day_starts_at:             TIME.optional(),
  vat_number:                z.string().max(40).nullable().optional(),
  receipt_name:              z.string().max(80).nullable().optional(),
  receipt_address:           z.array(z.string().max(80)).max(6).optional(),
  // The venue's own tenders. A gift voucher (tracked) isn't set here: tills offer it while vouchers are on or any was sold (T2, tillConfig()).
  tenders:                   z.array(z.object({ key: z.enum(VENUE_TENDERS.map(t => t.key)), label: z.string().min(1).max(30), enabled: z.boolean() })).optional(),
  tips_enabled:              z.boolean().optional(),
  auto_logout_secs:          z.number().int().min(0).max(3600).optional(),
  recon_map:                 z.object({
    income:  z.record(UUID, z.array(z.string().max(40)).max(20)).default({}),
    takings: z.record(UUID, z.array(z.enum(TENDER_KEYS)).max(10)).default({}),
    // 'service_charge' = every charge, 'charge:<name>' = one charge by name
    // (migration 225, shared/pos/charges.js), 'tips'.
    sc:      z.record(UUID, z.array(z.union([z.enum(['service_charge', 'tips']), z.string().regex(/^charge:\S.{0,59}$/)])).max(12)).default({}),
  }).optional(),
  recon_auto_fill:           z.boolean().optional(),
  kds_online_orders:         z.boolean().optional(),
  kds_online_ready:          z.boolean().optional(),
  // GloriaFood orders on the kitchen screens (migration 178).
  kds_gloriafood:            z.boolean().optional(),
  kds_gloriafood_types:      z.record(z.enum(GF_TYPES), UUID.nullable()).optional(),
  kds_gloriafood_lead_mins:  z.number().int().min(0).max(240).optional(),
  pull:                      PullBody.optional(),
  // Hub first (migration 218): devices on the venue network talk to the venue hub first.
  hub_first:                 z.boolean().optional(),
  // Migration 224: actions that need a manager every time
  // (shared/pos/permissions.js MANAGER_ACTIONS). The receipt when a check is
  // paid and the order prompt are the revenue stream's (migration 296).
  // Migration 228: the till layout this venue's tills use (null = the standard screen).
  till_layout_id:            UUID.nullable().optional(),
  // Migration 246: the layout (made for a phone) tills draw on a phone-sized screen.
  phone_layout_id:           UUID.nullable().optional(),
  approvals:                 z.object(Object.fromEntries(MANAGER_ACTION_KEYS.map(k => [k, z.boolean().optional()]))).strict().optional(),
})

// Ask for a customer name / tent number when the order type is picked:
// off, ask (can be skipped) or required.
const PROMPTS = ['off', 'ask', 'required']
const StreamOrderType = z.object({
  order_type_id: UUID,
  enabled:       z.boolean(),
  ask_name:      z.enum(PROMPTS).default('off'),
  ask_tent:      z.enum(PROMPTS).default('off'),
})
// A discount on the company's list (shared/pos/discounts.js): a percent with
// two decimals, or pence.
const DiscountBody = z.object({
  name:          z.string().trim().min(1).max(60),
  kind:          z.enum(['percent', 'amount']),
  value:         z.number().positive(),
  scope:         z.enum(DISCOUNT_SCOPES).default('any'),
  needs_manager: z.boolean().default(false),
}).superRefine((d, ctx) => {
  if (d.kind === 'percent' && d.value > 100) ctx.addIssue({ code: 'custom', path: ['value'], message: 'A percent is at most 100' })
  if (d.kind === 'amount' && (!Number.isInteger(d.value) || d.value > DISCOUNT_AMOUNT_MAX)) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: 'An amount is whole pence, at most £1,000' })
  }
})
const discountValue = d => (d.kind === 'percent' ? Math.round(d.value * 100) / 100 : d.value)

// A charge on the company's list (shared/pos/charges.js, migration 231).
const ChargeBody = z.object({
  name:        z.string().trim().min(1).max(60),
  kind:        z.enum(['percent', 'amount']),
  value:       z.number().positive(),
  optional:    z.boolean().default(false),
  min_covers:  z.number().int().min(0).max(MIN_COVERS_MAX).default(0),
  tax_rate_id: UUID.nullable().optional(),
  // On the whole check, or only on the dishes and sections named; an amount
  // once, or for each dish it counts.
  basis:       z.enum(['check', 'dishes']).default('check'),
  per:         z.enum(['check', 'dish']).default('check'),
  item_ids:    z.array(UUID).max(CHARGE_ITEMS_MAX).default([]),
  section_ids: z.array(UUID).max(CHARGE_SECTIONS_MAX).default([]),
}).superRefine((c, ctx) => {
  if (c.kind === 'percent' && c.value > CHARGE_PERCENT_MAX) ctx.addIssue({ code: 'custom', path: ['value'], message: 'A percent is at most ' + CHARGE_PERCENT_MAX })
  if (c.kind === 'amount' && (!Number.isInteger(c.value) || c.value > CHARGE_AMOUNT_MAX)) {
    ctx.addIssue({ code: 'custom', path: ['value'], message: 'An amount is whole pence, at most £1,000' })
  }
})
const ChargeRulesBody = z.object({
  rules: z.array(z.object({ charge_id: UUID, revenue_stream_id: UUID, order_type_id: UUID })).max(4000),
})

const StreamBody = z.object({
  name:                      z.string().trim().min(1).max(60),
  menu_ids:                  z.array(UUID).max(20).default([]),
  colour:                    COLOUR,
  is_active:                 z.boolean().default(true),
  default_order_type_id:     UUID.nullable().optional(),
  order_types:               z.array(StreamOrderType).max(50).optional(),
  // Migration 231: asking how many guests when a table opens (off, ask = can
  // be skipped, must), and whether the stream's checks use courses.
  covers:                    z.enum(['off', 'ask', 'must']).default('ask'),
  courses:                   z.boolean().default(true),
  // Migration 246: seat numbers on its checks, a switch of their own.
  seats:                     z.boolean().default(true),
  // Migration 296 (venue settings before): the receipt when a check is paid,
  // and how the till asks a new order's order type, name and tent number:
  // one screen, or two steps (the order type first).
  receipt_mode:              z.enum(['ask', 'always', 'never']).default('ask'),
  order_prompt:              z.enum(['one', 'two']).default('one'),
})

const PrinterBody = z.object({
  name:              z.string().trim().min(1).max(60),
  kind:              z.enum(['station', 'receipt']).default('station'),
  // 'hub': a network printer (host, port) the venue hub prints to; 'device':
  // plugged into a till or kitchen screen (device_id), printed by its browser,
  // or into the venue hub's computer (device_id = the hub, migration 195),
  // with local_id naming which of its USB printers.
  connection:        z.enum(['hub', 'device']).default('hub'),
  device_id:         UUID.nullable().optional(),
  local_id:          z.string().trim().max(200).nullable().optional(),
  host:              z.string().trim().max(120).nullable().optional(),
  port:              z.number().int().min(1).max(65535).default(9100),
  columns:           z.number().int().min(24).max(64).default(42),
  // Migration 254: the commands the hub sends. 'escpos' (Epson and most), or
  // 'star' (Star printers in Star Line Mode). Device printers print through
  // the browser and ignore it.
  language:          z.enum(['escpos', 'star']).default('escpos'),
  // Migration 324: an impact (dot-matrix) printer, e.g. an Epson TM-U220:
  // logos and QR codes are left off its tickets (shared/pos/ticketGraphics.js).
  impact:            z.boolean().default(false),
  backup_printer_id: UUID.nullable().optional(),
  is_active:         z.boolean().default(true),
})

const DeviceSettings = z.object({
  mode:               z.enum(['table', 'counter']).default('table'),
  revenue_stream_id:  UUID.nullable().optional(),
  receipt_printer_id: UUID.nullable().optional(),
  floor_area_id:      UUID.nullable().optional(),
  // Kitchen screens (kind 'kds'): which stations it shows (it can switch
  // between them), the view it opens on, tickets across, text size, beep.
  station_ids:        z.array(UUID).max(12).optional(),
  view:               z.enum(['tickets', 'on_order']).optional(),
  columns:            z.number().int().min(3).max(10).optional(),
  text_size:          z.enum(['normal', 'large', 'xl']).optional(),
  sound:              z.boolean().optional(),
  // Its flow button may put another kitchen flow in use (absent = yes).
  can_switch_flow:    z.boolean().optional(),
  // What a ticket's title shows (shared/orderInfo.js): 'auto' = the table or
  // the name, else the order number, tent, table or customer name picked.
  ticket_main:        z.enum(['auto', 'number', 'tent', 'table', 'name']).optional(),
  // Self-order kiosks (kind 'kiosk', shared/kiosk.js): its design (null = the
  // tenant's first).
  design_id:          UUID.nullable().optional(),
  // Kitchen screens (kind 'kds', migration 355): the screen design it draws
  // (null = the group's default). A key of its own: design_id is a kiosk design.
  kds_design_id:      UUID.nullable().optional(),
  // Customer displays (kind 'display', migration 440): its design (null = the
  // group's first) and the till or kiosk whose order it shows (null = on its own).
  display_design_id:  UUID.nullable().optional(),
  source_id:          UUID.nullable().optional(),
  // A till's or kiosk's card machine (migration 193): a pos_card_readers id
  // at its venue, or 'none'.
  card_reader:        z.union([z.literal('none'), UUID]).optional(),
  // A venue hub (migration 195): installs its new versions by itself (absent = yes).
  auto_update:        z.boolean().optional(),
  // A till's own receipt when a check is paid (migration 224) and order
  // prompt (migration 226): 'stream' (or absent) = the check's revenue
  // stream's (migration 296; shared/pos/tillSettings.js).
  receipt_mode:       z.enum(['stream', 'ask', 'always', 'never']).optional(),
  order_prompt:       z.enum(['stream', 'one', 'two']).optional(),
  // A till's own screen layout (migration 228): 'venue' (or absent) = the
  // venue's, 'standard' = the standard screen, or a pos_till_layouts id.
  till_layout:        z.union([z.enum(['venue', 'standard']), UUID]).optional(),
  // A till's own covers and courses (migration 231): 'stream' (or absent) =
  // the check's revenue stream's setting.
  covers:             z.enum(['stream', 'off', 'ask', 'must']).optional(),
  courses:            z.enum(['stream', 'on', 'off']).optional(),
  // Till fixes (14 Nov 2026, device settings are jsonb): its own seats
  // ('stream' or absent = the check's revenue stream's, migration 246); a
  // counter till's Send button (absent = none: counter orders go to the
  // kitchen as they are paid); what Pay does on a table-service till with
  // items not sent yet ('ask' or absent = asks first, 'send' = sends them
  // and fires waiting courses); a table-service till's tables (absent = yes,
  // false = only tabs and orders); its tables and tabs on a phone ('tiles'
  // or absent, 'list' = rows to swipe: left sends or fires, right pays);
  // and on its dish buttons how many of the dish are on the order (absent =
  // no). pos/src/lib/checkOps.js reads them.
  seats:              z.enum(['stream', 'on', 'off']).optional(),
  counter_send:       z.boolean().optional(),
  unsent_at_pay:      z.enum(['ask', 'send']).optional(),
  tables:             z.boolean().optional(),
  phone_tables:       z.enum(['tiles', 'list']).optional(),
  item_counts:        z.boolean().optional(),
  // Till phone improvements (14 Nov 2026, jsonb, read by
  // pos/src/lib/checkOps.js): what a swipe left on a table's row does first
  // when the check has both ('send' or absent = sends what is new, 'fire' =
  // fires the course waiting; each falls back to the other, and a swipe
  // always asks first); leaving a table-service order with items not sent
  // ('ask' or absent = asks whether to send them first, 'leave' = leaves;
  // migration 295 made ask the default);
  // and, with item counts on, taking one off a counted dish (a swipe left
  // on its row in a list, a long press on a button; absent = no).
  swipe_left:         z.enum(['send', 'fire']).optional(),
  leave_unsent:       z.enum(['leave', 'ask']).optional(),
  count_take_off:     z.boolean().optional(),
  // A till's or kiosk's own counter order numbers (migration 217,
  // shared/pos/numbers.js): no two at a location may overlap.
  order_numbers:      z.object({
    from: z.number().int().min(1).max(ORDER_NO_MAX),
    to:   z.number().int().min(1).max(ORDER_NO_MAX),
  }).refine(r => r.from <= r.to, 'The first order number comes before the last').nullable().optional(),
}).default({})

// Tills and kiosks give out counter order numbers.
const NUMBERED_KINDS = ['terminal', 'kiosk']

// What a device showing a link code can become, in the words the refusals use.
const LINK_KINDS = ['terminal', 'kds', 'kiosk', 'display', 'hub']
// The kinds that can be added before there is a device to link. A hub is made by its installer on the PC.
const WAITING_KINDS = ['terminal', 'kds', 'kiosk', 'display']
const LINK_KIND_NAME = { terminal: 'a till', kds: 'a kitchen screen', kiosk: 'a self-order kiosk', display: 'a customer display', hub: 'a venue hub' }

const KioskDesignBody = z.object({
  name:     z.string().trim().min(1).max(80),
  settings: z.record(z.any()).default({}),
})

const SummaryMember = z.object({
  kind:  z.enum(['dish', 'option']),
  id:    UUID.nullable().optional(),
  label: z.string().trim().min(1).max(120),
  qty:   z.number().int().min(1).max(100).default(1),
})

const StationSettings = z.object({
  target_mins:    z.number().int().min(1).max(120).default(8),
  late_mins:      z.number().int().min(1).max(240).default(12),
  show_held:      z.boolean().default(true),
  // Show orders before their dishes reach this station (default: the pass
  // only; stationSettings()). Expo / runner: their bump finishes them.
  show_upcoming:  z.boolean().optional(),
  summary_groups: z.array(z.object({
    id:      z.string().min(1).max(40),
    name:    z.string().trim().min(1).max(40),
    members: z.array(SummaryMember).max(60).default([]),
  })).max(12).default([]),
  // A Splitter's pieces (kind 'balance', migration 183): what a dish counts
  // when it shares tickets between stations (a dish counts its quantity otherwise).
  pieces: z.array(SummaryMember).max(60).default([]),
  // A Splitter's big tickets: null keeps each ticket on one station; N
  // shares a ticket's dishes between them when more than N pieces reach it.
  split_above: z.number().int().min(0).max(999).nullable().default(null),
  // How a Splitter shares: by pieces still to cook, or Smart (by speed).
  share_mode: z.enum(SHARE_MODES).default('pieces'),
  // A Splitter's busy order type rule: once rush_count or more orders of
  // rush_type_id are waiting at its stations, that type's tickets go to
  // rush_station_id and the rest to the others. Off: no rush_type_id.
  rush_type_id:    UUID.nullable().default(null),
  rush_count:      z.number().int().min(1).max(RUSH_COUNT_MAX).default(5),
  rush_station_id: UUID.nullable().default(null),
  // A Sleeper (migration 200): how long it holds the dishes that reach it
  // (a Fixed wait), or the most it holds one (Finish together, 29 Nov 2026).
  delay_mins: z.number().int().min(1).max(SLEEP_MINS_MAX).default(5),
  // A Sleeper's way of holding: 'fixed' every dish delay_mins, 'together'
  // the dishes sent together finish together (shared/pos/kitchen.js decideHolds()).
  hold_mode: z.enum(HOLD_MODES).default('fixed'),
  // A prep station: minutes added to every dish's prep time there (Finish together).
  extra_mins: z.number().int().min(0).max(EXTRA_MINS_MAX).default(0),
  // A kitchen printer box (migration 191): the printer its dishes print on.
  printer_id: UUID.nullable().optional(),
  // A kitchen printer box's own ticket design (28 Nov 2026): one of the
  // company's kitchen designs (print_designs); null = the venue's kitchen
  // ticket design. checkStationDesign() refuses any other id.
  design_id: UUID.nullable().optional(),
  // The pass and runners: ticking off every dish bumps the ticket (off: the
  // packing check, it waits for READY / DONE). kitchen.item_checked.
  bump_when_checked: z.boolean().default(false),
  // A Setter (migration 203): how order ready boards show its status.
  status_look:   z.enum(STATUS_LOOKS.map(x => x.key)).default('text'),
  status_colour: HEX_COLOUR.default('#f59e0b'),
  status_text:   z.string().trim().max(40).default(''),
  status_anim:   z.enum(STATUS_ANIMS.map(x => x.key)).default('none'),
  status_lamp:   z.number().int().min(1).max(3).default(2),
}).refine(s => s.late_mins >= s.target_mins, { message: 'Late must be the same as or after the target time', path: ['late_mins'] })
  .refine(s => !s.rush_type_id === !s.rush_station_id, { message: 'Pick the order type and the station its busy orders go to', path: ['rush_station_id'] })

const StationBody = z.object({
  name:      z.string().trim().min(1).max(40),
  kind:      z.enum(STATION_KINDS).default('prep'),
  colour:    COLOUR,
  settings:  StationSettings.default({}),
  is_active: z.boolean().default(true),
})

// The kitchen flow: links from Orders in (from null) or a station to a
// station, each with an optional filter (shared/pos/kitchen.js itemRoute()),
// and where the designer draws each box ('start' = Orders in).
const FlowTarget = z.object({
  kind: z.enum(FLOW_TARGET_KINDS),
  id:   z.string().max(40).nullable().optional(),
  // A shared flow's revenue streams and tills / kiosks, by name (migration 192).
  name: z.string().trim().max(60).nullable().optional(),
})
const FlowName = z.string().trim().min(1).max(40)
const NewFlowBody = z.object({
  name:      FlowName,
  // Start from a copy of this flow's links and layout: one of the venue's own
  // or a shared one (either way round).
  copy_from: UUID.nullable().optional(),
  // Shared by every location (migration 192), else the venue's own.
  shared:    z.boolean().default(false),
})
// A link: from Orders in (null) or a box / station to another. exclude
// (Except, migration 204): every dish but the ones targets names. always
// (migration 255): every dish it takes follows it, whatever other links decide.
const FlowLink = z.object({
  from:    UUID.nullable(),
  to:      UUID,
  targets: z.array(FlowTarget).max(300).default([]),
  exclude: z.boolean().default(false),
  always:  z.boolean().default(false),
})
const FlowLayout = z.record(z.string().max(40), z.object({
  x: z.number().min(-2000).max(20000),
  y: z.number().min(-2000).max(20000),
})).default({})
// A timer (migration 265, shared/pos/kitchenTimers.js): from Orders in
// ('start') or a box / station to a box / station someone taps.
const FlowTimer = z.object({
  id:          z.string().max(40).optional(),
  name:        z.string().trim().max(40).default(''),
  from:        z.union([z.literal('start'), UUID]),
  from_when:   z.enum(TIMER_FROM_WHEN).default('reached'),
  to:          UUID,
  per:         z.enum(TIMER_PER).default('dish'),
  target_mins: z.number().int().min(1).max(240),
})
const FlowTimers = z.array(FlowTimer).max(MAX_TIMERS).default([])
// A shared flow: named boxes (each location's station of that name) and links between them.
const SharedFlowBody = z.object({
  boxes: z.array(z.object({
    id:   UUID,
    name: z.string().trim().min(1).max(40),
    kind: z.enum(STATION_KINDS),
  })).max(80),
  links: z.array(FlowLink).max(400),
  layout: FlowLayout,
  timers: FlowTimers,
})
const KdsFlowBody = z.object({
  // The venue's stations this flow leaves out (migration 182).
  off_station_ids: z.array(UUID).max(300).default([]),
  links: z.array(FlowLink).max(400),
  layout: FlowLayout,
  timers: FlowTimers,
})

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const AreaBody = z.object({
  name:              z.string().trim().min(1).max(60),
  width:             z.number().int().min(6).max(80).default(24),
  height:            z.number().int().min(4).max(60).default(16),
  revenue_stream_id: UUID.nullable().optional(),
  sort_order:        z.number().int().optional(),
})

const Decor = z.object({
  id:   z.string().max(40),
  kind: z.enum(['label', 'wall', 'bar', 'plant']),
  x: z.number().min(0).max(80), y: z.number().min(0).max(60),
  w: z.number().min(0.2).max(80), h: z.number().min(0.2).max(60),
  text: z.string().max(40).nullable().optional(),
})

const LayoutBody = z.object({
  tables: z.array(z.object({
    id: UUID,
    x: z.number().min(0).max(80), y: z.number().min(0).max(60),
    w: z.number().min(0.5).max(20), h: z.number().min(0.5).max(20),
    shape: z.enum(['rect', 'round']).default('rect'),
    rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  })).max(300),
  decor: z.array(Decor).max(200).default([]),
})

const StaffPosBody = z.object({
  pin:         z.string().regex(PIN_PATTERN, 'A PIN is 4 to 6 digits').nullable().optional(),
  pos_role_id: UUID.nullable().optional(),
})

const RoleBody = z.object({
  name:        z.string().trim().min(1).max(60),
  permissions: z.record(z.string(), z.union([z.boolean(), z.number()])).default({}),
})

const CourseBody = z.object({
  name:            z.string().trim().min(1).max(40),
  short_name:      z.string().trim().max(6).nullable().optional(),
  hold_by_default: z.boolean().default(false),
  colour:          COLOUR,
  is_active:       z.boolean().default(true),
})

const OrderBody = z.object({ ids: z.array(UUID).max(200) })

async function ownRow(tx, table, tenantId, id, what) {
  const [row] = await tx`SELECT * FROM ${tx(table)} WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!row) throw httpError(404, what + ' not found')
  return row
}

/** A flow's links, in the shape shared/pos/kitchen.js uses. */
export async function loadFlowLinks(tx, tenantId, flowId) {
  return tx`
    SELECT id, from_station_id AS "from", to_station_id AS "to", targets, exclude, always
      FROM kds_flow_edges WHERE tenant_id = ${tenantId} AND flow_id = ${flowId}
     ORDER BY sort_order, created_at`
}

/**
 * The setup's dishes ({ id, section_id, name, price_pence, kind, combo }) as
 * the page gets them: a meal deal with its choices as `picks` (dealPicks()
 * in shared/pos/kitchen.js), so the kitchen flow designer's Check a dish
 * routes it the way the kitchen does, each pick its own way (dishRoute()).
 */
function withDealPicks(items) {
  const itemsById = {}
  const sectionItems = {}
  for (const i of items) {
    itemsById[i.id] = i
    ;(sectionItems[i.section_id] ||= []).push(i.id)
  }
  return items.map(({ kind, combo, ...i }) => (kind === 'combo'
    ? { ...i, picks: dealPicks(itemsById[i.id], { itemsById, sectionItems }) }
    : i))
}

/** A flow as the setup page shows it: a venue's own with its links, a shared one with its boxes. */
function flowView(f, links = []) {
  return f.shared || f.venue_id === null
    ? { id: f.id, name: f.name, sort_order: f.sort_order, layout: f.layout || {}, shared: true, off_station_ids: [], boxes: f.boxes || [], links: (f.box_links || []).map(l => ({ ...l, exclude: isExcept(l), always: !!l.always })), timers: f.timers || [] }
    : { id: f.id, name: f.name, sort_order: f.sort_order, layout: f.layout || {}, shared: false, off_station_ids: f.off_station_ids || [], links, timers: f.timers || [] }
}

/**
 * Every location's stations (a shared flow's boxes are matched by name), and
 * the revenue stream and till / kiosk names in use anywhere (a shared flow's
 * filters name them).
 */
async function sharedPlaces(tx, tenantId) {
  const [venues, stations, streams, devices, flows, settings] = await Promise.all([
    tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} ORDER BY name`,
    tx`SELECT id, venue_id, name, kind, is_active FROM kds_stations WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
    tx`SELECT name FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`,
    tx`SELECT name FROM pos_devices WHERE tenant_id = ${tenantId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL ORDER BY created_at`,
    tx`SELECT id, venue_id FROM kds_flows WHERE tenant_id = ${tenantId} ORDER BY (venue_id IS NULL), sort_order, created_at, id`,
    tx`SELECT venue_id, kds_active_flow_id FROM pos_settings WHERE tenant_id = ${tenantId}`,
  ])
  // Each location's flow in use (the one its settings name, else its first), as loadFlows() + activeFlowOf().
  const setting = Object.fromEntries(settings.map(s => [s.venue_id, s.kds_active_flow_id]))
  const activeAt = venueId => activeFlowOf(flows.filter(f => f.venue_id === venueId || f.venue_id === null), setting[venueId])?.id || null
  const distinct = rows => {
    const seen = new Set()
    const out = []
    for (const r of rows) {
      const name = String(r.name || '').trim().replace(/\s+/g, ' ')
      if (name && !seen.has(flowName(name))) { seen.add(flowName(name)); out.push(name) }
    }
    return out
  }
  return {
    kds_locations: venues.map(v => ({
      id: v.id, name: v.name, active_flow_id: activeAt(v.id),
      stations: stations.filter(st => st.venue_id === v.id).map(st => ({ id: st.id, name: st.name, kind: st.kind, is_active: st.is_active })),
    })),
    kds_shared_names: { revenue_stream: distinct(streams), device: distinct(devices) },
  }
}

/** The venue's flows (its own, then shared ones) with their links, the one in use and the last switch (the setup page). */
async function flowsView(tx, tenantId, venueId, settings) {
  const flows = await ensureFlows(tx, tenantId, venueId)
  const own = flows.filter(f => !f.shared)
  const links = own.length ? await tx`
    SELECT id, flow_id, from_station_id AS "from", to_station_id AS "to", targets, exclude, always
      FROM kds_flow_edges WHERE tenant_id = ${tenantId} AND flow_id = ANY(${own.map(f => f.id)}::uuid[])
     ORDER BY sort_order, created_at` : []
  return {
    kds_flows: flows.map(f => flowView(f, links.filter(l => l.flow_id === f.id).map(({ flow_id, ...l }) => l))),
    kds_active_flow_id: activeFlowOf(flows, settings.kds_active_flow_id)?.id || null,
    kds_flow_switched_at: settings.kds_flow_switched_at || null,
    kds_flow_switched_by: settings.kds_flow_switched_by || null,
    ...await sharedPlaces(tx, tenantId),
  }
}

/** A flow of the tenant's (a venue's own, or shared: venue_id null), or 404. */
async function ownFlow(tx, tenantId, id) {
  const [f] = await tx`
    SELECT id, venue_id, name, layout, sort_order, off_station_ids, boxes, box_links, timers, venue_id IS NULL AS shared
      FROM kds_flows WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!f) throw httpError(404, 'Kitchen flow not found')
  return f
}

/**
 * Is the name taken? A venue's own flow can't share a name with its other
 * flows or a shared one (kitchen screens list them together); a shared flow
 * (venueId null) with any flow anywhere.
 */
async function flowNameTaken(tx, tenantId, venueId, name, exceptId = null) {
  const [hit] = await tx`
    SELECT 1 FROM kds_flows
     WHERE tenant_id = ${tenantId} AND lower(btrim(name)) = lower(btrim(${name}))
       ${venueId ? tx`AND (venue_id = ${venueId} OR venue_id IS NULL)` : tx``}
       ${exceptId ? tx`AND id <> ${exceptId}` : tx``}`
  return !!hit
}

/** Shared flows changed: every venue's tills and kitchen screens download their config again. */
async function everyVenueChanged(tx, tenantId) {
  const rows = await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId}`
  return () => rows.forEach(r => configChanged(r.id))
}

/**
 * A link's filters, checked. Dishes and sections are collected for one
 * check (menuIds); order types are the company's. A venue's own flow names
 * revenue streams and tills / kiosks by id (the venue's); a shared flow by
 * name (each location's own).
 */
function cleanTargets(list, { shared, streams, devices, orderTypes, menuIds }) {
  const isUuid = v => typeof v === 'string' && UUID.safeParse(v).success
  const seen = new Set()
  const out = []
  for (const t of list) {
    let target
    if (t.kind === 'default') target = { kind: 'default' }
    else if (shared && NAMED_TARGET_KINDS.includes(t.kind)) {
      const name = String(t.name || '').trim().replace(/\s+/g, ' ')
      if (!name) throw httpError(422, t.kind === 'device' ? 'A link filter needs a till or kiosk name' : 'A link filter needs a revenue stream name')
      target = { kind: t.kind, name }
    } else {
      target = { kind: t.kind, id: t.id || null }
      if (!target.id) throw httpError(422, 'A link filter needs a dish, section, till, revenue stream or order type')
      if (!isUuid(target.id)) throw httpError(422, 'A link filter wasn\'t found')
      if (t.kind === 'revenue_stream' && !streams.has(target.id)) throw httpError(422, 'Revenue stream not found')
      if (t.kind === 'device' && !devices.has(target.id)) throw httpError(422, 'Till or kiosk not found')
      if (t.kind === 'order_type' && !orderTypes.has(target.id)) throw httpError(422, 'Order type not found')
      if (t.kind === 'item' || t.kind === 'section') menuIds.add(target.id)
    }
    const key = target.kind + ':' + (target.id || flowName(target.name) || '')
    if (!seen.has(key)) { seen.add(key); out.push(target) }
  }
  return out
}

async function checkMenuTargets(tx, tenantId, menuIds) {
  const ids = [...menuIds]
  if (!ids.length) return
  const found = await tx`
    SELECT id FROM menu_items WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])
    UNION SELECT id FROM menu_sections WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
  if (found.length !== ids.length) throw httpError(422, 'A dish or section wasn\'t found')
}

/** Something a flow filter names is gone: take it out of every filter. A link
 *  left with no filter at all named only that, so it goes too (an empty
 *  filter would mean every dish); an Except link left with none took every
 *  other dish, so it now takes every dish. */
async function dropFlowTarget(tx, tenantId, kind, id) {
  const rows = await tx`
    SELECT id, targets, exclude FROM kds_flow_edges
     WHERE tenant_id = ${tenantId} AND targets @> ${tx.json([{ kind, id }])}`
  for (const r of rows) {
    const left = r.targets.filter(t => !(t.kind === kind && t.id === id))
    if (left.length || r.exclude) {
      await tx`
        UPDATE kds_flow_edges SET targets = ${tx.json(left)}, exclude = ${r.exclude && left.length > 0}
         WHERE id = ${r.id} AND tenant_id = ${tenantId}`
    } else await tx`DELETE FROM kds_flow_edges WHERE id = ${r.id} AND tenant_id = ${tenantId}`
  }
}

/** A kitchen printer box prints on one of the venue's printers (not one plugged into a kiosk). */
async function checkStationPrinter(tx, tenantId, venueId, settings) {
  if (!settings.printer_id) return
  const [p] = await tx`
    SELECT p.id, d.kind AS device_kind FROM pos_printers p
      LEFT JOIN pos_devices d ON d.id = p.device_id AND d.tenant_id = p.tenant_id
     WHERE p.id = ${settings.printer_id} AND p.tenant_id = ${tenantId} AND p.venue_id = ${venueId}`
  if (!p) throw httpError(422, 'Printer not found')
  if (p.device_kind === 'kiosk') throw httpError(422, 'A printer plugged into a kiosk prints that kiosk\'s receipts only')
}

/** A kitchen printer box's own ticket design is one of the company's kitchen designs (print designs are company wide). */
async function checkStationDesign(tx, tenantId, settings) {
  if (!settings.design_id) return
  const [d] = await tx`SELECT kind FROM print_designs WHERE id = ${settings.design_id} AND tenant_id = ${tenantId}`
  if (!d) throw httpError(422, 'Ticket design not found')
  if (d.kind !== 'kitchen') throw httpError(422, 'Pick a kitchen ticket design: a receipt design can\'t print kitchen tickets')
}

/**
 * A printer plugged into a device: one of the venue's tills or kitchen
 * screens (they collect its tickets), a kiosk (its own receipts only), or
 * the venue hub's computer (migration 195; local_id = which USB printer).
 * Returns { deviceId, localId }.
 */
async function checkPrinterDevice(tx, tenantId, venueId, body) {
  if (body.connection !== 'device') return { deviceId: null, localId: null }
  if (!body.device_id) throw httpError(422, 'Pick the till or kitchen screen the printer is plugged into')
  const [d] = await tx`
    SELECT id, kind FROM pos_devices
     WHERE id = ${body.device_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL`
  if (!d) throw httpError(422, 'Device not found')
  if (!['terminal', 'kds', 'kiosk', 'hub'].includes(d.kind)) throw httpError(422, 'A printer can be plugged into a till, a kitchen screen, a kiosk or the venue hub')
  if (d.kind !== 'hub') return { deviceId: d.id, localId: null }
  if (!body.local_id) throw httpError(422, 'Pick which printer plugged into the hub this is')
  return { deviceId: d.id, localId: body.local_id }
}

/** A Splitter's pieces name the tenant's own dishes. */
async function checkPieces(tx, tenantId, settings) {
  const ids = [...new Set((settings.pieces || []).filter(m => m.kind === 'dish').map(m => m.id).filter(Boolean))]
  if (!ids.length) return
  const found = await tx`SELECT id FROM menu_items WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
  if (found.length !== ids.length) throw httpError(422, 'Dish not found')
  for (const m of settings.pieces) if (m.kind === 'dish' && !m.id) throw httpError(422, 'Pick the dish that counts')
}

/**
 * A Splitter's busy order type rule names the tenant's order type and a
 * station of the venue that makes or checks dishes (not the box itself).
 * Other kinds keep no Splitter settings.
 */
async function checkSplitterRule(tx, tenantId, venueId, body, id = null) {
  const s = body.settings
  if (body.kind !== 'balance') {
    Object.assign(s, { share_mode: 'pieces', rush_type_id: null, rush_station_id: null })
    return
  }
  if (!s.rush_type_id) return
  const [type] = await tx`SELECT 1 FROM order_types WHERE tenant_id = ${tenantId} AND id = ${s.rush_type_id}`
  if (!type) throw httpError(422, 'Order type not found')
  if (s.rush_station_id === id) throw httpError(422, 'Pick one of the stations it shares with for the busy orders')
  const [to] = await tx`SELECT kind FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ${s.rush_station_id}`
  if (!to) throw httpError(422, 'Station not found')
  if (!BUMP_KINDS.includes(to.kind)) throw httpError(422, 'The busy orders go to a station that makes or checks dishes')
}

/** Splitters whose busy orders went to a station that's gone or stopped bumping: their rule goes off. */
async function dropBusyStation(tx, tenantId, venueId, stationId) {
  await tx`
    UPDATE kds_stations
       SET settings = settings || '{"rush_type_id": null, "rush_station_id": null}'::jsonb
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'balance'
       AND settings->>'rush_station_id' = ${stationId}`
}

/**
 * A station that is (now) a Splitter: off every kitchen screen, and its
 * links out of every flow go only to stations that bump, with no filters.
 */
async function tidyBalanceBox(tx, tenantId, venueId, stationId) {
  await tx`
    DELETE FROM kds_flow_edges e USING kds_stations t
     WHERE e.tenant_id = ${tenantId} AND e.from_station_id = ${stationId} AND t.id = e.to_station_id
       AND t.kind <> ALL(${BUMP_KINDS})`
  await tx`
    UPDATE kds_flow_edges SET targets = '[]'::jsonb, exclude = false, always = false
     WHERE tenant_id = ${tenantId} AND from_station_id = ${stationId} AND (targets <> '[]'::jsonb OR exclude OR always)`
  await dropDeviceStation(tx, tenantId, venueId, stationId)
}

/** Kitchen screens that showed a station: take it off their list. */
async function dropDeviceStation(tx, tenantId, venueId, stationId) {
  const devices = await tx`SELECT id, settings FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'kds'`
  for (const d of devices) {
    const ids = (d.settings?.station_ids || []).filter(x => x !== stationId)
    if (ids.length !== (d.settings?.station_ids || []).length) {
      await tx`UPDATE pos_devices SET settings = ${tx.json({ ...d.settings, station_ids: ids })} WHERE id = ${d.id} AND tenant_id = ${tenantId}`
    }
  }
}

export function deviceView(d) {
  const wait = d.kind === 'hub' ? hubFirstWait(d.app_version) : null
  return {
    id: d.id, name: d.name, kind: d.kind, short_code: d.short_code, settings: d.settings || {},
    paired: !!d.secret_hash, paired_at: d.paired_at, last_seen_at: d.last_seen_at,
    app_version: d.app_version, user_agent: d.user_agent, revoked_at: d.revoked_at,
    created_at: d.created_at,
    // Used from the live restaurant's picture (migration 429), not standing in the restaurant.
    in_picture: !!d.scene_place,
    // A venue hub (migration 195): what it last said about itself, and Update
    // now; hub_first_from: the version hub first waits for when it is older
    // (hubFirstWait(): its set-up tells it hub first is off), else null, and
    // hub_first_for why: 'flows' (older than the kitchen flow's version) or
    // 'vouchers' (it can't pass gift vouchers to the cloud; H1).
    ...(d.kind === 'hub' ? {
      info: d.info || null, info_at: d.info_at || null, update_requested_at: d.update_requested_at || null,
      hub_first_from: wait?.from || null, hub_first_for: wait?.why || null,
    } : {}),
    // A customer display's own screen, as it last said ({ width, height }).
    ...(d.kind === 'display' ? { info: d.info || null } : {}),
  }
}

// A kiosk design's lasting preview link (migration 187; share_menu 188).
const SHARE_COLS = ['share_token', 'share_venue_id', 'share_stream_id', 'share_menu', 'share_expires_at', 'share_created_at', 'share_created_by', 'share_views', 'share_last_viewed_at']
const newShareToken = () => randomBytes(24).toString('base64url')
function shareView(d) {
  if (!d?.share_token) return null
  return {
    url: deviceOrigin('kiosk') + '/?kiosk_share=' + d.share_token,
    venue_id: d.share_venue_id,
    revenue_stream_id: d.share_stream_id,
    menu: d.share_menu === 'draft' ? 'draft' : 'live',
    expires_at: d.share_expires_at,
    expired: !!d.share_expires_at && new Date(d.share_expires_at) <= new Date(),
    created_at: d.share_created_at,
    created_by: d.share_created_by,
    views: d.share_views || 0,
    last_viewed_at: d.share_last_viewed_at,
  }
}

/** { version } of the hub's code on this server, or null when its files aren't here. */
function latestHub() {
  try { return { version: hubRelease().version } } catch { return null }
}

async function nextShortCode(tx, tenantId, venueId, kind) {
  const rows = await tx`SELECT short_code FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  const used = new Set(rows.map(r => r.short_code))
  const prefix = kind === 'hub' ? 'H' : kind === 'kds' ? 'K' : kind === 'kiosk' ? 'KS' : kind === 'display' ? 'D' : 'T'
  for (let n = 1; n < 1000; n++) if (!used.has(prefix + n)) return prefix + n
  return prefix + rows.length + 1
}

export default async function posSetupRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── Setup snapshot ──────────────────────────────────────────────
  app.get('/venues/:venueId/setup', { preHandler: canSetupView }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const tenantId = req.tenantId
    return withTenant(tenantId, async tx => {
      const venue = await ownVenue(tx, tenantId, venueId)
      const settings = await ensureSettings(tx, tenantId, venueId)
      await ensureTaxDefaults(tx, tenantId)
      const [streams, orderTypes, printers, devices, areas, tables, staff, roles, courses, { menus, sections, items }, kdsStations, kdsFlows, kioskDesigns, jobCounts] = await Promise.all([
        loadStreams(tx, tenantId, venueId),
        loadOrderTypes(tx, tenantId),
        tx`SELECT id, name, kind, connection, device_id, local_id, host, port, columns, language, impact, backup_printer_id, sort_order, is_active, status, status_at
             FROM pos_printers WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, name`,
        tx`SELECT * FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY revoked_at NULLS FIRST, created_at`,
        tx`SELECT id, name, width, height, revenue_stream_id, decor, sort_order FROM floor_areas
            WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, name`,
        tx`SELECT id, label, min_covers, max_covers, section_id, floor_area_id, pos_x::float8 AS x, pos_y::float8 AS y,
                  pos_w::float8 AS w, pos_h::float8 AS h, shape, rotation, sort_order
             FROM tables WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active AND NOT COALESCE(is_unallocated, false)
            ORDER BY sort_order, label`,
        tx`SELECT id, name, pos_role_id, (pos_pin_hash IS NOT NULL) AS has_pin, is_active
             FROM cash_staff WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active ORDER BY sort_order, name`,
        tx`SELECT id, name, permissions, sort_order FROM pos_roles WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
        tx`SELECT id, name, short_name, hold_by_default, colour, sort_order, is_active FROM pos_courses
            WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
        venueMenus(tx, tenantId, venueId),
        tx`SELECT id, name, kind, colour, settings, sort_order, is_active FROM kds_stations
            WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, name`,
        flowsView(tx, tenantId, venueId, settings),
        tx`SELECT id, name, settings, updated_at, share_token IS NOT NULL AS shared FROM kiosk_designs WHERE tenant_id = ${tenantId} ORDER BY created_at`,
        // Each printer's waiting and failed tickets (the last day).
        tx`SELECT printer_id, count(*) FILTER (WHERE status IN ('queued', 'printing'))::int AS waiting,
                  count(*) FILTER (WHERE status = 'failed')::int AS failed
             FROM pos_print_jobs
            WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND created_at > now() - interval '1 day' AND printer_id IS NOT NULL
            GROUP BY printer_id`,
      ])
      const jobsOf = Object.fromEntries(jobCounts.map(j => [j.printer_id, { waiting: j.waiting, failed: j.failed }]))
      // A GloriaFood link (migration 159): its orders can go to the kitchen
      // screens (migration 178), each GloriaFood order type to one of ours.
      const [gfLink] = await tx`SELECT show_on_board FROM gloriafood_venue_links WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
      const gloriafood = gfLink
        ? { show_on_board: gfLink.show_on_board, types: (await gloriaFoodTypes(tx, tenantId, settings.kds_gloriafood_types)).map }
        : null
      // Sections and dishes (venueMenus(), read with the menus above), for the
      // kitchen flow's link filters (and each dish's price, for the till
      // layout designer's preview); option groups with their own kiosk look
      // (migration 206), for the kiosk design editor's groups shown their own way.
      // Each menu's times on the tills (Menus > Menu times, migration 230),
      // for the till layout designer's Menus zone: false = off on the tills.
      const tillTimes = await channelMenuTimes(tx, tenantId, venueId, 'till')
      const [optionGroups, tillLayouts] = await Promise.all([
        tx`SELECT id, name, display_name, kiosk_display, kiosk_tiles, kiosk_pictures, kiosk_entrance
             FROM menu_variant_groups WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
        // Till layouts (migration 228), for the venue's and each till's choice
        // (phone: made for a phone, shared/pos/tillLayout.js).
        tx`SELECT id, name, COALESCE(layout->>'phone', 'false') = 'true' AS phone
             FROM pos_till_layouts WHERE tenant_id = ${tenantId} ORDER BY lower(name), created_at`,
      ])
      return {
        venue: { id: venue.id, name: venue.name },
        settings: settingsView(settings),
        revenue_streams: streams, order_types: orderTypes,
        printers: printers.map(p => ({ ...p, jobs: jobsOf[p.id] || { waiting: 0, failed: 0 } })),
        devices: devices.map(d => deviceView(d)),
        floor_areas: areas.map(a => ({ ...a, decor: a.decor || [] })),
        tables, staff,
        roles: roles.map(r => ({ ...r, permissions: normalisePermissions(r.permissions || {}) })),
        courses, sections, items: withDealPicks(items),
        menus: menus.map(m => ({ ...m, till_times: tillTimes[m.id] ?? null })),
        option_groups: optionGroups,
        kds_stations: kdsStations.map(s => ({ ...s, settings: stationSettings(s) })),
        ...kdsFlows,
        kiosk_designs: kioskDesigns.map(d => ({ id: d.id, name: d.name, settings: normaliseDesign(d.settings), updated_at: d.updated_at, shared: d.shared })),
        till_layouts: tillLayouts,
        // The company's charges with where each is on at this venue (migration 231).
        charges: await loadCharges(tx, tenantId, venueId),
        recon_fields: await reconFields(tx, tenantId, venueId),
        gloriafood,
        till_url: deviceOrigin('terminal'),
        installer_url: installerOrigin(),
        device_urls: { terminal: deviceOrigin('terminal'), kds: deviceOrigin('kds'), kiosk: deviceOrigin('kiosk'), display: deviceOrigin('display') },
        // The venue hub's latest version (migration 195), to say whether a hub is up to date.
        hub_release: latestHub(),
      }
    })
  })

  // ── Settings ────────────────────────────────────────────────────
  app.patch('/venues/:venueId/settings', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const body = SettingsBody.parse(req.body)
    const out = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      await ensureSettings(tx, req.tenantId, venueId)
      const set = { ...body, updated_at: new Date() }
      if (body.tenders) set.tenders = tx.json(body.tenders)
      if (body.recon_map) set.recon_map = tx.json(body.recon_map)
      if (body.kds_gloriafood_types) {
        const ids = [...new Set(Object.values(body.kds_gloriafood_types).filter(Boolean))]
        const known = ids.length ? await tx`SELECT id FROM order_types WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids}::uuid[])` : []
        if (known.length !== ids.length) throw httpError(422, 'Order type not found')
        set.kds_gloriafood_types = tx.json(body.kds_gloriafood_types)
      }
      if (body.till_layout_id) {
        const [l] = await tx`SELECT id FROM pos_till_layouts WHERE id = ${body.till_layout_id} AND tenant_id = ${req.tenantId}`
        if (!l) throw httpError(422, 'Till layout not found')
      }
      if (body.phone_layout_id) {
        const [l] = await tx`SELECT id, layout FROM pos_till_layouts WHERE id = ${body.phone_layout_id} AND tenant_id = ${req.tenantId}`
        if (!l) throw httpError(422, 'Till layout not found')
        if (!l.layout?.phone) throw httpError(422, 'Pick a layout made for a phone (its Made for setting in the designer).', { code: 'phone_layout' })
      }
      if (body.approvals) set.approvals = tx.json(normaliseApprovals(body.approvals))
      delete set.pull
      if (body.pull) Object.assign(set, pullColumns(body.pull))
      const keys = Object.keys(set)
      const [row] = await tx`
        UPDATE pos_settings SET ${tx(set, ...keys)}
         WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}
         RETURNING *`
      return settingsView(row)
    })
    configChanged(venueId)
    // Menu screens read their pull times (and the hub's address) from their config too.
    if (body.pull || body.hub_first !== undefined) broadcast('screens:' + venueId, { type: 'screens.changed' })
    return out
  })

  // The same pull times at every location of the group (Device updates →
  // Use these at every location).
  app.post('/pull-times/everywhere', { preHandler: canSetup }, async req => {
    const pull = PullBody.parse(req.body?.pull || {})
    const cols = pullColumns(pull)
    if (!Object.keys(cols).length) throw httpError(400, 'Nothing to copy')
    const venues = await withTenant(req.tenantId, async tx => {
      const rows = await tx`SELECT id FROM venues WHERE tenant_id = ${req.tenantId} ORDER BY name`
      for (const v of rows) {
        await ensureSettings(tx, req.tenantId, v.id)
        await tx`UPDATE pos_settings SET ${tx({ ...cols, updated_at: new Date() })} WHERE venue_id = ${v.id} AND tenant_id = ${req.tenantId}`
      }
      return rows
    })
    for (const v of venues) {
      configChanged(v.id)
      broadcast('screens:' + v.id, { type: 'screens.changed' })
    }
    return { venues: venues.length }
  })

  // ── Revenue streams ─────────────────────────────────────────────
  async function checkMenus(tx, tenantId, venueId, ids) {
    if (!ids.length) return
    const rows = await tx`SELECT id FROM menus WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[]) AND (venue_id IS NULL OR venue_id = ${venueId})`
    if (rows.length !== new Set(ids).size) throw httpError(422, 'A chosen menu isn\'t available at this venue')
  }

  // A stream's order types: the list sent (else, for a new stream, every
  // active type on with nothing asked) and a default that is one of them.
  async function writeStreamTypes(tx, tenantId, streamId, body, isNew) {
    const types = await tx`SELECT id, is_active FROM order_types WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`
    const known = new Set(types.map(t => t.id))
    let list = body.order_types
    if (!list && isNew) list = types.filter(t => t.is_active).map(t => ({ order_type_id: t.id, enabled: true, ask_name: 'off', ask_tent: 'off' }))
    if (list) {
      if (list.some(x => !known.has(x.order_type_id))) throw httpError(422, 'Order type not found')
      await tx`DELETE FROM pos_stream_order_types WHERE stream_id = ${streamId} AND tenant_id = ${tenantId}`
      for (const x of list) {
        await tx`
          INSERT INTO pos_stream_order_types (stream_id, order_type_id, tenant_id, enabled, ask_name, ask_tent)
          VALUES (${streamId}, ${x.order_type_id}, ${tenantId}, ${x.enabled}, ${x.ask_name}, ${x.ask_tent})
          ON CONFLICT (stream_id, order_type_id) DO UPDATE SET enabled = EXCLUDED.enabled, ask_name = EXCLUDED.ask_name, ask_tent = EXCLUDED.ask_tent`
      }
    }
    const on = (await tx`SELECT order_type_id FROM pos_stream_order_types WHERE stream_id = ${streamId} AND tenant_id = ${tenantId} AND enabled`)
      .map(r => r.order_type_id)
    let def = body.default_order_type_id !== undefined ? body.default_order_type_id
      : (await tx`SELECT default_order_type_id FROM pos_revenue_streams WHERE id = ${streamId} AND tenant_id = ${tenantId}`)[0]?.default_order_type_id
    if (def && !on.includes(def)) {
      if (body.default_order_type_id) throw httpError(422, 'The default order type must be one the stream offers')
      def = null
    }
    if (!def) def = types.find(t => on.includes(t.id))?.id ?? null
    await tx`UPDATE pos_revenue_streams SET default_order_type_id = ${def} WHERE id = ${streamId} AND tenant_id = ${tenantId}`
  }

  async function streamOut(tx, tenantId, venueId, id) {
    return (await loadStreams(tx, tenantId, venueId)).find(x => x.id === id)
  }

  app.post('/venues/:venueId/revenue-streams', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = StreamBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      await ensureTaxDefaults(tx, req.tenantId)
      await checkMenus(tx, req.tenantId, venueId, body.menu_ids)
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM pos_revenue_streams WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const [rs] = await tx`
        INSERT INTO pos_revenue_streams (tenant_id, venue_id, name, menu_ids, colour, sort_order, is_active, covers, courses, seats, receipt_mode, order_prompt)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.menu_ids}, ${body.colour ?? null}, ${n}, ${body.is_active}, ${body.covers}, ${body.courses}, ${body.seats},
                ${body.receipt_mode}, ${body.order_prompt})
        RETURNING id`
      await writeStreamTypes(tx, req.tenantId, rs.id, body, true)
      return streamOut(tx, req.tenantId, venueId, rs.id)
    })
    configChanged(venueId)
    return reply.code(201).send(row)
  })

  app.patch('/revenue-streams/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = StreamBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const rs = await ownRow(tx, 'pos_revenue_streams', req.tenantId, id, 'Revenue stream')
      await checkMenus(tx, req.tenantId, rs.venue_id, body.menu_ids)
      await tx`
        UPDATE pos_revenue_streams
           SET name = ${body.name}, menu_ids = ${body.menu_ids},
               colour = ${body.colour ?? null}, is_active = ${body.is_active},
               covers = ${body.covers}, courses = ${body.courses}, seats = ${body.seats},
               receipt_mode = ${body.receipt_mode}, order_prompt = ${body.order_prompt}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await writeStreamTypes(tx, req.tenantId, id, body, false)
      return { ...(await streamOut(tx, req.tenantId, rs.venue_id, id)), venue_id: rs.venue_id }
    })
    configChanged(row.venue_id)
    return row
  })

  app.delete('/revenue-streams/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const rs = await withTenant(req.tenantId, async tx => {
      const row = await ownRow(tx, 'pos_revenue_streams', req.tenantId, id, 'Revenue stream')
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM pos_check_lines WHERE tenant_id = ${req.tenantId} AND revenue_stream_id = ${id}`
      // Sales already posted to it keep pointing at it: switch it off instead.
      if (n) await tx`UPDATE pos_revenue_streams SET is_active = false WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      else await tx`DELETE FROM pos_revenue_streams WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await dropFlowTarget(tx, req.tenantId, 'revenue_stream', id)
      return { ...row, switched_off: n > 0 }
    })
    configChanged(rs.venue_id)
    return { ok: true, switched_off: rs.switched_off }
  })

  app.put('/venues/:venueId/revenue-streams/order', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE pos_revenue_streams SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      }
    })
    configChanged(venueId)
    return { ok: true }
  })

  // ── Printers and routing ────────────────────────────────────────
  async function checkBackup(tx, tenantId, venueId, backupId, selfId = null) {
    if (!backupId) return null
    if (backupId === selfId) throw httpError(422, 'A printer can\'t be its own backup')
    const [p] = await tx`SELECT id FROM pos_printers WHERE id = ${backupId} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
    if (!p) throw httpError(422, 'Backup printer not found')
    return p.id
  }

  app.post('/venues/:venueId/printers', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = PrinterBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      const backup = await checkBackup(tx, req.tenantId, venueId, body.backup_printer_id)
      const { deviceId, localId } = await checkPrinterDevice(tx, req.tenantId, venueId, body)
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM pos_printers WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const [p] = await tx`
        INSERT INTO pos_printers (tenant_id, venue_id, name, kind, connection, device_id, local_id, host, port, columns, language, impact, backup_printer_id, sort_order, is_active)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.kind}, ${body.connection}, ${deviceId}, ${localId},
                ${body.connection === 'hub' ? body.host || null : null}, ${body.port},
                ${body.columns}, ${body.language}, ${body.impact}, ${backup}, ${n}, ${body.is_active})
        RETURNING *`
      return p
    })
    configChanged(venueId)
    return reply.code(201).send(row)
  })

  app.patch('/printers/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = PrinterBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const p = await ownRow(tx, 'pos_printers', req.tenantId, id, 'Printer')
      const backup = await checkBackup(tx, req.tenantId, p.venue_id, body.backup_printer_id, id)
      const { deviceId, localId } = await checkPrinterDevice(tx, req.tenantId, p.venue_id, body)
      const moved = body.connection !== p.connection || deviceId !== p.device_id || localId !== p.local_id
      const [out] = await tx`
        UPDATE pos_printers
           SET name = ${body.name}, kind = ${body.kind}, connection = ${body.connection}, device_id = ${deviceId}, local_id = ${localId},
               host = ${body.connection === 'hub' ? body.host || null : null}, port = ${body.port},
               columns = ${body.columns}, language = ${body.language}, impact = ${body.impact}, backup_printer_id = ${backup}, is_active = ${body.is_active},
               status = CASE WHEN ${moved} THEN NULL ELSE status END,
               status_at = CASE WHEN ${moved} THEN NULL ELSE status_at END
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING *`
      // Tickets waiting for it go to whoever prints for it now.
      if (moved) {
        await tx`UPDATE pos_print_jobs SET status = 'queued', claimed_by = NULL, claimed_at = NULL
                  WHERE tenant_id = ${req.tenantId} AND printer_id = ${id} AND status = 'printing'`
      }
      return out
    })
    configChanged(row.venue_id)
    return row
  })

  app.delete('/printers/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const p = await withTenant(req.tenantId, async tx => {
      const row = await ownRow(tx, 'pos_printers', req.tenantId, id, 'Printer')
      await tx`DELETE FROM pos_printers WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      // Nothing may keep printing to it: kitchen printer boxes and devices' receipt printer.
      await tx`
        UPDATE kds_stations SET settings = settings - 'printer_id'
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${row.venue_id} AND settings->>'printer_id' = ${id}`
      await tx`
        UPDATE pos_devices SET settings = settings - 'receipt_printer_id'
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${row.venue_id} AND settings->>'receipt_printer_id' = ${id}`
      return row
    })
    configChanged(p.venue_id)
    return { ok: true }
  })

  // ── Devices ─────────────────────────────────────────────────────
  async function checkDeviceSettings(tx, tenantId, venueId, s, { deviceId = null } = {}) {
    if (s.order_numbers) {
      const clash = (await otherRanges(tx, tenantId, venueId, deviceId)).find(o => rangesOverlap(o.range, s.order_numbers))
      if (clash) {
        throw httpError(422, `${clash.name} uses order numbers ${clash.range.from}-${clash.range.to}: pick numbers no other till or kiosk here uses`, { code: 'order_numbers' })
      }
    }
    if (s.revenue_stream_id) {
      const [r] = await tx`SELECT id FROM pos_revenue_streams WHERE id = ${s.revenue_stream_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
      if (!r) throw httpError(422, 'Revenue stream not found')
    }
    if (s.receipt_printer_id) {
      const [p] = await tx`SELECT id FROM pos_printers WHERE id = ${s.receipt_printer_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
      if (!p) throw httpError(422, 'Printer not found')
    }
    if (s.floor_area_id) {
      const [a] = await tx`SELECT id FROM floor_areas WHERE id = ${s.floor_area_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
      if (!a) throw httpError(422, 'Floor area not found')
    }
    if (s.station_ids?.length) {
      const ids = [...new Set(s.station_ids)]
      const found = await tx`SELECT id FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = ANY(${BUMP_KINDS}) AND id = ANY(${ids}::uuid[])`
      if (found.length !== ids.length) throw httpError(422, 'Kitchen station not found (order ready boards, Splitters and Sleepers aren\'t shown on a kitchen screen)')
    }
    if (s.design_id) await checkDesign(tx, tenantId, s.design_id)
    if (s.kds_design_id) await checkKdsDesign(tx, tenantId, s.kds_design_id)
    if (s.display_design_id) {
      const [d] = await tx`SELECT id FROM display_designs WHERE id = ${s.display_design_id} AND tenant_id = ${tenantId}`
      if (!d) throw httpError(422, 'Customer display design not found')
    }
    if (s.source_id) {
      const [d] = await tx`
        SELECT id FROM pos_devices WHERE id = ${s.source_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL`
      if (!d) throw httpError(422, 'A customer display follows a till or a kiosk of its own venue: pick another')
    }
    if (s.till_layout && !['venue', 'standard'].includes(s.till_layout)) {
      const [l] = await tx`SELECT id FROM pos_till_layouts WHERE id = ${s.till_layout} AND tenant_id = ${tenantId}`
      if (!l) throw httpError(422, 'Till layout not found')
    }
    if (s.card_reader && s.card_reader !== 'none') {
      const [r] = await tx`SELECT id FROM pos_card_readers WHERE id = ${s.card_reader} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND removed_at IS NULL`
      if (!r) throw httpError(422, 'Card machine not found at this venue')
    }
  }

  /** The order number ranges of the venue's other tills and kiosks (in use, not removed). */
  async function otherRanges(tx, tenantId, venueId, deviceId) {
    const rows = await tx`
      SELECT id, name, settings FROM pos_devices
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = ANY(${NUMBERED_KINDS})
         AND revoked_at IS NULL AND id <> ${deviceId || '00000000-0000-0000-0000-000000000000'}`
    return rows.map(r => ({ name: r.name, range: cleanOrderRange(r.settings?.order_numbers) })).filter(r => r.range)
  }

  /** A new (or brought back) till's or kiosk's order numbers: its own if free, else the next free block. */
  async function orderRangeFor(tx, tenantId, venueId, deviceId, wanted) {
    const taken = (await otherRanges(tx, tenantId, venueId, deviceId)).map(o => o.range)
    const own = cleanOrderRange(wanted)
    return own && !taken.some(t => rangesOverlap(t, own)) ? own : freeOrderRange(taken)
  }

  // A removed device's settings, brought back: anything they point at that
  // has gone since (a printer, a card machine, a station, a design) is left
  // out instead of refusing, since nobody could edit a removed device first.
  async function cleanDeviceSettings(tx, tenantId, venueId, raw) {
    const s = DeviceSettings.parse(raw || {})
    const has = async (rows) => (await rows).length > 0
    if (s.revenue_stream_id && !await has(tx`SELECT 1 FROM pos_revenue_streams WHERE id = ${s.revenue_stream_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`)) s.revenue_stream_id = null
    if (s.receipt_printer_id && !await has(tx`SELECT 1 FROM pos_printers WHERE id = ${s.receipt_printer_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`)) s.receipt_printer_id = null
    if (s.floor_area_id && !await has(tx`SELECT 1 FROM floor_areas WHERE id = ${s.floor_area_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`)) s.floor_area_id = null
    if (s.station_ids?.length) {
      const found = await tx`SELECT id FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = ANY(${BUMP_KINDS}) AND id = ANY(${[...new Set(s.station_ids)]}::uuid[])`
      const ok = new Set(found.map(r => r.id))
      s.station_ids = s.station_ids.filter(id => ok.has(id))
    }
    if (s.design_id && !await has(tx`SELECT 1 FROM kiosk_designs WHERE id = ${s.design_id} AND tenant_id = ${tenantId}`)) s.design_id = null
    if (s.kds_design_id && !await has(tx`SELECT 1 FROM kds_designs WHERE id = ${s.kds_design_id} AND tenant_id = ${tenantId}`)) s.kds_design_id = null
    if (s.display_design_id && !await has(tx`SELECT 1 FROM display_designs WHERE id = ${s.display_design_id} AND tenant_id = ${tenantId}`)) s.display_design_id = null
    if (s.source_id && !await has(tx`SELECT 1 FROM pos_devices WHERE id = ${s.source_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL`)) s.source_id = null
    if (s.till_layout && !['venue', 'standard'].includes(s.till_layout) && !await has(tx`SELECT 1 FROM pos_till_layouts WHERE id = ${s.till_layout} AND tenant_id = ${tenantId}`)) s.till_layout = 'venue'
    if (s.card_reader && s.card_reader !== 'none' && !await has(tx`SELECT 1 FROM pos_card_readers WHERE id = ${s.card_reader} AND tenant_id = ${tenantId} AND venue_id = ${venueId} AND removed_at IS NULL`)) s.card_reader = 'none'
    return s
  }

  /**
   * A new till, kitchen screen, kiosk or hub at a venue, with the next short code and, for a till or
   * kiosk, order numbers of its own. key: the device that showed a code ({ secret, info }), or none
   * while it waits to be linked. place: its place in the live restaurant's picture.
   */
  async function addDevice(tx, req, { venueId, kind, name, settings: wanted, place = null, key = null }) {
    const settings = wanted || DeviceSettings.parse(undefined)
    await checkDeviceSettings(tx, req.tenantId, venueId, settings)
    if (NUMBERED_KINDS.includes(kind) && !settings.order_numbers) settings.order_numbers = await orderRangeFor(tx, req.tenantId, venueId, null, null)
    // Nobody stands at a card machine or a printer for one in the picture: none until they are picked in Store tech.
    if (place) Object.assign(settings, { card_reader: 'none', receipt_printer_id: null })
    const short = await nextShortCode(tx, req.tenantId, venueId, kind)
    const [d] = await tx`
      INSERT INTO pos_devices (tenant_id, venue_id, kind, name, short_code, settings, created_by,
                               secret_hash, paired_at, app_version, user_agent, scene_place)
      VALUES (${req.tenantId}, ${venueId}, ${kind}, ${name}, ${short}, ${tx.json(settings)}, ${by(req)},
              ${key?.secret ?? null}, ${key ? tx`now()` : null}, ${key?.info.app_version || null}, ${key?.info.ua || null}, ${place})
      RETURNING *`
    return d
  }

  // A till, kitchen screen or kiosk added before there is one to link: it
  // waits with its name and settings, and has no code of its own. The code a
  // real one shows links it later (.../link with its device_id).
  app.post('/venues/:venueId/devices', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = z.object({
      kind:     z.enum(WAITING_KINDS),
      name:     z.string().trim().min(1).max(60),
      settings: DeviceSettings.optional(),
    }).parse(req.body)
    const device = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return deviceView(await addDevice(tx, req, { venueId, ...body }))
    })
    configChanged(venueId)
    return reply.code(201).send({ device })
  })

  // The one way a device goes on a till, kitchen screen or kiosk: it shows a
  // code of its own (POST /pos-api/pairings, migration 184) and someone signed
  // in types it here, from Store tech or the installer app. A new device at
  // this venue, or a new device for one already here (the old device stops
  // working), or one removed earlier, brought back with its name and
  // settings. The address the code was shown on decides the kind.
  app.post('/venues/:venueId/link', { preHandler: canLink, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = z.object({
      code:      z.string().min(4).max(20),
      device_id: UUID.nullable().optional(),
      kind:      z.enum(LINK_KINDS).optional(),
      name:      z.string().trim().min(1).max(60).optional(),
      settings:  DeviceSettings.optional(),
    }).parse(req.body)
    const out = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      // Codes have no tenant until linked; lock this one.
      const [p] = await tx`
        SELECT id, app, secret_hash, device_info, expires_at, device_id, seat_venue_id, seat_place FROM pos_pairings
         WHERE code_hash = ${linkCodeHash(body.code)} FOR UPDATE`
      if (!p || p.device_id || new Date(p.expires_at) <= new Date()) {
        throw httpError(422, 'That code isn\'t right or has run out: check the device shows the same code')
      }
      if (!p.seat_venue_id && !permissionAtLeast(await permissionLevel(req, 'pos_setup'), 'manage')) throw httpError(403, 'You need Manage on Store tech to link this device')
      if (p.seat_venue_id && p.seat_venue_id !== venueId) {
        throw httpError(422, 'That code is on a device in the live restaurant of another venue: link it at that venue')
      }
      const kind = p.app || body.kind || 'terminal'
      if (p.app && body.kind && body.kind !== p.app) {
        throw httpError(422, `That code is on ${LINK_KIND_NAME[p.app]}: link it as one`)
      }
      if (kind === 'hub' && await atPracticeLocation(req.tenantId)) throw httpError(422, 'A venue hub prints on real printers, so the practice location has none', { code: 'practice' })
      const info = p.device_info || {}
      // Opened in the picture of a live venue: a device of its own there (migration 429), never one of the restaurant's.
      const inPicture = p.seat_place && !await isPractice(req.tenantId) ? p.seat_place : null
      if (inPicture) {
        const [own] = await tx`
          SELECT id FROM pos_devices WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND scene_place = ${inPicture} AND kind = ${kind} AND revoked_at IS NULL`
        if (body.device_id && body.device_id !== own?.id) {
          const [d] = await tx`SELECT name FROM pos_devices WHERE id = ${body.device_id} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
          if (d) throw httpError(422, `That would stop ${d.name} in the restaurant: the code is on a device open in the live restaurant, so link it as a new one`)
        }
        body.device_id = own?.id ?? body.device_id
      }
      let id
      if (body.device_id) {
        const [d] = await tx`SELECT id, kind, venue_id, revoked_at, settings FROM pos_devices WHERE id = ${body.device_id} AND tenant_id = ${req.tenantId}`
        if (!d || d.venue_id !== venueId) throw httpError(404, 'Device not found')
        if (d.kind !== kind) throw httpError(422, `That code is on ${LINK_KIND_NAME[kind]}, not ${LINK_KIND_NAME[d.kind] || 'that device'}`)
        const settings = d.revoked_at ? await cleanDeviceSettings(tx, req.tenantId, venueId, d.settings) : d.settings
        if (d.revoked_at && NUMBERED_KINDS.includes(kind)) settings.order_numbers = await orderRangeFor(tx, req.tenantId, venueId, d.id, settings.order_numbers)
        await giveKey(tx, { tenantId: req.tenantId, deviceId: d.id, secretHash: p.secret_hash, info, settings })
        // Linked by a tablet's own code, one that was used from the picture stands in the restaurant from now on.
        await tx`UPDATE pos_devices SET scene_place = ${inPicture} WHERE id = ${d.id} AND tenant_id = ${req.tenantId} AND scene_place IS DISTINCT FROM ${inPicture}`
        id = d.id
      } else {
        if (!body.name) throw httpError(422, 'Give the device a name')
        id = (await addDevice(tx, req, { venueId, kind, name: body.name, settings: body.settings, place: inPicture, key: { secret: p.secret_hash, info } })).id
      }
      await tx`UPDATE pos_pairings SET claimed_at = now(), device_id = ${id}, tenant_id = ${req.tenantId} WHERE id = ${p.id}`
      if (p.seat_place && !inPicture) await standAt(tx, { tenantId: req.tenantId, venueId, place: p.seat_place, deviceId: id, kind, by: whoPlays(req) })
      const [fresh] = await tx`SELECT * FROM pos_devices WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return { device: deviceView(fresh), replaced: !!body.device_id }
    })
    // A replaced device's old secret stops working (here at once, elsewhere within the device cache's 30 s).
    forgetDevice(out.device.id)
    configChanged(venueId)
    return reply.code(out.replaced ? 200 : 201).send({ device: out.device })
  })

  app.patch('/devices/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = z.object({ name: z.string().trim().min(1).max(60).optional(), settings: DeviceSettings.optional() }).parse(req.body)
    const out = await withTenant(req.tenantId, async tx => {
      const d = await ownRow(tx, 'pos_devices', req.tenantId, id, 'Till')
      // Settings sent without order numbers keep the device's own.
      if (body.settings && body.settings.order_numbers === undefined && d.settings?.order_numbers) body.settings.order_numbers = d.settings.order_numbers
      if (body.settings) await checkDeviceSettings(tx, req.tenantId, d.venue_id, body.settings, { deviceId: d.id })
      const [row] = await tx`
        UPDATE pos_devices
           SET name = ${body.name ?? d.name}, settings = ${tx.json(body.settings ?? d.settings ?? {})}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING *`
      return row
    })
    configChanged(out.venue_id)
    return deviceView(out)
  })

  // Update now (migration 195): the hub installs its latest version at its
  // next quiet moment, even with automatic updates off.
  app.post('/devices/:id/update', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const d = await withTenant(req.tenantId, async tx => {
      const row = await ownRow(tx, 'pos_devices', req.tenantId, id, 'Hub')
      if (row.kind !== 'hub' || row.revoked_at) throw httpError(422, 'Only a venue hub updates this way')
      const [out] = await tx`UPDATE pos_devices SET update_requested_at = now() WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      return out
    })
    configChanged(d.venue_id)
    return deviceView(d)
  })

  app.delete('/devices/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const d = await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_devices', req.tenantId, id, 'Till')
      const [row] = await tx`
        UPDATE pos_devices SET revoked_at = now(), secret_hash = NULL, pairing_code_hash = NULL
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      return row
    })
    broadcast('pos:' + d.venue_id, { type: 'pos.revoked', device_id: id })
    return { ok: true }
  })

  // ── Self-order kiosk designs (tenant-wide; shared/kiosk.js) ─────
  // A design is how kiosks look and behave; each kiosk picks one in its
  // settings (design_id; none = the tenant's first). Saved settings are
  // always normalised, so kiosks never get a value they don't know. A new
  // one starts from the group's brand (brandedDesign()).
  app.get('/kiosk-designs', { preHandler: canSetupView }, async req => {
    const rows = await withTenant(req.tenantId, tx => tx`
      SELECT id, name, settings, created_at, updated_at, ${tx(SHARE_COLS)} FROM kiosk_designs WHERE tenant_id = ${req.tenantId} ORDER BY created_at`)
    return rows.map(d => ({ id: d.id, name: d.name, settings: normaliseDesign(d.settings), created_at: d.created_at, updated_at: d.updated_at, share: shareView(d) }))
  })

  app.post('/kiosk-designs', { preHandler: canSetup }, async (req, reply) => {
    const body = KioskDesignBody.extend({ copy_from: UUID.nullable().optional() }).parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const from = body.copy_from ? await checkDesign(tx, req.tenantId, body.copy_from) : null
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM kiosk_designs WHERE tenant_id = ${req.tenantId}`
      if (n >= 50) throw httpError(422, 'A restaurant can have up to 50 kiosk designs')
      const [d] = await tx`
        INSERT INTO kiosk_designs (tenant_id, name, settings, created_by)
        VALUES (${req.tenantId}, ${body.name}, ${tx.json(await ownDesign(tx, req.tenantId, from ? from.settings : await brandedDesign(tx, req.tenantId, body.settings)))}, ${by(req)})
        RETURNING id, name, settings, created_at, updated_at`
      return d
    })
    return reply.code(201).send(row)
  })

  app.put('/kiosk-designs/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = KioskDesignBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await checkDesign(tx, req.tenantId, id)
      const [d] = await tx`
        UPDATE kiosk_designs SET name = ${body.name}, settings = ${tx.json(await ownDesign(tx, req.tenantId, body.settings))}, updated_at = now(), updated_by = ${by(req)}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING id, name, settings, created_at, updated_at`
      await kiosksChanged(tx, req.tenantId)
      return d
    })
  })

  app.delete('/kiosk-designs/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => {
      await checkDesign(tx, req.tenantId, id)
      const using = await tx`
        SELECT name FROM pos_devices
         WHERE tenant_id = ${req.tenantId} AND kind = 'kiosk' AND revoked_at IS NULL AND settings->>'design_id' = ${id}`
      if (using.length) {
        throw httpError(422, (using.length === 1 ? using[0].name + ' uses' : using.map(u => u.name).join(', ') + ' use')
          + ' this design: pick another design for ' + (using.length === 1 ? 'it' : 'them') + ' first')
      }
      await tx`DELETE FROM kiosk_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await kiosksChanged(tx, req.tenantId)
      return { ok: true }
    })
  })

  // A link to the kiosk app showing this design at a venue, for the
  // editor's live preview (the app takes unsaved changes by postMessage).
  // menu 'draft' shows the menus with changes saved and not published yet;
  // menus_changed lists the menus the preview shows that have such changes;
  // unpriced the dishes it leaves off because they have no price.
  app.post('/kiosk-designs/:id/preview', { preHandler: canSetupView }, async req => {
    const id = UUID.parse(req.params.id)
    const body = z.object({
      venue_id: UUID,
      revenue_stream_id: UUID.nullable().optional(),
      menu: z.enum(['live', 'draft']).optional(),
    }).parse(req.body || {})
    const menu = body.menu || 'live'
    const { menusChanged, unpriced } = await withTenant(req.tenantId, async tx => {
      await checkDesign(tx, req.tenantId, id)
      await ownVenue(tx, req.tenantId, body.venue_id)
      if (body.revenue_stream_id) {
        const [r] = await tx`SELECT id FROM pos_revenue_streams WHERE id = ${body.revenue_stream_id} AND tenant_id = ${req.tenantId} AND venue_id = ${body.venue_id}`
        if (!r) throw httpError(422, 'Revenue stream not found')
      }
      return {
        menusChanged: await menuChanges(tx, req.tenantId, body.venue_id, body.revenue_stream_id || null),
        unpriced: await unpricedDishes(tx, req.tenantId, body.venue_id, body.revenue_stream_id || null, menu),
      }
    })
    const token = await previewToken({ tenantId: req.tenantId, venueId: body.venue_id, designId: id, streamId: body.revenue_stream_id || null, menu })
    return { token, url: deviceOrigin('kiosk') + '/?kiosk_preview=' + encodeURIComponent(token), menu, menus_changed: menusChanged, unpriced }
  })

  // A lasting preview link for people outside the group (migration 187):
  // the design as saved, with this venue's menu (as published, or with its
  // changes not published yet: menu 'draft', migration 188), opened at
  // kiosk.<domain>/?kiosk_share=<token> (GET /pos-api/kiosk-share). It never
  // orders anything. Making it, moving it and stopping it need Manage.
  app.put('/kiosk-designs/:id/share', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = z.object({
      venue_id: UUID,
      revenue_stream_id: UUID.nullable().optional(),
      menu: z.enum(['live', 'draft']).optional(),
      expires_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const d = await checkDesign(tx, req.tenantId, id)
      await ownVenue(tx, req.tenantId, body.venue_id)
      if (body.revenue_stream_id) {
        const [r] = await tx`SELECT id FROM pos_revenue_streams WHERE id = ${body.revenue_stream_id} AND tenant_id = ${req.tenantId} AND venue_id = ${body.venue_id}`
        if (!r) throw httpError(422, 'Revenue stream not found')
      }
      // The link ends at the end of the day it is set to (UTC, a day's grace).
      const expires = body.expires_on ? new Date(body.expires_on + 'T23:59:59Z') : null
      if (expires && expires <= new Date()) throw httpError(422, 'Pick an end date after today')
      const [row] = await tx`
        UPDATE kiosk_designs
           SET share_token = COALESCE(share_token, ${newShareToken()}),
               share_created_at = COALESCE(share_created_at, now()),
               share_created_by = COALESCE(share_created_by, ${by(req)}),
               share_venue_id = ${body.venue_id}, share_stream_id = ${body.revenue_stream_id || null},
               share_menu = ${body.menu || 'live'},
               share_expires_at = ${expires}
         WHERE id = ${d.id} AND tenant_id = ${req.tenantId}
         RETURNING ${tx(SHARE_COLS)}`
      return shareView(row)
    })
  })

  app.post('/kiosk-designs/:id/share/new-link', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => {
      await checkDesign(tx, req.tenantId, id)
      const [row] = await tx`
        UPDATE kiosk_designs
           SET share_token = ${newShareToken()}, share_created_at = now(), share_created_by = ${by(req)},
               share_views = 0, share_last_viewed_at = NULL
         WHERE id = ${id} AND tenant_id = ${req.tenantId} AND share_token IS NOT NULL
         RETURNING ${tx(SHARE_COLS)}`
      if (!row) throw httpError(422, 'This design isn\'t shared yet')
      return shareView(row)
    })
  })

  app.delete('/kiosk-designs/:id/share', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => {
      await checkDesign(tx, req.tenantId, id)
      await tx`
        UPDATE kiosk_designs
           SET share_token = NULL, share_venue_id = NULL, share_stream_id = NULL, share_menu = 'live', share_expires_at = NULL,
               share_created_at = NULL, share_created_by = NULL, share_views = 0, share_last_viewed_at = NULL
         WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return { ok: true }
    })
  })

  // A link to the kitchen test bench: every kitchen screen of the venue on
  // one page, with a pretend kitchen the test orders go through (nothing
  // reaches the real screens). View is enough: the bench changes nothing.
  app.post('/venues/:venueId/kitchen-test', { preHandler: canSetupView }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    await withTenant(req.tenantId, tx => ownVenue(tx, req.tenantId, venueId))
    const token = await kitchenTestToken({ tenantId: req.tenantId, venueId })
    return { token, url: deviceOrigin('kds') + '/?kitchen_test=' + encodeURIComponent(token) }
  })

  // A link to the live kitchen view: every kitchen screen of the venue on one
  // page with the real orders as they are now, any one full screen. View is
  // enough to watch (pos/src/kitchen/Live.jsx). A link made by someone with
  // Store tech manage can also bump from the page, once its Allow bumping
  // switch is on (asked first, off at every visit); their email goes with it.
  app.post('/venues/:venueId/kitchen-live', { preHandler: canSetupView }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    await withTenant(req.tenantId, tx => ownVenue(tx, req.tenantId, venueId))
    const canBump = (await permissionLevel(req, 'pos_setup')) === 'manage'
    const token = await kitchenLiveToken({ tenantId: req.tenantId, venueId, canBump, by: by(req) })
    const { expiresAt } = await readKitchenLiveToken(token)
    return { token, url: deviceOrigin('kds') + '/?kitchen_live=' + encodeURIComponent(token), expires_at: expiresAt, can_bump: canBump }
  })

  // ── Kitchen screens: stations and routing ───────────────────────
  // A change reaches the sequencer straight away (it reads the stations per
  // event) and the kitchen screens through pos.config.
  // A Setter's name is the status it sets: one Setter per name at a venue.
  async function checkSetterName(tx, tenantId, venueId, body, id = null) {
    if (body.kind !== 'setter') return
    const [clash] = await tx`
      SELECT 1 FROM kds_stations
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'setter'
         AND lower(trim(name)) = lower(trim(${body.name})) AND id IS DISTINCT FROM ${id}`
    if (clash) throw httpError(409, 'Another Setter is already called ' + body.name.trim() + ': each status needs its own name')
  }

  app.post('/venues/:venueId/kds-stations', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = StationBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      await checkPieces(tx, req.tenantId, body.settings)
      await checkSplitterRule(tx, req.tenantId, venueId, body)
      await checkStationPrinter(tx, req.tenantId, venueId, body.settings)
      await checkStationDesign(tx, req.tenantId, body.settings)
      await checkSetterName(tx, req.tenantId, venueId, body)
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM kds_stations WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const [s] = await tx`
        INSERT INTO kds_stations (tenant_id, venue_id, name, kind, colour, settings, sort_order, is_active)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.kind}, ${body.colour || null}, ${tx.json(body.settings)}, ${n}, ${body.is_active})
        RETURNING *`
      return s
    })
    configChanged(venueId)
    return reply.code(201).send({ ...row, settings: stationSettings(row) })
  })

  app.patch('/kds-stations/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = StationBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const was = await ownRow(tx, 'kds_stations', req.tenantId, id, 'Kitchen station')
      await checkPieces(tx, req.tenantId, body.settings)
      await checkSplitterRule(tx, req.tenantId, was.venue_id, body, id)
      await checkStationPrinter(tx, req.tenantId, was.venue_id, body.settings)
      await checkStationDesign(tx, req.tenantId, body.settings)
      await checkSetterName(tx, req.tenantId, was.venue_id, body, id)
      const [s] = await tx`
        UPDATE kds_stations
           SET name = ${body.name}, kind = ${body.kind}, colour = ${body.colour || null},
               settings = ${tx.json(body.settings)}, is_active = ${body.is_active}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING *`
      // An order ready board passes nothing on and isn't on any kitchen screen.
      if (body.kind === 'board') {
        await tx`DELETE FROM kds_flow_edges WHERE tenant_id = ${req.tenantId} AND from_station_id = ${id}`
        await dropDeviceStation(tx, req.tenantId, s.venue_id, id)
      }
      if (body.kind === 'balance') await tidyBalanceBox(tx, req.tenantId, s.venue_id, id)
      // A kitchen printer, a Sleeper and a Setter aren't on any kitchen screen.
      if (body.kind === 'printer' || body.kind === 'sleeper' || body.kind === 'setter') await dropDeviceStation(tx, req.tenantId, s.venue_id, id)
      // Stations that stop bumping can't take a Splitter's dishes.
      if (!BUMP_KINDS.includes(body.kind)) {
        await tx`
          DELETE FROM kds_flow_edges e USING kds_stations b
           WHERE e.tenant_id = ${req.tenantId} AND e.to_station_id = ${id} AND b.id = e.from_station_id AND b.kind = 'balance'`
        await dropBusyStation(tx, req.tenantId, s.venue_id, id)
      }
      return s
    })
    configChanged(row.venue_id)
    return { ...row, settings: stationSettings(row) }
  })

  app.delete('/kds-stations/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const s = await withTenant(req.tenantId, async tx => {
      const row = await ownRow(tx, 'kds_stations', req.tenantId, id, 'Kitchen station')
      // Its links go with it (ON DELETE CASCADE).
      await tx`DELETE FROM kds_stations WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await dropDeviceStation(tx, req.tenantId, row.venue_id, id)
      await dropBusyStation(tx, req.tenantId, row.venue_id, id)
      return row
    })
    configChanged(s.venue_id)
    return { ok: true }
  })

  app.put('/venues/:venueId/kds-stations/order', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE kds_stations SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      }
    })
    configChanged(venueId)
    return { ok: true }
  })

  // ── Kitchen flows (migrations 177, 192) ──────────────────────────
  // A venue has one or more named flows of its own, and every venue lists
  // the shared flows (venue_id NULL) too; one is in use per venue. Dishes
  // follow the flow in use when they are sent and keep that way (item.route),
  // so a switch or a saved change counts for dishes sent after it.

  /** What a venue's stations, streams and tills are called, by id. */
  async function venueNames(tx, tenantId, venueId) {
    const [streams, devices] = await Promise.all([
      tx`SELECT id, name FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`,
      tx`SELECT id, name FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL`,
    ])
    const byId = rows => Object.fromEntries(rows.map(r => [r.id, r.name]))
    return { revenue_stream: byId(streams), device: byId(devices) }
  }

  app.post('/venues/:venueId/kds-flows', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = NewFlowBody.parse(req.body)
    const tenantId = req.tenantId
    let after = () => configChanged(venueId)
    const flow = await withTenant(tenantId, async tx => {
      await ownVenue(tx, tenantId, venueId)
      const had = await ensureFlows(tx, tenantId, venueId)
      if (!body.shared) {
        // The venue's own flows come before the shared ones: a venue using
        // "the first" (a shared one) gets it written down first, under the
        // sequencer's lock, so its new flow doesn't take over the kitchen.
        await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + venueId}))`
        const [s] = await tx`SELECT kds_active_flow_id FROM pos_settings WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
        const active = activeFlowOf(had, s?.kds_active_flow_id)
        if (s && active && s.kds_active_flow_id !== active.id) {
          await tx`UPDATE pos_settings SET kds_active_flow_id = ${active.id} WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
        }
      }
      if (await flowNameTaken(tx, tenantId, body.shared ? null : venueId, body.name)) throw httpError(422, 'There is already a flow called ' + body.name)
      // A copy is of one of this venue's own flows or a shared one.
      const from = body.copy_from ? await ownFlow(tx, tenantId, body.copy_from) : null
      if (from && !from.shared && from.venue_id !== venueId) throw httpError(404, 'Kitchen flow not found')
      let layout = from?.layout || {}
      let off = []
      let boxes = []
      let boxLinks = []
      let edges = []
      // Timers name boxes or stations as links do, so they follow the same way.
      let timers = from?.timers || []
      const stations = await tx`SELECT id, name, kind, is_active FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, name`
      if (from && body.shared && from.shared) {
        boxes = from.boxes
        boxLinks = from.box_links
      } else if (from && body.shared) {
        // This venue's flow for every location: its stations become boxes
        // (box id = station id, so the layout carries over), its stream and
        // till filters names.
        const inFlow = stations.filter(st => !(from.off_station_ids || []).includes(st.id))
        const shared = shareFlow(await loadFlowLinks(tx, tenantId, from.id), inFlow, await venueNames(tx, tenantId, venueId))
        boxes = shared.boxes
        boxLinks = shared.links
        const kept = new Set(boxes.map(b => b.id))
        timers = timers.filter(t => (t.from === 'start' || kept.has(t.from)) && kept.has(t.to))
      } else if (from && from.shared) {
        // A shared flow as this venue's own: its boxes become the venue's
        // stations of those names; stations it has no box for are left out.
        const r = resolveSharedFlow({ boxes: from.boxes, links: from.box_links }, await flowPlace(tx, tenantId, venueId, stations))
        // Filters naming a stream or till this venue lacks go; a link left
        // with none goes too, unless it was set to Except (it now takes every dish).
        edges = r.links.flatMap(l => {
          const targets = l.targets.filter(t => !NAMED_TARGET_KINDS.includes(t.kind) || t.id)
          if (l.targets.length && !targets.length && !l.exclude) return []
          return [{ ...l, targets, exclude: l.exclude && targets.length > 0 }]
        })
        const matched = new Set(Object.values(r.matches))
        off = stations.filter(st => !matched.has(st.id)).map(st => st.id)
        layout = Object.fromEntries(Object.entries(from.layout || {}).flatMap(([k, p]) => (k === 'start' ? [[k, p]] : r.matches[k] ? [[r.matches[k], p]] : [])))
        timers = resolveTimers(timers, r.matches).timers
      } else if (from) {
        edges = await loadFlowLinks(tx, tenantId, from.id)
        off = from.off_station_ids || []
      }
      if (body.shared) {
        await pinActiveFlows(tx, tenantId)
        after = await everyVenueChanged(tx, tenantId)
      }
      const [{ n }] = body.shared
        ? await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM kds_flows WHERE tenant_id = ${tenantId} AND venue_id IS NULL`
        : await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM kds_flows WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
      const [f] = await tx`
        INSERT INTO kds_flows (tenant_id, venue_id, name, layout, sort_order, off_station_ids, boxes, box_links, timers)
        VALUES (${tenantId}, ${body.shared ? null : venueId}, ${body.name}, ${tx.json(layout)}, ${n}, ${off},
                ${tx.json(boxes)}, ${tx.json(boxLinks)}, ${tx.json(timers)})
        RETURNING id, venue_id, name, layout, sort_order, off_station_ids, boxes, box_links, timers, venue_id IS NULL AS shared`
      for (const [i, l] of edges.entries()) {
        await tx`
          INSERT INTO kds_flow_edges (tenant_id, venue_id, flow_id, from_station_id, to_station_id, targets, exclude, always, sort_order)
          VALUES (${tenantId}, ${venueId}, ${f.id}, ${l.from || null}, ${l.to}, ${tx.json(l.targets || [])}, ${isExcept(l)}, ${!!l.always}, ${i})`
      }
      return flowView(f, f.shared ? [] : await loadFlowLinks(tx, tenantId, f.id))
    })
    after()
    return reply.code(201).send(flow)
  })

  app.patch('/kds-flows/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const { name } = z.object({ name: FlowName }).parse(req.body)
    let after = () => {}
    const row = await withTenant(req.tenantId, async tx => {
      const f = await ownFlow(tx, req.tenantId, id)
      if (await flowNameTaken(tx, req.tenantId, f.venue_id, name, id)) throw httpError(422, 'There is already a flow called ' + name)
      const [out] = await tx`
        UPDATE kds_flows SET name = ${name}, updated_at = now()
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING id, venue_id, name, sort_order, venue_id IS NULL AS shared`
      after = out.shared ? await everyVenueChanged(tx, req.tenantId) : () => configChanged(out.venue_id)
      return out
    })
    after()
    return row
  })

  app.delete('/kds-flows/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    let after = () => {}
    await withTenant(req.tenantId, async tx => {
      const f = await ownFlow(tx, req.tenantId, id)
      if (f.shared) {
        // In use at any location: no. Every location's sequencer lock first
        // (in one order), so a switch to it can't land while it goes; venues
        // using "the first flow" are written down.
        const venues = await tx`SELECT id FROM venues WHERE tenant_id = ${req.tenantId} ORDER BY id`
        for (const v of venues) await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + v.id}))`
        await pinActiveFlows(tx, req.tenantId)
        const using = await tx`
          SELECT v.name FROM pos_settings ps JOIN venues v ON v.id = ps.venue_id AND v.tenant_id = ps.tenant_id
           WHERE ps.tenant_id = ${req.tenantId} AND ps.kds_active_flow_id = ${id} ORDER BY v.name`
        if (using.length) throw httpError(422, 'This flow is in use at ' + using.map(u => u.name).join(', ') + ': put another flow in use there first')
        after = await everyVenueChanged(tx, req.tenantId)
      } else {
        // The flow in use can't go: dishes would quietly start following another.
        await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + f.venue_id}))`
        const flows = await loadFlows(tx, req.tenantId, f.venue_id)
        const [s] = await tx`SELECT kds_active_flow_id FROM pos_settings WHERE venue_id = ${f.venue_id} AND tenant_id = ${req.tenantId}`
        if (activeFlowOf(flows, s?.kds_active_flow_id)?.id === id) throw httpError(422, 'This flow is in use: put another flow in use first')
        after = () => configChanged(f.venue_id)
      }
      await tx`DELETE FROM kds_flows WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    after()
    return { ok: true }
  })

  app.put('/venues/:venueId/kds-flows/order', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      // The flow in use may be "the first": keep it in use whatever the order,
      // read under the sequencer's lock so a switch landing now isn't undone.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + venueId}))`
      const flows = await loadFlows(tx, req.tenantId, venueId)
      const [s] = await tx`SELECT kds_active_flow_id FROM pos_settings WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      const active = activeFlowOf(flows, s?.kds_active_flow_id)
      if (s && active && s.kds_active_flow_id !== active.id) {
        await tx`UPDATE pos_settings SET kds_active_flow_id = ${active.id} WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      }
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE kds_flows SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      }
    })
    configChanged(venueId)
    return { ok: true }
  })

  // The shared flows' order (every location lists them after its own).
  app.put('/kds-flows/shared/order', { preHandler: canSetup }, async req => {
    const { ids } = OrderBody.parse(req.body)
    const after = await withTenant(req.tenantId, async tx => {
      await pinActiveFlows(tx, req.tenantId)
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE kds_flows SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId} AND venue_id IS NULL`
      }
      return everyVenueChanged(tx, req.tenantId)
    })
    after()
    return { ok: true }
  })

  // Use this flow now: the same event as a kitchen screen's switch
  // (kitchen.flow_switched), decided in order with the venue's other events,
  // at the venue hub too once it follows. switchFlow() tells the screens.
  app.put('/venues/:venueId/kds-flows/active', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { flow_id } = z.object({ flow_id: UUID }).parse(req.body)
    await withTenant(req.tenantId, tx => ownVenue(tx, req.tenantId, venueId))
    return switchFlow(req.tenantId, venueId, flow_id, { by: by(req) || 'Store tech' })
  })

  app.put('/kds-flows/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const tenantId = req.tenantId
    let after = () => {}
    const out = await withTenant(tenantId, async tx => {
      const flow = await ownFlow(tx, tenantId, id)
      const orderTypes = new Set((await tx`SELECT id FROM order_types WHERE tenant_id = ${tenantId}`).map(r => r.id))
      const menuIds = new Set()
      const layoutOf = (raw, known) => Object.fromEntries(Object.entries(raw).filter(([k]) => known.has(k))
        .map(([k, p]) => [k, { x: Math.round(p.x), y: Math.round(p.y) }]))

      if (flow.shared) {
        // A shared flow: boxes by name, each location's station of that name.
        const body = SharedFlowBody.parse(req.body)
        const boxes = body.boxes.map(b => ({ id: b.id, name: b.name.replace(/\s+/g, ' '), kind: b.kind }))
        const ids = new Set(boxes.map(b => b.id))
        if (ids.size !== boxes.length) throw httpError(422, 'Two boxes have the same id')
        const bp = boxProblems(boxes)
        if (bp.length) throw httpError(422, bp[0])
        const links = body.links.map(l => {
          const targets = cleanTargets(l.targets, { shared: true, streams: new Set(), devices: new Set(), orderTypes, menuIds })
          return { id: randomUUID(), from: l.from || null, to: l.to, targets, exclude: l.exclude && targets.length > 0, always: l.always }
        })
        for (const l of links) {
          if (!ids.has(l.to) || (l.from && !ids.has(l.from))) throw httpError(422, 'A link goes to a box that isn\'t in this flow')
        }
        const problems = flowProblems(boxes, links)
        if (problems.length) throw httpError(422, problems[0])
        await checkMenuTargets(tx, tenantId, menuIds)
        const layout = layoutOf(body.layout, new Set(['start', ...ids]))
        const timers = normaliseTimers(body.timers)
        const tp = timerProblems(timers, Object.fromEntries(boxes.map(b => [b.id, b])))
        if (tp.length) throw httpError(422, tp[0])
        await tx`
          UPDATE kds_flows SET boxes = ${tx.json(boxes)}, box_links = ${tx.json(links)}, layout = ${tx.json(layout)}, timers = ${tx.json(timers)}, updated_at = now()
           WHERE id = ${id} AND tenant_id = ${tenantId}`
        // Which locations lack which boxes (their links are left out there).
        const { kds_locations } = await sharedPlaces(tx, tenantId)
        const missing = []
        for (const v of kds_locations) {
          const r = resolveSharedFlow({ boxes, links }, { stations: v.stations })
          if (r.missing.length && v.stations.length) missing.push(v.name + ' has no ' + r.missing.map(b => b.name).join(', ') + ': its links don\'t apply there.')
          for (const d of r.differs) missing.push('At ' + v.name + ', ' + d.station.name + ' is set up as ' + KIND_LABELS[d.station.kind] + ', not ' + KIND_LABELS[d.box.kind] + ': it works as ' + KIND_LABELS[d.station.kind] + ' there.')
        }
        after = await everyVenueChanged(tx, tenantId)
        return { id, shared: true, boxes, links, layout, timers, warnings: [...flowWarnings(boxes, links), ...missing] }
      }

      const body = KdsFlowBody.parse(req.body)
      const venueId = flow.venue_id
      const stations = await tx`SELECT id, name, kind, is_active, settings FROM kds_stations WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
      const streams = new Set((await tx`SELECT id FROM pos_revenue_streams WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`).map(r => r.id))
      const devices = new Set((await tx`
        SELECT id FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind IN ('terminal', 'kiosk') AND revoked_at IS NULL`).map(r => r.id))
      const links = body.links.map(l => {
        const targets = cleanTargets(l.targets, { shared: false, streams, devices, orderTypes, menuIds })
        // Except with nothing listed means nothing: a link for every dish.
        return { from: l.from || null, to: l.to, targets, exclude: l.exclude && targets.length > 0, always: l.always }
      })
      // Stations left out of this flow: the venue's own, and nothing links to them.
      const stationIds = new Set(stations.map(s => s.id))
      const off = new Set(body.off_station_ids)
      for (const sid of off) if (!stationIds.has(sid)) throw httpError(422, 'Station not found')
      for (const l of links) {
        const out = [l.from, l.to].find(sid => sid && off.has(sid))
        if (out) throw httpError(422, stations.find(s => s.id === out).name + ' is out of this flow: put it back before linking it')
      }
      const inFlow = stations.filter(s => !off.has(s.id))
      const problems = flowProblems(stations, links)
      if (problems.length) throw httpError(422, problems[0])
      await checkMenuTargets(tx, tenantId, menuIds)
      const layout = layoutOf(body.layout, new Set(['start', ...stations.map(s => s.id)]))
      const timers = normaliseTimers(body.timers)
      const tp = timerProblems(timers, Object.fromEntries(inFlow.map(s => [s.id, s])))
      if (tp.length) throw httpError(422, tp[0])
      await tx`DELETE FROM kds_flow_edges WHERE tenant_id = ${tenantId} AND flow_id = ${id}`
      for (const [i, l] of links.entries()) {
        await tx`
          INSERT INTO kds_flow_edges (tenant_id, venue_id, flow_id, from_station_id, to_station_id, targets, exclude, always, sort_order)
          VALUES (${tenantId}, ${venueId}, ${id}, ${l.from}, ${l.to}, ${tx.json(l.targets)}, ${l.exclude}, ${l.always}, ${i})`
      }
      await tx`
        UPDATE kds_flows SET layout = ${tx.json(layout)}, off_station_ids = ${[...off]}, timers = ${tx.json(timers)}, updated_at = now()
         WHERE id = ${id} AND tenant_id = ${tenantId}`
      const saved = await loadFlowLinks(tx, tenantId, id)
      after = () => configChanged(venueId)
      return { id, links: saved, layout, off_station_ids: [...off], timers, warnings: flowWarnings(inFlow, saved) }
    })
    after()
    return out
  })

  // ── Kitchen report (speed of service) ───────────────────────────
  async function kitchenRange(tx, req) {
    const venueId = UUID.parse(req.params.venueId)
    const q = z.object({ from: DATE, to: DATE }).parse(req.query)
    if (q.to < q.from) throw httpError(422, 'The end date is before the start date')
    const venue = await ownVenue(tx, req.tenantId, venueId)
    const tz = venue.timezone || 'Europe/London'
    return { venueId, tz, from: q.from, to: q.to }
  }

  app.get('/venues/:venueId/kitchen-report', { preHandler: canReports }, async req => {
    return withTenant(req.tenantId, async tx => {
      const { venueId, tz, from, to } = await kitchenRange(tx, req)
      const range = tx`l.at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND l.at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}`
      const [stations, hours, remakes, days] = await Promise.all([
        tx`
          SELECT l.station_id, COALESCE(s.name, l.station_name) AS name, COALESCE(s.kind, l.station_kind) AS kind,
                 COALESCE((s.settings->>'target_mins')::int, 8) AS target_mins,
                 count(*)::int AS tickets, COALESCE(sum(l.items), 0)::int AS items,
                 round(avg(l.seconds))::int AS avg_secs,
                 percentile_cont(0.5) WITHIN GROUP (ORDER BY l.seconds)::int AS median_secs,
                 percentile_cont(0.9) WITHIN GROUP (ORDER BY l.seconds)::int AS p90_secs,
                 max(l.seconds)::int AS max_secs,
                 count(*) FILTER (WHERE l.seconds <= COALESCE((s.settings->>'target_mins')::int, 8) * 60)::int AS on_time,
                 count(*) FILTER (WHERE l.seconds > COALESCE((s.settings->>'late_mins')::int, 12) * 60)::int AS late
            FROM kds_log l
            LEFT JOIN kds_stations s ON s.id = l.station_id AND s.tenant_id = l.tenant_id
           WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId} AND l.kind = 'bump' AND l.recalled_at IS NULL AND ${range}
           GROUP BY 1, 2, 3, 4
           ORDER BY min(COALESCE(s.sort_order, 999)), 2`,
        tx`
          SELECT l.station_id, extract(hour FROM l.at AT TIME ZONE ${tz})::int AS hour,
                 count(*)::int AS tickets, round(avg(l.seconds))::int AS avg_secs
            FROM kds_log l
           WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId} AND l.kind = 'bump' AND l.recalled_at IS NULL AND ${range}
           GROUP BY 1, 2 ORDER BY 2`,
        tx`
          SELECT l.item_name, COALESCE(s.name, l.station_name) AS station, l.reason, l.at, l.order_number
            FROM kds_log l
            LEFT JOIN kds_stations s ON s.id = l.station_id AND s.tenant_id = l.tenant_id
           WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId} AND l.kind = 'remake' AND ${range}
           ORDER BY l.at DESC LIMIT 200`,
        tx`
          SELECT (l.at AT TIME ZONE ${tz})::date::text AS date, l.station_id,
                 count(*)::int AS tickets, round(avg(l.seconds))::int AS avg_secs
            FROM kds_log l
           WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId} AND l.kind = 'bump' AND l.recalled_at IS NULL AND ${range}
           GROUP BY 1, 2 ORDER BY 1`,
      ])
      // Flow timers (migration 265): worked out from the period's kitchen orders.
      const timers = await kitchenTimers(tx, req.tenantId, venueId, { tz, from, to })
      return { from, to, timezone: tz, stations, hours, days, remakes, timers: timers.timers, timers_capped: timers.capped }
    })
  })

  app.get('/venues/:venueId/kitchen-report.csv', { preHandler: canReports }, async (req, reply) => {
    const { rows, from, to } = await withTenant(req.tenantId, async tx => {
      const { venueId, tz, from, to } = await kitchenRange(tx, req)
      const rows = await tx`
        SELECT to_char(l.at AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS date, to_char(l.at AT TIME ZONE ${tz}, 'HH24:MI:SS') AS time,
               l.kind, COALESCE(s.name, l.station_name) AS station, l.station_kind, l.order_number, l.order_source, l.order_type,
               l.seconds, l.items, l.item_name, l.reason, (l.recalled_at IS NOT NULL) AS recalled
          FROM kds_log l
          LEFT JOIN kds_stations s ON s.id = l.station_id AND s.tenant_id = l.tenant_id
         WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId}
           AND l.at >= (${from}::date)::timestamp AT TIME ZONE ${tz} AND l.at < ((${to}::date) + 1)::timestamp AT TIME ZONE ${tz}
         ORDER BY l.at
         LIMIT 100000`
      return { rows, from, to }
    })
    const cell = v => {
      const s = v == null ? '' : String(v)
      return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
    }
    const head = ['date', 'time', 'kind', 'station', 'station_kind', 'order_number', 'order_source', 'order_type', 'seconds', 'items', 'item', 'reason', 'recalled']
    const lines = [head.join(',')]
    for (const r of rows) {
      lines.push([r.date, r.time, r.kind, r.station, r.station_kind, r.order_number, r.order_source, r.order_type, r.seconds, r.items, r.item_name, r.reason, r.recalled ? 'yes' : ''].map(cell).join(','))
    }
    reply.header('content-type', 'text/csv; charset=utf-8')
    reply.header('content-disposition', `attachment; filename="kitchen-${from}-to-${to}.csv"`)
    return lines.join('\r\n') + '\r\n'
  })

  // ── Floor plan ──────────────────────────────────────────────────
  app.post('/venues/:venueId/floor-areas', { preHandler: canSetup }, async (req, reply) => {
    const venueId = UUID.parse(req.params.venueId)
    const body = AreaBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      if (body.revenue_stream_id) await ownRow(tx, 'pos_revenue_streams', req.tenantId, body.revenue_stream_id, 'Revenue stream')
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM floor_areas WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const [a] = await tx`
        INSERT INTO floor_areas (tenant_id, venue_id, name, width, height, revenue_stream_id, sort_order)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.width}, ${body.height}, ${body.revenue_stream_id ?? null}, ${body.sort_order ?? n})
        RETURNING *`
      return a
    })
    configChanged(venueId)
    return reply.code(201).send(row)
  })

  app.patch('/floor-areas/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = AreaBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const a = await ownRow(tx, 'floor_areas', req.tenantId, id, 'Floor area')
      if (body.revenue_stream_id) await ownRow(tx, 'pos_revenue_streams', req.tenantId, body.revenue_stream_id, 'Revenue stream')
      const [out] = await tx`
        UPDATE floor_areas
           SET name = ${body.name}, width = ${body.width}, height = ${body.height},
               revenue_stream_id = ${body.revenue_stream_id ?? null}, sort_order = ${body.sort_order ?? a.sort_order}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING *`
      return out
    })
    configChanged(row.venue_id)
    return row
  })

  app.delete('/floor-areas/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const a = await withTenant(req.tenantId, async tx => {
      const row = await ownRow(tx, 'floor_areas', req.tenantId, id, 'Floor area')
      await tx`DELETE FROM floor_areas WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return row
    })
    configChanged(a.venue_id)
    return { ok: true }
  })

  app.put('/floor-areas/:id/layout', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = LayoutBody.parse(req.body)
    const area = await withTenant(req.tenantId, async tx => {
      const a = await ownRow(tx, 'floor_areas', req.tenantId, id, 'Floor area')
      const ids = body.tables.map(t => t.id)
      if (ids.length) {
        const own = await tx`SELECT id FROM tables WHERE tenant_id = ${req.tenantId} AND venue_id = ${a.venue_id} AND id = ANY(${ids}::uuid[])`
        if (own.length !== new Set(ids).size) throw httpError(422, 'A table wasn\'t found at this venue')
      }
      // Tables no longer on this plan come off it.
      await tx`
        UPDATE tables SET floor_area_id = NULL, pos_x = NULL, pos_y = NULL, pos_w = NULL, pos_h = NULL
         WHERE tenant_id = ${req.tenantId} AND floor_area_id = ${id} AND NOT (id = ANY(${ids}::uuid[]))`
      for (const t of body.tables) {
        await tx`
          UPDATE tables
             SET floor_area_id = ${id}, pos_x = ${t.x}, pos_y = ${t.y}, pos_w = ${t.w}, pos_h = ${t.h},
                 shape = ${t.shape}, rotation = ${t.rotation}
           WHERE id = ${t.id} AND tenant_id = ${req.tenantId}`
      }
      await tx`UPDATE floor_areas SET decor = ${tx.json(body.decor)} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return a
    })
    configChanged(area.venue_id)
    return { ok: true }
  })

  // ── Staff PINs and roles ────────────────────────────────────────
  app.put('/venues/:venueId/staff/:staffId/pos', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const staffId = UUID.parse(req.params.staffId)
    const body = StaffPosBody.parse(req.body)
    const out = await withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT id FROM cash_staff WHERE id = ${staffId} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      if (!s) throw httpError(404, 'Staff member not found')
      if (body.pos_role_id) await ownRow(tx, 'pos_roles', req.tenantId, body.pos_role_id, 'Till role')
      const settings = await ensureSettings(tx, req.tenantId, venueId)
      let hash
      if (body.pin) {
        const weak = weakPin(body.pin)
        if (weak) throw httpError(422, 'That PIN is too easy to guess (' + weak.toLowerCase() + ')')
        hash = await hashPin(body.pin, settings.pin_salt)
        const [taken] = await tx`
          SELECT id FROM cash_staff WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND pos_pin_hash = ${hash} AND id <> ${staffId}`
        if (taken) throw httpError(422, 'Someone else at this venue has that PIN: choose another')
        // The till signs in as soon as the digits match someone, so no PIN may
        // start with another person's or be the start of theirs (pinOverlaps()).
        const near = await Promise.all(pinOverlaps(body.pin).map(p => hashPin(p, settings.pin_salt)))
        const [clash] = await tx`
          SELECT id FROM cash_staff WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
             AND pos_pin_hash = ANY(${near}::text[]) AND id <> ${staffId}`
        if (clash) throw httpError(422, 'Someone else at this venue has a PIN that starts the same way, so the till couldn\'t tell you apart: choose another')
      }
      const [row] = await tx`
        UPDATE cash_staff
           SET pos_pin_hash = ${body.pin === undefined ? tx`pos_pin_hash` : (hash ?? null)},
               pos_role_id = ${body.pos_role_id === undefined ? tx`pos_role_id` : body.pos_role_id}
         WHERE id = ${staffId} AND tenant_id = ${req.tenantId}
         RETURNING id, name, pos_role_id, (pos_pin_hash IS NOT NULL) AS has_pin`
      return row
    })
    configChanged(venueId)
    return out
  })

  app.get('/roles', { preHandler: canSetupView }, async req => {
    return withTenant(req.tenantId, async tx => {
      const rows = await tx`SELECT id, name, permissions, sort_order FROM pos_roles WHERE tenant_id = ${req.tenantId} ORDER BY sort_order, name`
      return rows.map(r => ({ ...r, permissions: normalisePermissions(r.permissions || {}) }))
    })
  })

  const cleanPerms = p => {
    const out = {}
    for (const k of PERMISSION_KEYS) out[k] = !!p[k]
    out.discount_max_pct = Math.max(0, Math.min(100, Math.round(Number(p.discount_max_pct) || 0)))
    return out
  }

  app.post('/roles', { preHandler: canSetup }, async (req, reply) => {
    const body = RoleBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM pos_roles WHERE tenant_id = ${req.tenantId}`
      const [r] = await tx`
        INSERT INTO pos_roles (tenant_id, name, permissions, sort_order)
        VALUES (${req.tenantId}, ${body.name}, ${tx.json(cleanPerms(body.permissions))}, ${n})
        RETURNING *`
      return r
    })
    return reply.code(201).send({ ...row, permissions: normalisePermissions(row.permissions) })
  })

  app.post('/roles/defaults', { preHandler: canSetup }, async req => {
    return withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM pos_roles WHERE tenant_id = ${req.tenantId}`
      if (n) return { added: 0 }
      for (const [i, r] of DEFAULT_POS_ROLES.entries()) {
        await tx`INSERT INTO pos_roles (tenant_id, name, permissions, sort_order) VALUES (${req.tenantId}, ${r.name}, ${tx.json(cleanPerms(r.permissions))}, ${i})`
      }
      return { added: DEFAULT_POS_ROLES.length }
    })
  })

  app.patch('/roles/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = RoleBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_roles', req.tenantId, id, 'Till role')
      const [r] = await tx`
        UPDATE pos_roles SET name = ${body.name}, permissions = ${tx.json(cleanPerms(body.permissions))}
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      const venues = await tx`SELECT DISTINCT venue_id FROM cash_staff WHERE tenant_id = ${req.tenantId} AND pos_role_id = ${id}`
      return { r, venues: venues.map(v => v.venue_id) }
    })
    for (const v of row.venues) configChanged(v)
    return { ...row.r, permissions: normalisePermissions(row.r.permissions) }
  })

  app.delete('/roles/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_roles', req.tenantId, id, 'Till role')
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM cash_staff WHERE tenant_id = ${req.tenantId} AND pos_role_id = ${id} AND is_active`
      if (n) throw httpError(422, n === 1 ? 'One person has this role: give them another first' : n + ' people have this role: give them another first')
      await tx`DELETE FROM pos_roles WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    return { ok: true }
  })

  // ── Discounts (migration 225, shared/pos/discounts.js) ─────────
  // The company's list: the till offers each by name; whether one needs a
  // manager is its own setting. Changes reach every till (inside the venue
  // settings in their config), the sequencer and the venue hub.
  app.get('/discounts', { preHandler: canSetupView }, async req => {
    return withTenant(req.tenantId, tx => loadDiscounts(tx, req.tenantId))
  })

  app.post('/discounts', { preHandler: canSetup }, async (req, reply) => {
    const body = DiscountBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [{ n, count }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n, count(*)::int AS count FROM pos_discounts WHERE tenant_id = ${req.tenantId}`
      if (count >= DISCOUNTS_MAX) throw httpError(422, 'The list has as many discounts as it can take (' + DISCOUNTS_MAX + ')')
      const [r] = await tx`
        INSERT INTO pos_discounts (tenant_id, name, kind, value, scope, needs_manager, sort_order)
        VALUES (${req.tenantId}, ${body.name}, ${body.kind}, ${discountValue(body)}, ${body.scope}, ${body.needs_manager}, ${n})
        RETURNING id`
      return (await loadDiscounts(tx, req.tenantId)).find(x => x.id === r.id)
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return reply.code(201).send(row)
  })

  app.patch('/discounts/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = DiscountBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_discounts', req.tenantId, id, 'Discount')
      await tx`
        UPDATE pos_discounts
           SET name = ${body.name}, kind = ${body.kind}, value = ${discountValue(body)}, scope = ${body.scope},
               needs_manager = ${body.needs_manager}, updated_at = now()
         WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return (await loadDiscounts(tx, req.tenantId)).find(x => x.id === id)
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return row
  })

  app.put('/discounts/order', { preHandler: canSetup }, async req => {
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE pos_discounts SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  // Checks that had it keep its name and amount (the discount is copied on).
  app.delete('/discounts/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_discounts', req.tenantId, id, 'Discount')
      await tx`DELETE FROM pos_discounts WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  // ── Charges (migration 231, shared/pos/charges.js) ──────────────
  // The company's list (a service charge, a packaging fee, a cup deposit...)
  // and, per location, the matrix of revenue streams by order types saying
  // which charges a check gets. Changes reach every till (inside the venue
  // settings in their config), the sequencer and the venue hub.
  async function cleanCharge(tx, tenantId, body) {
    if (body.tax_rate_id) {
      const [r] = await tx`SELECT id FROM tax_rates WHERE id = ${body.tax_rate_id} AND tenant_id = ${tenantId}`
      if (!r) throw httpError(422, 'The charge\'s tax rate wasn\'t found')
    }
    const dishes = body.basis === 'dishes'
    const itemIds = dishes ? [...new Set(body.item_ids)] : []
    const sectionIds = dishes ? [...new Set(body.section_ids)] : []
    if (dishes && !itemIds.length && !sectionIds.length) throw httpError(422, 'Pick the dishes or sections it is on')
    if (itemIds.length) {
      const rows = await tx`SELECT id FROM menu_items WHERE tenant_id = ${tenantId} AND id = ANY(${itemIds}::uuid[])`
      if (rows.length !== itemIds.length) throw httpError(422, 'A dish it names wasn\'t found')
    }
    if (sectionIds.length) {
      const rows = await tx`SELECT id FROM menu_sections WHERE tenant_id = ${tenantId} AND id = ANY(${sectionIds}::uuid[])`
      if (rows.length !== sectionIds.length) throw httpError(422, 'A menu section it names wasn\'t found')
    }
    return {
      name: body.name, kind: body.kind, value: body.kind === 'percent' ? Math.round(body.value * 100) / 100 : body.value,
      optional: body.optional, min_covers: body.min_covers, tax_rate_id: body.tax_rate_id || null,
      basis: body.basis, per: body.kind === 'amount' ? body.per : 'check', item_ids: itemIds, section_ids: sectionIds,
    }
  }

  app.get('/charges', { preHandler: canSetupView }, async req => {
    return withTenant(req.tenantId, tx => loadCharges(tx, req.tenantId))
  })

  // The menus' dishes and sections, for picking what a charge is on.
  app.get('/charges/catalog', { preHandler: canSetupView }, async req => withTenant(req.tenantId, async tx => {
    const [menus, sections, items] = await Promise.all([
      tx`SELECT id, name FROM menus WHERE tenant_id = ${req.tenantId} ORDER BY name`,
      tx`SELECT id, menu_id, title FROM menu_sections WHERE tenant_id = ${req.tenantId} ORDER BY menu_id, sort_order`,
      tx`SELECT id, section_id, name FROM menu_items WHERE tenant_id = ${req.tenantId} ORDER BY section_id, sort_order`,
    ])
    const bySection = {}
    for (const i of items) (bySection[i.section_id] ||= []).push({ id: i.id, name: i.name })
    const byMenu = {}
    for (const sct of sections) (byMenu[sct.menu_id] ||= []).push({ id: sct.id, title: sct.title, items: bySection[sct.id] || [] })
    return { menus: menus.map(m => ({ id: m.id, name: m.name, sections: byMenu[m.id] || [] })) }
  }))

  app.post('/charges', { preHandler: canSetup }, async (req, reply) => {
    const body = ChargeBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [{ n, count }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n, count(*)::int AS count FROM pos_charges WHERE tenant_id = ${req.tenantId}`
      if (count >= CHARGES_MAX) throw httpError(422, 'The list has as many charges as it can take (' + CHARGES_MAX + ')')
      const c = await cleanCharge(tx, req.tenantId, body)
      const [r] = await tx`
        INSERT INTO pos_charges (tenant_id, name, kind, value, optional, min_covers, tax_rate_id, basis, per, item_ids, section_ids, sort_order)
        VALUES (${req.tenantId}, ${c.name}, ${c.kind}, ${c.value}, ${c.optional}, ${c.min_covers}, ${c.tax_rate_id},
                ${c.basis}, ${c.per}, ${c.item_ids}::uuid[], ${c.section_ids}::uuid[], ${n})
        RETURNING id`
      return (await loadCharges(tx, req.tenantId)).find(x => x.id === r.id)
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return reply.code(201).send(row)
  })

  app.patch('/charges/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = ChargeBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_charges', req.tenantId, id, 'Charge')
      const c = await cleanCharge(tx, req.tenantId, body)
      await tx`
        UPDATE pos_charges
           SET name = ${c.name}, kind = ${c.kind}, value = ${c.value}, optional = ${c.optional}, min_covers = ${c.min_covers},
               tax_rate_id = ${c.tax_rate_id}, basis = ${c.basis}, per = ${c.per},
               item_ids = ${c.item_ids}::uuid[], section_ids = ${c.section_ids}::uuid[], updated_at = now()
         WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return (await loadCharges(tx, req.tenantId)).find(x => x.id === id)
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return row
  })

  app.put('/charges/order', { preHandler: canSetup }, async req => {
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE pos_charges SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  // Checks that had it keep it as it was (a charge is copied onto a check);
  // every location's matrix loses it.
  app.delete('/charges/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_charges', req.tenantId, id, 'Charge')
      await tx`DELETE FROM pos_charges WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  // The location's matrix: [{ charge_id, revenue_stream_id, order_type_id }].
  app.get('/venues/:venueId/charge-rules', { preHandler: canSetupView }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return tx`SELECT charge_id, revenue_stream_id, order_type_id FROM pos_charge_rules
                 WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
                 ORDER BY revenue_stream_id, order_type_id, charge_id`
    })
  })

  // The whole matrix in one save: the charges, streams and order types must
  // be the company's, the streams this location's.
  app.put('/venues/:venueId/charge-rules', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { rules } = ChargeRulesBody.parse(req.body)
    const seen = new Set()
    const list = rules.filter(r => {
      const k = r.charge_id + '|' + r.revenue_stream_id + '|' + r.order_type_id
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    const out = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      const ids = key => [...new Set(list.map(r => r[key]))]
      const [charges, streams, types] = await Promise.all([
        tx`SELECT id FROM pos_charges WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids('charge_id')}::uuid[])`,
        tx`SELECT id FROM pos_revenue_streams WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND id = ANY(${ids('revenue_stream_id')}::uuid[])`,
        tx`SELECT id FROM order_types WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids('order_type_id')}::uuid[])`,
      ])
      if (charges.length !== ids('charge_id').length) throw httpError(422, 'A charge wasn\'t found')
      if (streams.length !== ids('revenue_stream_id').length) throw httpError(422, 'A revenue stream isn\'t this location\'s')
      if (types.length !== ids('order_type_id').length) throw httpError(422, 'An order type wasn\'t found')
      await tx`DELETE FROM pos_charge_rules WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      for (const r of list) {
        await tx`
          INSERT INTO pos_charge_rules (tenant_id, venue_id, charge_id, revenue_stream_id, order_type_id)
          VALUES (${req.tenantId}, ${venueId}, ${r.charge_id}, ${r.revenue_stream_id}, ${r.order_type_id})`
      }
      return tx`SELECT charge_id, revenue_stream_id, order_type_id FROM pos_charge_rules
                 WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
                 ORDER BY revenue_stream_id, order_type_id, charge_id`
    })
    configChanged(venueId)
    return out
  })

  // ── Courses ─────────────────────────────────────────────────────
  app.get('/courses', { preHandler: canSetupView }, async req => {
    return withTenant(req.tenantId, tx => tx`
      SELECT id, name, short_name, hold_by_default, colour, sort_order, is_active FROM pos_courses
       WHERE tenant_id = ${req.tenantId} ORDER BY sort_order, name`)
  })

  app.post('/courses', { preHandler: canSetup }, async (req, reply) => {
    const body = CourseBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1)::int + 1 AS n FROM pos_courses WHERE tenant_id = ${req.tenantId}`
      const [c] = await tx`
        INSERT INTO pos_courses (tenant_id, name, short_name, hold_by_default, colour, sort_order, is_active)
        VALUES (${req.tenantId}, ${body.name}, ${body.short_name || null}, ${body.hold_by_default}, ${body.colour ?? null}, ${n}, ${body.is_active})
        RETURNING *`
      return c
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return reply.code(201).send(row)
  })

  app.post('/courses/defaults', { preHandler: canSetup }, async req => {
    const out = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM pos_courses WHERE tenant_id = ${req.tenantId}`
      if (n) return { added: 0 }
      for (const [i, c] of DEFAULT_COURSES.entries()) {
        await tx`INSERT INTO pos_courses (tenant_id, name, short_name, hold_by_default, sort_order) VALUES (${req.tenantId}, ${c.name}, ${c.short_name}, ${c.hold_by_default}, ${i})`
      }
      return { added: DEFAULT_COURSES.length }
    })
    if (out.added) tillsMayNeedConfig(req.tenantId, req.log)
    return out
  })

  app.patch('/courses/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const body = CourseBody.parse(req.body)
    const row = await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_courses', req.tenantId, id, 'Course')
      const [c] = await tx`
        UPDATE pos_courses SET name = ${body.name}, short_name = ${body.short_name || null}, hold_by_default = ${body.hold_by_default},
               colour = ${body.colour ?? null}, is_active = ${body.is_active}
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      return c
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return row
  })

  app.delete('/courses/:id', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      await ownRow(tx, 'pos_courses', req.tenantId, id, 'Course')
      // Dishes and sections that used it go back to no course.
      await tx`UPDATE menu_items SET pos_course_id = NULL WHERE tenant_id = ${req.tenantId} AND pos_course_id = ${id}`
      await tx`UPDATE menu_sections SET pos_course_id = NULL WHERE tenant_id = ${req.tenantId} AND pos_course_id = ${id}`
      await tx`DELETE FROM pos_courses WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  app.put('/courses/order', { preHandler: canSetup }, async req => {
    const { ids } = OrderBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      for (const [i, id] of ids.entries()) await tx`UPDATE pos_courses SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    tillsMayNeedConfig(req.tenantId, req.log)
    return { ok: true }
  })

  // ── Reports ─────────────────────────────────────────────────────
  app.get('/venues/:venueId/days', { preHandler: canReports }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60))
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return tx`
        SELECT d.id, d.business_date::text AS business_date, d.z_number, d.opened_at, d.closed_at, d.declared_cash,
               d.recon_filled_at, d.recon_error, d.is_generated,
               (d.figures->'sales'->>'total')::int AS total,
               (d.figures->>'takings')::int AS takings,
               (d.figures->>'cash_expected')::int AS cash_expected,
               (SELECT count(*)::int FROM pos_checks c WHERE c.day_id = d.id AND c.tenant_id = ${req.tenantId}) AS checks
          FROM pos_days d
         WHERE d.tenant_id = ${req.tenantId} AND d.venue_id = ${venueId}
         ORDER BY d.opened_at DESC
         LIMIT ${limit}`
    })
  })

  app.get('/venues/:venueId/days/:dayId', { preHandler: canReports }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const dayId = UUID.parse(req.params.dayId)
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      const day = await dayReport(tx, req.tenantId, venueId, dayId)
      // A kiosk's orders name the kiosk as their server (shared/kiosk.js kioskStaff()).
      const [staff, kiosks, streams, types, rates, [settings]] = await Promise.all([
        tx`SELECT id, name FROM cash_staff WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`,
        tx`SELECT id, name FROM pos_devices WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND kind = 'kiosk'`,
        tx`SELECT id, name FROM pos_revenue_streams WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`,
        tx`SELECT id, name FROM order_types WHERE tenant_id = ${req.tenantId}`,
        tx`SELECT id, name FROM tax_rates WHERE tenant_id = ${req.tenantId}`,
        tx`SELECT recon_auto_fill FROM pos_settings WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`,
      ])
      const names = rows => Object.fromEntries(rows.map(r => [r.id, r.name]))
      return {
        ...day, recon_auto_fill: !!settings?.recon_auto_fill,
        names: { staff: names([...kiosks, ...staff]), revenue_streams: names(streams), order_types: names(types), tax_rates: names(rates) },
      }
    })
  })

  app.post('/venues/:venueId/days/:dayId/fill-recon', { preHandler: canReportsManage }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const dayId = UUID.parse(req.params.dayId)
    if (!permissionAtLeast(await permissionLevel(req, 'cash_recon'), 'use')) throw httpError(403, 'Your role can\'t fill the cash-up: it needs Use on Cash-up')
    await withTenant(req.tenantId, tx => ownVenue(tx, req.tenantId, venueId))
    return fillReconFromDay(req.tenantId, venueId, dayId, by(req))
  })

  app.get('/venues/:venueId/checks', { preHandler: canReports }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const q = z.object({
      day_id: UUID.optional(),
      status: z.enum(['open', 'closed', 'void', 'merged']).optional(),
      limit:  z.coerce.number().int().min(1).max(500).default(200),
    }).parse(req.query)
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return tx`
        SELECT c.id, c.number, c.number_code, c.order_no, c.mode, c.table_id, c.joined_table_ids,
               ${tx.unsafe(tableLabelSql('c'))} AS table_label, c.tab_name, c.covers,
               c.server_id, COALESCE(s.name, k.name) AS server_name, c.revenue_stream_id, c.order_type_id, o.name AS order_type_name, c.tent, c.status, c.opened_at, c.closed_at,
               c.subtotal, c.discount, c.service_charge, c.total, c.paid, c.tips, c.refunded, c.day_id,
               c.state->'cancelled'->>'reason' AS cancel_reason
          FROM pos_checks c
          LEFT JOIN cash_staff s ON s.id = c.server_id AND s.tenant_id = c.tenant_id
          LEFT JOIN pos_devices k ON k.id = c.server_id AND k.tenant_id = c.tenant_id AND k.kind = 'kiosk'
          LEFT JOIN order_types o ON o.id = c.order_type_id AND o.tenant_id = c.tenant_id
         WHERE c.tenant_id = ${req.tenantId} AND c.venue_id = ${venueId}
           ${q.day_id ? tx`AND c.day_id = ${q.day_id}` : tx``}
           ${q.status ? tx`AND c.status = ${q.status}` : tx``}
         ORDER BY c.opened_at DESC NULLS LAST
         LIMIT ${q.limit}`
    })
  })

  app.get('/checks/:id', { preHandler: canReports }, async req => {
    // A check's id is a ULID: anything else (a typed address) is a check that isn't there.
    const id = String(req.params.id || '')
    if (!/^[0-9A-Z]{26}$/.test(id)) throw httpError(404, 'Check not found')
    return withTenant(req.tenantId, async tx => {
      const [c] = await tx`SELECT id, venue_id, day_id, state, total, status FROM pos_checks WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (!c) throw httpError(404, 'Check not found')
      const events = await tx`
        SELECT e.id, e.seq, e.type, e.payload, e.assigned, e.client_at, e.created_at, e.device_id, e.staff_id, e.approved_by,
               COALESCE(s.name, k.name) AS staff_name, a.name AS approver_name
          FROM pos_events e
          LEFT JOIN cash_staff s ON s.id = e.staff_id AND s.tenant_id = e.tenant_id
          LEFT JOIN pos_devices k ON k.id = e.staff_id AND k.tenant_id = e.tenant_id AND k.kind IN ('kiosk', 'display')
          LEFT JOIN cash_staff a ON a.id = e.approved_by AND a.tenant_id = e.tenant_id
         WHERE e.tenant_id = ${req.tenantId}
           AND (e.check_id = ${id} OR e.payload->>'to_check_id' = ${id} OR e.payload->>'into_check_id' = ${id})
         ORDER BY e.seq`
      const [streams, types, staff] = await Promise.all([
        tx`SELECT id, name FROM pos_revenue_streams WHERE tenant_id = ${req.tenantId} AND venue_id = ${c.venue_id}`,
        tx`SELECT id, name FROM order_types WHERE tenant_id = ${req.tenantId}`,
        // Who a check was given to (check.server_changed): the venue's staff and kiosks.
        tx`SELECT id, name FROM cash_staff WHERE tenant_id = ${req.tenantId} AND venue_id = ${c.venue_id}
           UNION ALL
           SELECT id, name FROM pos_devices WHERE tenant_id = ${req.tenantId} AND venue_id = ${c.venue_id} AND kind = 'kiosk'`,
      ])
      const names = rows => Object.fromEntries(rows.map(r => [r.id, r.name]))
      return {
        check: c.state,
        venue_id: c.venue_id,
        day_id: c.day_id,
        events: events.map(e => ({ ...e, seq: Number(e.seq) })),
        names: { revenue_streams: names(streams), order_types: names(types), staff: names(staff) },
      }
    })
  })

  app.get('/venues/:venueId/conflicts', { preHandler: canReports }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const open = req.query.all !== '1'
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      // The kitchen's taps are left out (another screen got there first is
      // nothing to sort out), but not a kitchen screen's switch of the kitchen
      // flow: one the venue hub took and the cloud refused counted at the
      // venue for a while (with the screen and the flow's name).
      return tx`
        SELECT r.id, r.check_id, r.device_id, r.staff_id, COALESCE(s.name, k.name) AS staff_name, r.type, r.payload, r.client_at,
               r.error, r.code, r.created_at, r.resolved_at, r.resolved_by, r.resolution, r.hub_id IS NOT NULL AS through_hub,
               c.number AS check_number, c.number_code AS check_number_code, c.order_no AS check_order_no, c.status AS check_status,
               dv.name AS device_name, f.name AS flow_name
          FROM pos_event_rejections r
          LEFT JOIN cash_staff s ON s.id = r.staff_id AND s.tenant_id = r.tenant_id
          LEFT JOIN pos_devices k ON k.id = r.staff_id AND k.tenant_id = r.tenant_id AND k.kind = 'kiosk'
          LEFT JOIN pos_checks c ON c.id = r.check_id AND c.tenant_id = r.tenant_id
          LEFT JOIN pos_devices dv ON dv.id::text = r.device_id AND dv.tenant_id = r.tenant_id
          LEFT JOIN kds_flows f ON f.id::text = r.payload->>'flow_id' AND f.tenant_id = r.tenant_id AND r.type = ${KITCHEN_FLOW_SWITCH}
         WHERE r.tenant_id = ${req.tenantId} AND r.venue_id = ${venueId}
           AND (r.type NOT LIKE 'kitchen.%' OR (r.type = ${KITCHEN_FLOW_SWITCH} AND r.device_id IS NOT NULL))
           ${open ? tx`AND r.resolved_at IS NULL` : tx``}
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT 300`
    })
  })

  app.patch('/conflicts/:id', { preHandler: canReportsManage }, async req => {
    const id = z.string().max(40).parse(req.params.id)
    const body = z.object({ resolution: z.string().trim().min(1).max(300) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const [row] = await tx`
        UPDATE pos_event_rejections SET resolved_at = now(), resolved_by = ${by(req)}, resolution = ${body.resolution}
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id, resolved_at, resolution`
      if (!row) throw httpError(404, 'Not found')
      return row
    })
  })

  // The latest tickets, without what they print (ops): the Printers tab polls
  // this every 5 s and shows only title, state and time.
  // ?lost=true: only the ones of the last day that didn't print (a busy venue
  // sends 200 in a few hours, so a lost one is soon past the newest).
  app.get('/venues/:venueId/print-jobs', { preHandler: canReports }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const lost = req.query?.lost === 'true'
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return tx`
        SELECT j.id, j.printer_id, p.name AS printer_name, j.kind, j.title, j.status, j.attempts, j.error, j.created_at, j.printed_at, j.check_id
          FROM pos_print_jobs j
          LEFT JOIN pos_printers p ON p.id = j.printer_id AND p.tenant_id = j.tenant_id
         WHERE j.tenant_id = ${req.tenantId} AND j.venue_id = ${venueId}
           AND (${!lost} OR (j.status IN ('failed', 'cancelled') AND j.created_at > now() - interval '24 hours'))
         ORDER BY j.created_at DESC
         LIMIT 200`
    })
  })

  // A ticket that didn't print (printer off, out of paper): queue it again
  // for whoever prints for that printer now.
  app.post('/print-jobs/:id/again', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.id)
    const row = await withTenant(req.tenantId, async tx => {
      const [j] = await tx`
        UPDATE pos_print_jobs SET status = 'queued', error = NULL, claimed_by = NULL, claimed_at = NULL
         WHERE id = ${id} AND tenant_id = ${req.tenantId} AND status IN ('failed', 'cancelled')
         RETURNING id, venue_id, status`
      if (!j) {
        const [any] = await tx`SELECT id FROM pos_print_jobs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
        throw any ? httpError(422, 'That ticket is printing or has printed') : httpError(404, 'Print job not found')
      }
      return j
    })
    broadcast('pos:' + row.venue_id, { type: 'pos.print' })
    return { id: row.id, status: row.status }
  })
}
