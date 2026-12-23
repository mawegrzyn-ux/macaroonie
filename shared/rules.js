// shared/rules.js: rules made from a sentence (Pepper-first step 8B2;
// "a rule built from a sentence using the same actions" in reports/AI first
// back office strategy.md). The one implementation of what a rule is (rule
// 12): the API checks and fires rules with it, Pepper's make_rule and the
// Settings list describe them with it.
//
// A rule = a trigger (something the app already does: a reading logged, a
// supplier order placed, a task late, a review recorded) + conditions on that
// event + one action: a Pepper change tool (the registry's actions) with its
// input written as a template. It runs as a system action, as the person who
// confirmed it, at most `per_day` times a day.
//
// Only actions a group may let run unattended: reversible tools (decision 4's
// "Done, with Undo" list), never money, pay, prices, allergens, deletions or
// anything about a person (the never-list, which no reversible tool is on:
// api/test/pepper-tools-registry.test.mjs), and of those only the ones that
// make sense with nobody there (RULE_ACTIONS): never a reading or a count
// (only a person measures), never a menu or an order.
//
//   TRIGGERS          { key: { label, conditions: { name: { type, label, money? } }, fields, money?, needs?, money_needs? } }
//                     fields: what the event says, usable as {name} in the action's text;
//                     money: the fields that are a price (an order's total), kept
//                     out of what people who can't see purchasing prices are sent
//                     (or, with money_needs, who lack view on any of those modules:
//                     costs need Costing, a share of sales Till reports too);
//                     needs: modules the person making the rule must view (phase 6b)
//   RULE_ACTIONS      { tool: { label, venue, fields: { name: { label, max, choices? } } } }
//                     venue: how the event's venue reaches the tool ('venue_id' | 'venue')
//   NEVER_WORDS       the never-list, in words (refusals)
//   MAX_PER_DAY       the most a rule may fire in a day (DEFAULT_PER_DAY)
//   ruleProblem(rule) what is wrong with a rule's shape, or null (the API also
//                     checks the tool's class and the person's access)
//   matches(rule, event)   do the conditions hold for this event
//   eventFor(rule, event)  the event as this rule reads it: {item} is the item its
//                     condition is about, else the biggest (WASTE_SOURCES: how waste came)
//   fillInput(rule, event, { prices })  the action's input for this event
//                     (templates filled, the venue added); prices: false puts
//                     MONEY_HIDDEN where a money field was (and drops its £)
//   usesMoney(rule)   does the action's text carry a price ({total})
//   ruleNeeds(rule)   the modules the person making the rule must view (needs, and
//                     money_needs when a money field or condition is used)
//   editableRule(rule) the parts a person may change in place (everything but
//                     who it runs as and its runs), for the Settings panel
//   ruleLines(rule, { venueName })  the rule in words, for a card and the list

import { TASK_AREAS } from './todayTasks.js'

/** How waste came to be told (waste_logged): an undo and a reversal only to a rule that asks for one. */
export const WASTE_SOURCES = {
  logged: 'Logged by a person', till_void: 'Voided on the till', undone: 'Undone the same day', reversed: 'Taken back later',
}

