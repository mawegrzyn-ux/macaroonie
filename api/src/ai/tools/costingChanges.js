// src/ai/tools/costingChanges.js
//
// What a person decides about costs and allergens, for Pepper
// (inventory.pepper-costing-changes, wave 10), through the Menu margins and
// Recipes pages' own routes as the person:
//
//   mark_cost_alerts_seen  the price creep alerts on the card marked seen
//                          (POST /api/cost-alerts/seen, Costing manage) consequential
//   push_scenario_prices   a saved scenario's prices into the menu's DRAFT
//                          (POST /api/cost-scenarios/:id/push, Costing and Menus
//                          manage); publishing is publish_menu's       consequential
//   accept_allergen_check  the differences the person named, into what the dish
//                          declares on the menu's DRAFT (POST /api/allergen-checks/
//                          dishes/:id/accept, Recipes and Menus manage)  destructive
//
// Accepting an allergen difference changes what guests are told, so it is a
// named sign-off (docs/PEPPER_FIRST.md 13, decision 9): the card lists every
// allergen that would change and wants its word typed, and it runs in the
// staff chat only (chatOnly), where that card is. Pepper is told to take only the
// allergens the person named, the card says what is left, and a check somebody
// dismissed is opened again on the page first.
//
// Each card pins a stamp of what it showed; push and accept also send the
// routes' own (the price list's stamp, the check's fingerprint).

import { z } from 'zod'
import { callApi, requireStaffPermission, ToolError } from '../context.js'
import { VenueText, venueFor, pickByName, plural, audited, SeenPin, cardStamp, sameAsCard } from './util.js'
import { money, pct } from './recipes.js'
import { dayWords } from '../../../../shared/priceCreep.js'
import { ALLERGEN_KEYS, ALLERGEN_LABELS, acceptedLevels } from '../../../../shared/allergenCheck.js'

const MAX_ALERTS = 500
const MAX_LINES = 40

export const order = 86
export const promptLines = [
  'Costs and allergens a person decides: mark_cost_alerts_seen (price creep alerts looked at), push_scenario_prices (a saved ' +
    'scenario\'s prices into the menu\'s draft, never published), accept_allergen_check (the differences the person names, ' +
    'into what a dish declares on the menu\'s draft).',
]
export const promptNotes = [
  'Accepting an allergen difference changes what guests are told. Show allergen_check first, let the person say which ' +
    'allergens to accept, and give accept_allergen_check those and no others: never choose, recommend or add one yourself, ' +
    'and never take "yes" to a dish as yes to a difference they haven\'t seen.',
]

// ── Cost alerts ──
async function alertsPlan(ctx, input) {
  await requireStaffPermission(ctx, 'costing', 'manage')
  const venue = input.venue ? await venueFor(ctx, input.venue) : null
  const q = new URLSearchParams({ unseen: '1', limit: String(MAX_ALERTS), ...(venue ? { venue_id: venue.id } : {}) })
  let { alerts } = await callApi(ctx, 'GET', '/api/cost-alerts?' + q)
  const where = venue ? 'at ' + venue.name : 'at any venue'
  if (!alerts.length) throw new ToolError('No cost alert is waiting to be looked at ' + where + '.', 404)
  if (input.dish) {
    const dishes = [...new Map(alerts.map(a => [a.name.toLowerCase(), { id: null, name: a.name }])).values()]
    const d = pickByName(dishes, input.dish, x => x.name, 'dish with an alert')
    alerts = alerts.filter(a => a.name.toLowerCase() === d.name.toLowerCase())
  }
  return { venue, alerts, seen: cardStamp(alerts.map(a => a.id).sort()) }
}
const alertText = a => a.name + ' at ' + a.venue + ', ' + dayWords(a.day) + ': ' + (a.direction === 'down' ? 'back under ' : 'over ') + pct(a.threshold_pct) +
  ' (' + (pct(a.old_cost_pct) || 'not costed') + ' to ' + (pct(a.new_cost_pct) || 'not costed') + ')' + (a.cause ? ', ' + a.cause : '')