export const TRIGGERS = {
  fridge_reading: {
    label: 'A fridge or freezer reading is logged',
    conditions: {
      above:        { type: 'number', label: 'Reads above (°C)' },
      below:        { type: 'number', label: 'Reads below (°C)' },
      out_of_range: { type: 'yesno', label: 'Out of its range' },
      equipment:    { type: 'text', label: 'Fridge or freezer name has' },
    },
    fields: ['venue', 'equipment', 'temperature', 'date'],
  },
  supplier_order: {
    label: 'A supplier order is placed',
    conditions: {
      over:     { type: 'number', label: 'Total over (£)' },
      supplier: { type: 'text', label: 'Supplier name has' },
    },
    fields: ['venue', 'supplier', 'number', 'total', 'delivery_date'],
    money: ['total'],
  },
  task_late: {
    label: 'A task on Today is late',
    conditions: {
      area:  { type: 'choice', label: 'Kind of task', choices: TASK_AREAS },
      title: { type: 'text', label: 'Task name has' },
    },
    fields: ['venue', 'task', 'due', 'area'],
  },
  review_low: {
    label: 'A review is recorded',
    conditions: {
      stars_at_most: { type: 'number', label: 'Stars at most' },
      platform:      { type: 'text', label: 'Site' },
    },
    fields: ['venue', 'stars', 'platform', 'reviewer'],
  },
  // Inventory phase 6b (migration 313). A dish newly over its cost target at
  // a venue (the cost targets sweep, services/stockFoodCostSvc.js: once per
  // crossing, at the dish's worst order type; with `over`, once as its cost %
  // passes that figure, a rise within its band included), a stock period closed with
  // its variance over the band (the venue's unexplained loss over its band,
  // or items flagged by the item rule: POST /api/stock/periods/:id/close),
  // and waste logged (POST /api/stock/venues/:id/waste, Pepper's log_waste).
  dish_over_target: {
    label: 'A dish goes over its cost target',
    conditions: {
      over:  { type: 'number', label: 'Cost % over', money: true },
      limit: { type: 'yesno', label: 'Over the limit, not only the target' },
      dish:  { type: 'text', label: 'Dish name has' },
      menu:  { type: 'text', label: 'Menu name has' },
    },
    fields: ['venue', 'dish', 'menu', 'order_type', 'cost_pct', 'target_pct', 'limit_pct', 'band_words'],
    money: ['cost_pct'],
    needs: ['costing'],
    money_needs: ['costing'],
  },
  variance_over_band: {
    label: 'A stock period closes with its variance over the band',
    conditions: {
      venue_band:       { type: 'yesno', label: 'Unexplained over the venue\'s band' },
      pounds_over:      { type: 'number', label: 'Unexplained loss over (£)', money: true },
      flagged_at_least: { type: 'number', label: 'Flagged items at least' },
      // One item (inventory.rule-triggers-items): flagged by the item rule, or, with an amount, its own loss over it.
      item:             { type: 'text', label: 'One item: its name has' },
    },
    fields: ['venue', 'period', 'flagged', 'unexplained', 'unexplained_pts', 'band_pts', 'top_item', 'item', 'item_unexplained'],
    money: ['unexplained', 'unexplained_pts', 'item_unexplained'],
    needs: ['stock'],
    money_needs: ['costing', 'pos_reports'],
  },
  waste_logged: {
    label: 'Waste is logged',
    conditions: {
      over:   { type: 'number', label: 'Worth over (£)', money: true },
      reason: { type: 'text', label: 'Reason has' },
      what:   { type: 'text', label: 'What was wasted has' },
      // One item in it (inventory.rule-triggers-items): the chicken in a wasted curry; `over` is then that item's worth.
      item:   { type: 'text', label: 'One item in it: its name has' },
      source: { type: 'choice', label: 'How it came', choices: WASTE_SOURCES, any: 'Logged or voided' },
    },
    fields: ['venue', 'what', 'quantity', 'reason', 'value', 'by', 'item', 'item_value', 'how'],
    money: ['value', 'item_value'],
    needs: ['stock'],
    money_needs: ['costing'],
  },
  // inventory.allergen-notices: a change (a supplier product, a recipe, a menu save, a new venue...)
  // opened a dish's allergen check again (allergensChanged() in services/allergenCheckSvc.js), once
  // per dish, venue and change.
  allergen_check_opened: {
    label: 'An allergen check opens again',
    conditions: {
      dish: { type: 'text', label: 'Dish name has' },
      menu: { type: 'text', label: 'Menu name has' },
    },
    fields: ['venue', 'dish', 'menu', 'change', 'differences'],
    needs: ['recipes'],
  },
}
export const TRIGGER_KEYS = Object.keys(TRIGGERS)

export const RULE_ACTIONS = {
  add_hs_action: {
    label: 'Add an H&S action',
    venue: 'venue_id',
    fields: {
      task:        { label: 'Task', max: 300, required: true },
      details:     { label: 'Details', max: 1000 },
      priority:    { label: 'Priority', choices: ['low', 'medium', 'high', 'critical'] },
      assigned_to: { label: 'For', max: 200 },
    },
  },
  send_notice: {
    label: 'Send a notice to people\'s phones',
    venue: 'venue',
    fields: {
      to:    { label: 'To', max: 100, required: true },
      title: { label: 'Title', max: 100, required: true },
      text:  { label: 'Text', max: 300 },
    },
  },
}
export const RULE_ACTION_KEYS = Object.keys(RULE_ACTIONS)

export const NEVER_WORDS = 'money, pay, prices, allergens, deletions or anything about a person'
export const MAX_PER_DAY = 20
export const DEFAULT_PER_DAY = 5
const PLACEHOLDER = /\{([a-z_]+)\}/g

/** What is wrong with a rule's shape (trigger, conditions, action, input), or null. */
export function ruleProblem(rule) {
  if (!rule || typeof rule !== 'object') return 'No rule'
  const name = String(rule.name ?? '').trim()
  if (!name || name.length > 80) return 'A rule needs a short name'
  const t = TRIGGERS[rule.trigger]
  if (!t) return 'A rule starts from one of: ' + Object.values(TRIGGERS).map(x => x.label.replace(/^./, c => c.toLowerCase())).join('; ')
  const cond = rule.conditions || {}
  for (const [k, v] of Object.entries(cond)) {
    const c = t.conditions[k]
    if (!c) return '"' + k + '" isn\'t something to check when ' + t.label.replace(/^./, c => c.toLowerCase())
    if (c.type === 'number' && !Number.isFinite(v)) return c.label + ' is a number'
    if (c.type === 'yesno' && typeof v !== 'boolean') return c.label + ' is yes or no'
    if (c.type === 'text' && (typeof v !== 'string' || !v.trim() || v.length > 80)) return c.label + ' is a few words'
    if (c.type === 'choice' && !c.choices[v]) return c.label + ' is one of: ' + Object.values(c.choices).join(', ')
  }
  const a = RULE_ACTIONS[rule.action_tool]
  if (!a) {
    return 'A rule can only ' + Object.values(RULE_ACTIONS).map(x => x.label.replace(/^./, c => c.toLowerCase())).join(' or ') +
      ': never ' + NEVER_WORDS + '.'
  }
  const input = rule.action_input || {}
  for (const [k, v] of Object.entries(input)) {
    const f = a.fields[k]
    if (!f) return a.label + ' has no "' + k + '"'
    if (typeof v !== 'string' || v.length > (f.max || 100)) return a.label + ': ' + f.label + ' is text of up to ' + (f.max || 100) + ' characters'
    if (f.choices && !f.choices.includes(v)) return a.label + ': ' + f.label + ' is one of ' + f.choices.join(', ')
    for (const [, p] of v.matchAll(PLACEHOLDER)) {
      if (!t.fields.includes(p)) return a.label + ': {' + p + '} isn\'t known when ' + t.label.replace(/^./, c => c.toLowerCase()) + ' (use ' + t.fields.map(x => '{' + x + '}').join(', ') + ')'
    }
  }
  for (const [k, f] of Object.entries(a.fields)) {
    if (f.required && !String(input[k] ?? '').trim()) return a.label + ' needs its ' + f.label.replace(/^./, c => c.toLowerCase())
  }
  // A cost or a share of sales (phase 6b's triggers) never goes into an H&S action: everyone who
  // reads the action log would see it. A notice leaves it out for people who can't see it.
  if (t.money_needs && rule.action_tool !== 'send_notice' && usesMoney(rule)) {
    return a.label + ': its text is read by everyone who can see the action log, so it can\'t carry ' + t.money.map(x => '{' + x + '}').join(' or ') + '. Send a notice instead (it leaves the figure out for people who can\'t see it).'
  }
  const perDay = rule.per_day ?? DEFAULT_PER_DAY
  if (!Number.isInteger(perDay) || perDay < 1 || perDay > MAX_PER_DAY) return 'A rule runs 1 to ' + MAX_PER_DAY + ' times a day'
  return null
}

const lower = v => String(v ?? '').toLowerCase()

const biggest = list => [...(list || [])].sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0))[0] || null

/**
 * The item a rule about one item found in an event (variance_over_band,
 * waste_logged), the biggest of those its name fits: worth more than the
 * rule's amount when it has one, else flagged (variance) or there (waste).
 */
function itemHit(rule, event) {
  const c = rule.conditions || {}
  const over = rule.trigger === 'variance_over_band' ? c.pounds_over : c.over
  return biggest((event.items || []).filter(i => lower(i.name).includes(lower(c.item)) &&
    (over != null ? i.value != null && i.value > over : rule.trigger !== 'variance_over_band' || i.flagged)))
}

/** The event with the words that depend on the rule: item and its amount (the rule's own, else the biggest), how waste came. */
export function eventFor(rule, event) {
  if (rule?.trigger !== 'variance_over_band' && rule?.trigger !== 'waste_logged') return event
  const hit = rule.conditions?.item ? itemHit(rule, event) : biggest(event.items)
  const amount = hit?.words ?? ''
  return rule.trigger === 'waste_logged'
    ? { ...event, item: hit?.name ?? '', item_value: amount, how: (WASTE_SOURCES[event.source || 'logged'] || '').toLowerCase() }
    : { ...event, item: hit?.name ?? '', item_unexplained: amount }
}