// ── Push prices ──
async function pushPlan(ctx, input) {
  await requireStaffPermission(ctx, 'costing', 'manage')
  await requireStaffPermission(ctx, 'menus', 'manage')
  const { scenarios } = await callApi(ctx, 'GET', '/api/cost-scenarios')
  let rows = scenarios
  if (input.menu) {
    const menus = [...new Map(rows.map(s => [s.menu_id, { id: s.menu_id, name: s.menu }])).values()]
    const m = pickByName(menus, input.menu, x => x.name, 'menu with a scenario', 'No scenario is saved yet: save_scenario makes one.')
    rows = rows.filter(s => s.menu_id === m.id)
  }
  const s = pickByName(rows, input.scenario, x => x.name, 'scenario', 'No scenario is saved yet: save_scenario makes one.')
  const preview = ids => callApi(ctx, 'POST', '/api/cost-scenarios/' + s.id + '/push/preview', { body: ids.length ? { menu_ids: ids } : {} })
  let p = await preview([])
  const others = (input.also_menus || []).map(t => pickByName(p.other_menus, t, m => m.name, 'other menu with these dishes', 'No other menu has a dish of the same name.'))
  const menuIds = [...new Set(others.map(m => m.id))]
  if (menuIds.length) p = await preview(menuIds)
  if (!p.prices.length) throw new ToolError(s.name + ' changes no price on the menu\'s draft: its prices are there already, or it changes costs only.', 422)
  return { s, p, menuIds, seen: cardStamp([s.id, menuIds, p.stamp]) }
}
const priceName = (p, many) => p.dish + (p.label ? ', ' + p.label : '') + (many ? ' (' + p.menu + ')' : '')
const priceOf = v => (v == null ? 'no price' : money(v))

// ── Allergen checks ──
const declaredText = (label, level) => label + ': ' + (level === 'may_contain' ? 'may contain' : level === 'removable' ? 'contains, can be left out' : level ? 'contains' : 'not declared')

async function acceptPlan(ctx, input) {
  if (ctx.channel !== 'staff_chat') {
    throw new ToolError('Accepting an allergen difference needs the person\'s sign-off on its card: they do it in Macaroonie\'s own chat, or on the Recipes page, Allergens tab.', 403)
  }
  await requireStaffPermission(ctx, 'recipes', 'manage')
  await requireStaffPermission(ctx, 'menus', 'manage')
  const list = await callApi(ctx, 'GET', '/api/allergen-checks')
  const menus = [...new Map(list.rows.map(r => [r.menu_id, { id: r.menu_id, name: r.menu }])).values()]
  const menu = input.menu ? pickByName(menus, input.menu, m => m.name, 'menu', 'No menus yet.') : null
  const rows = (menu ? list.rows.filter(x => x.menu_id === menu.id) : list.rows).filter(x => !input.section || (x.section || '').toLowerCase() === input.section.toLowerCase())
  const same = rows.filter(x => x.dish.toLowerCase() === input.dish.toLowerCase())
  if (same.length > 1) throw new ToolError(input.dish + ' is on more than one menu or section: ' + same.map(x => x.menu + (x.section ? ', ' + x.section : '')).join('; ') + '. Which one?', 409)
  const r = pickByName(rows.map(x => ({ ...x, id: x.dish_id })), input.dish, x => x.dish, 'food dish', 'No food dishes on the menus yet.')
  if (r.status === 'dismissed') {
    throw new ToolError((r.decided_by || 'Somebody') + ' dismissed the check of ' + r.dish + (r.note ? ' ("' + r.note + '")' : '') + ': it is opened again on the Recipes page, Allergens tab, before anything is accepted.', 409)
  }
  if (!r.differences.length) throw new ToolError(r.dish + ' on ' + r.menu + ' has no difference to accept.', 409)
  const named = [...new Set(input.allergens)]
  const none = named.filter(k => !r.differences.some(d => d.allergen === k))
  if (none.length) {
    throw new ToolError(none.map(k => ALLERGEN_LABELS[k]).join(', ') + ' doesn\'t differ on ' + r.dish + '. What differs: ' + r.differences.map(d => ALLERGEN_LABELS[d.allergen]).join(', ') + '.', 422)
  }
  const change = acceptedLevels(r.declared, r.differences, named)
  const left = r.differences.filter(d => !named.includes(d.allergen))
  return { r, named, change, left, seen: cardStamp([r.dish_id, r.menu_id, r.fingerprint, r.declared, change]) }
}