/** Do the rule's conditions (and its venue, when it has one) hold for this event? */
export function matches(rule, event) {
  if (!rule || !event || rule.trigger !== event.trigger) return false
  if (rule.venue_id && rule.venue_id !== event.venue_id) return false
  const c = rule.conditions || {}
  switch (rule.trigger) {
    case 'fridge_reading':
      if (c.above != null && !(event.temperature > c.above)) return false
      if (c.below != null && !(event.temperature < c.below)) return false
      if (c.out_of_range != null && c.out_of_range !== !event.in_range) return false
      if (c.equipment && !lower(event.equipment).includes(lower(c.equipment))) return false
      return true
    case 'supplier_order':
      if (c.over != null && !(event.total > c.over)) return false
      if (c.supplier && !lower(event.supplier).includes(lower(c.supplier))) return false
      return true
    case 'task_late':
      if (c.area && event.area_key !== c.area) return false
      if (c.title && !lower(event.task).includes(lower(c.title))) return false
      return true
    case 'review_low':
      if (c.stars_at_most != null && !(event.stars != null && event.stars <= c.stars_at_most)) return false
      if (c.platform && !lower(event.platform).includes(lower(c.platform))) return false
      return true
    case 'dish_over_target': {
      // A crossing (newly over the target, or from it to over the limit) is for every rule; a
      // rise within the same band (kind 'rose') only for a rule with a percentage of its own.
      // Such a rule fires when its conditions hold now and didn't at the last look (prev_band,
      // prev_cost_pct; none for a dish newly over): "over 33%" tells as the dish passes 33%,
      // whether that is the step that took it over the target or a rise after it.
      const holds = (p, band) => (c.over == null || (p != null && p > c.over)) && (c.limit == null || c.limit === (band === 'over'))
      if (!holds(event.cost_pct, event.band)) return false
      if (c.over != null) {
        if (event.prev_band && holds(event.prev_cost_pct, event.prev_band)) return false
      } else if (event.kind === 'rose') return false
      if (c.dish && !lower(event.dish).includes(lower(c.dish))) return false
      if (c.menu && !lower(event.menu).includes(lower(c.menu))) return false
      return true
    }
    case 'variance_over_band':
      if (c.item) {
        if (c.venue_band != null && c.venue_band !== !!event.over_band) return false
        if (c.flagged_at_least != null && !(event.flagged >= c.flagged_at_least)) return false
        return !!itemHit(rule, event)
      }
      // Without an item of its own: only a period over the band or with flagged items.
      if (event.over === false) return false
      if (c.venue_band != null && c.venue_band !== !!event.over_band) return false
      if (c.pounds_over != null && !(event.unexplained_value != null && event.unexplained_value > c.pounds_over)) return false
      if (c.flagged_at_least != null && !(event.flagged >= c.flagged_at_least)) return false
      return true
    case 'allergen_check_opened':
      if (c.dish && !lower(event.dish).includes(lower(c.dish))) return false
      if (c.menu && !lower(event.menu).includes(lower(c.menu))) return false
      return true
    case 'waste_logged': {
      const source = event.source || 'logged'
      if (c.source ? c.source !== source : source === 'undone' || source === 'reversed') return false
      if (c.item && !itemHit(rule, event)) return false
      if (!c.item && c.over != null && !(event.value_num != null && event.value_num > c.over)) return false
      if (c.reason && !lower(event.reason).includes(lower(c.reason))) return false
      if (c.what && !lower(event.what).includes(lower(c.what))) return false
      return true
    }
    default:
      return false
  }
}

export const MONEY_HIDDEN = '(amount not shown)'
const moneyOf = rule => TRIGGERS[rule?.trigger]?.money || []

/** Does the action's text carry a price (a money field such as {total})? */
export function usesMoney(rule) {
  const money = moneyOf(rule)
  return Object.values(rule?.action_input || {}).some(v => [...String(v).matchAll(PLACEHOLDER)].some(([, p]) => money.includes(p)))
}

// The modules' names in a refusal (the triggers' needs and money_needs).
export const MODULE_WORDS = { stock: 'Stock', costing: 'Costing', pos_reports: 'Till reports' }