export const tools = [
  {
    name: 'mark_cost_alerts_seen',
    section: 'recipes',
    modules: ['costing'],
    class: 'consequential',
    title: 'Mark cost alerts seen',
    description:
      'Marks price creep alerts as looked at, for everyone: they leave the Menu margins banner and Today. All that wait, or ' +
      'only a venue\'s or a dish\'s. The card lists each: the dish, its cost % before and after and the supplier price ' +
      'behind it (why_cost_changed says more about one). Snoozed alerts stay as they are. It can\'t be taken back. Only when the ' +
      'person says they have seen them. Costing manage.',
    input: z.object({
      venue: VenueText.describe('Only this venue\'s; leave out for every venue'),
      dish: z.string().trim().min(1).max(200).optional().describe('Only this dish\'s'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const p = await alertsPlan(ctx, input)
      return {
        title: 'Mark ' + plural(p.alerts.length, 'cost alert') + ' seen?',
        lines: [...p.alerts.slice(0, MAX_LINES).map(alertText), ...(p.alerts.length > MAX_LINES ? ['and ' + (p.alerts.length - MAX_LINES) + ' more on Menu margins'] : [])],
        confirmLabel: 'Mark seen',
        pin: { seen: p.seen },
      }
    },
    async run(ctx, input) {
      const p = await alertsPlan(ctx, input)
      sameAsCard(input, p.seen, 'The alerts waiting')
      return audited(ctx, 'mark_cost_alerts_seen', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/cost-alerts/seen', { body: { ids: p.alerts.map(a => a.id) } })
        return {
          seen: r.seen, dishes: [...new Set(p.alerts.map(a => a.name))].slice(0, MAX_LINES), ...(p.venue ? { venue: p.venue.name } : {}),
          message: 'Marked ' + plural(r.seen, 'cost alert') + ' seen.', page: '/menu-margins?alerts=1',
        }
      })
    },
  },

  {
    name: 'push_scenario_prices',
    section: 'recipes',
    modules: ['costing'],
    class: 'consequential',
    title: 'Push a scenario\'s prices',
    description:
      'Puts a saved cost scenario\'s menu prices into the menu\'s DRAFT (the Scenarios tab\'s Push prices): the card lists ' +
      'every price now and after. Guests pay the old prices until the menu is published (publish_menu, its own step). ' +
      'also_menus: the same changes on other menus that have dishes of the same names. Its costs change nothing here. Undo ' +
      'is on the Scenarios tab. Costing manage and Menus manage.',
    preconditions: ['The scenario is saved and changes at least one price.'],
    input: z.object({
      scenario: z.string().trim().min(1).max(120).describe('The scenario\'s name'),
      menu: z.string().trim().min(1).max(120).optional().describe('Its menu, when scenarios on two menus share the name'),
      also_menus: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const { s, p, menuIds, seen } = await pushPlan(ctx, input)
      const many = menuIds.length > 0
      const warnings = [
        ...p.skipped,
        ...(p.unpublished ? ['The draft of ' + p.menu.name + ' has other changes that aren\'t live yet: publishing puts those live too'] : []),
        ...(p.last_push ? ['This scenario was pushed before' + (p.last_push.by ? ' by ' + p.last_push.by : '') + ': Undo then takes back only this push'] : []),
      ]
      return {
        title: 'Put ' + plural(p.prices.length, 'price') + ' of ' + s.name + ' in the draft of ' + p.menus.map(m => m.name).join(', ') + '?',
        lines: [
          ...p.prices.slice(0, MAX_LINES).map(x => priceName(x, many) + ': ' + priceOf(x.from_pence) + ' to ' + priceOf(x.to_pence)),
          ...(p.prices.length > MAX_LINES ? ['and ' + (p.prices.length - MAX_LINES) + ' more: all of them are on the Scenarios tab'] : []),
          'Guests pay these only once the menu is published',
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Push prices',
        pin: { seen },
      }
    },
    async run(ctx, input) {
      const { s, p, menuIds, seen } = await pushPlan(ctx, input)
      sameAsCard(input, seen, 'The scenario or the menu\'s draft')
      return audited(ctx, 'push_scenario_prices', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/cost-scenarios/' + s.id + '/push', { body: { stamp: p.stamp, ...(menuIds.length ? { menu_ids: menuIds } : {}) } })
        return { scenario: s.name, menus: r.menus.map(m => m.name), prices: r.pushed, message: r.message, page: '/menu-margins?tab=scenarios' }
      })
    },
  },

  {
    name: 'accept_allergen_check',
    section: 'recipes',
    modules: ['recipes'],
    class: 'destructive',
    destructive: true,
    chatOnly: true,
    title: 'Accept allergen differences',
    description:
      'Puts allergen differences allergen_check found into what a dish declares, in the menu\'s DRAFT, exactly as the check ' +
      'suggests (not declared to contains, contains to may contain, declared to taken off). allergens: only those the person ' +
      'named after seeing the check, never one you chose; one that doesn\'t differ is refused. The card lists every allergen ' +
      'that would change and the person types a word to sign it off. Guests see it once the menu is published. The ' +
      'differences not named stay open. Dismissing a check is done on the Recipes page. Recipes manage and Menus manage.',
    preconditions: ['Each allergen named differs on the dish now, and nobody has dismissed its check.', 'The person signs the card off by typing its word.'],
    input: z.object({
      dish: z.string().trim().min(1).max(200).describe('The dish\'s name on the menu'),
      menu: z.string().trim().min(1).max(120).optional().describe('The menu, when dishes on two menus share the name'),
      section: z.string().trim().min(1).max(120).optional().describe('Its section, when one menu has it twice'),
      allergens: z.array(z.enum(ALLERGEN_KEYS)).min(1).max(14).describe('The ones the person named'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const p = await acceptPlan(ctx, input)
      const accepted = p.r.differences.filter(d => p.named.includes(d.allergen))
      const off = accepted.filter(d => p.change[d.allergen] == null).map(d => ALLERGEN_LABELS[d.allergen])
      const weaker = accepted.filter(d => p.change[d.allergen] === 'may_contain' && p.r.declared[d.allergen] && p.r.declared[d.allergen] !== 'may_contain').map(d => ALLERGEN_LABELS[d.allergen])
      return {
        title: 'Change what ' + p.r.dish + ' declares on ' + p.r.menu + '?',
        lines: [
          ...accepted.map(d => d.text),
          ...(p.left.length ? ['Not changed, and noted as left by you: ' + p.left.map(d => ALLERGEN_LABELS[d.allergen]).join(', ')] : []),
          'In the menu\'s draft: guests are told once it is published',
        ],
        before: accepted.map(d => declaredText(ALLERGEN_LABELS[d.allergen], p.r.declared[d.allergen])),
        after: accepted.map(d => declaredText(ALLERGEN_LABELS[d.allergen], p.change[d.allergen])),
        warningTitle: 'Check',
        warnings: [
          ...(off.length ? ['Guests will no longer be told about ' + off.join(', ') + ': check the products\' labels first'] : []),
          ...(weaker.length ? ['Guests will be told may contain where it says contains now: ' + weaker.join(', ')] : []),
          ...(p.r.complete ? [] : ['Not every ingredient\'s allergens are known yet']),
          'The food business is responsible for what a menu declares',
        ],
        confirmLabel: 'Change allergens',
        pin: { seen: p.seen },
      }
    },
    async run(ctx, input) {
      const p = await acceptPlan(ctx, input)
      if (!input.seen) throw new ToolError('Show the differences on a card first.', 422)
      sameAsCard(input, p.seen, 'The allergen check')
      return audited(ctx, 'accept_allergen_check', input, async () => {
        const v = await callApi(ctx, 'POST', '/api/allergen-checks/dishes/' + p.r.dish_id + '/accept', { body: { fingerprint: p.r.fingerprint, allergens: p.named } })
        return {
          dish: p.r.dish, menu: p.r.menu, accepted: p.named.map(k => declaredText(ALLERGEN_LABELS[k], p.change[k])),
          ...(v.differences.length ? { still_differs: v.differences.map(d => d.text) } : {}),
          message: 'Saved in the draft of ' + p.r.menu + '. Guests are told once the menu\'s allergens are published.',
          page: '/recipes?tab=allergens&q=' + encodeURIComponent(p.r.dish),
        }
      })
    },
  },
]