/**
 * The modules a person needs view on to make (or change) this rule: its
 * trigger's `needs`, and its `money_needs` when the rule's text carries a
 * money field or a condition is on one (waste worth over £50). Empty for the
 * first four triggers (as before phase 6b). The API checks them (checkRule()).
 */
export function ruleNeeds(rule) {
  const t = TRIGGERS[rule?.trigger]
  if (!t) return []
  const moneyCond = Object.keys(rule?.conditions || {}).some(k => t.conditions[k]?.money)
  return [...new Set([...(t.needs || []), ...((usesMoney(rule) || moneyCond) ? (t.money_needs || []) : [])])]
}

/**
 * The action's input for this event: {field} filled from the event, the event's venue added.
 * prices: false fills a money field with MONEY_HIDDEN (and drops the currency sign before it),
 * for people who can't see purchasing prices.
 */
export function fillInput(rule, given, { prices = true } = {}) {
  const event = eventFor(rule, given)
  const a = RULE_ACTIONS[rule.action_tool]
  const money = moneyOf(rule)
  const out = {}
  for (const [k, v] of Object.entries(rule.action_input || {})) {
    const f = a.fields[k]
    out[k] = String(v)
      .replace(/([£$€]\s*)?\{([a-z_]+)\}(%)?/g, (all, sign, p, pc) => (!prices && money.includes(p) ? MONEY_HIDDEN : (sign || '') + '{' + p + '}' + (pc || '')))
      .replace(PLACEHOLDER, (_, p) => (event[p] == null ? '' : String(event[p]))).slice(0, f?.max || 100)
  }
  if (a.venue === 'venue_id') out.venue_id = event.venue_id
  else if (a.venue === 'venue') out.venue = event.venue_id
  return out
}

/** The parts of a rule a person may change in place: all but who it runs as, its sentence and its runs. */
export function editableRule(rule) {
  return {
    name: rule.name, trigger: rule.trigger, conditions: { ...(rule.conditions || {}) }, venue_id: rule.venue_id ?? null,
    action_tool: rule.action_tool, action_input: { ...(rule.action_input || {}) }, per_day: rule.per_day ?? DEFAULT_PER_DAY,
  }
}

const num = v => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100))

/** A condition's label as this rule reads it: with an item named, an amount is that item's own. */
export function conditionLabel(rule, key) {
  const d = TRIGGERS[rule?.trigger]?.conditions[key]
  return d ? (d.money && rule.conditions?.item ? 'That item\'s: ' + d.label.replace(/^./, c => c.toLowerCase()) : d.label) : key
}

/** When a rule runs, in words after "When": a rule on one item hears of any period closing, over the band or not. */
export function triggerWords(rule) {
  if (rule?.trigger === 'variance_over_band' && rule.conditions?.item) return 'a stock period closes'
  const t = TRIGGERS[rule?.trigger]
  return t ? t.label.replace(/^./, c => c.toLowerCase()) : String(rule?.trigger ?? '')
}

/** The rule in words: [when, if..., then, at most]. */
export function ruleLines(rule, { venueName = null } = {}) {
  const t = TRIGGERS[rule.trigger]
  const a = RULE_ACTIONS[rule.action_tool]
  const c = rule.conditions || {}
  const ifs = Object.entries(c).map(([k, v]) => {
    const d = t?.conditions[k]
    if (!d) return k
    if (d.type === 'yesno') return d.label.replace(/^./, c => c.toLowerCase()) + ': ' + (v ? 'yes' : 'no')
    if (d.type === 'choice') return d.label.replace(/^./, c => c.toLowerCase()) + ': ' + (d.choices[v] || v)
    return conditionLabel(rule, k).replace(/^./, c => c.toLowerCase()) + ' ' + (d.type === 'number' ? num(v) : '"' + v + '"')
  })
  const what = Object.entries(rule.action_input || {}).map(([k, v]) => (a?.fields[k]?.label || k) + ': ' + v)
  return [
    'When ' + triggerWords(rule) + (venueName ? ' at ' + venueName : rule.venue_id ? '' : ' at any venue'),
    ...ifs.map(x => 'If ' + x),
    'Then: ' + (a ? a.label.replace(/^./, c => c.toLowerCase()) : rule.action_tool) + (what.length ? ' (' + what.join('; ') + ')' : ''),
    'At most ' + (rule.per_day ?? DEFAULT_PER_DAY) + ' times a day',
  ]
}
