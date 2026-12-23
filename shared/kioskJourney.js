// Kiosk journeys (migration 208): what a guest did at a self-order kiosk,
// recorded as it happened (pos/src/kiosk/journey.js), summed up when it
// reaches the API, reported on Store tech > Kiosk analytics and played back
// on the kiosk mock-up (the kiosk app in replay mode).
//
// A session is one guest's visit: from the first touch (or the order
// starting) until the kiosk is back on its start screen for the next guest.
// Its events, in order, each with t = ms since the session started:
//
//   v       { p: { key: value }, d: [keys] }   what the kiosk shows changed (d: keys gone)
//   tap     { x, y, el, id, ref, hit }         a touch, in the screen's CSS px; el is what was
//                                              touched in words, id its test id, ref the dish /
//                                              section / tag / language it is for; hit 0 = on
//                                              nothing that answers, 2 = on a button that is off
//   swipe   { x, y, x2, y2, ms, el, id }       a drag across the screen
//   scroll  { s, y, x }                        a scrolling box moved (s: its place in the kiosk)
//   vp      { w, h, b, p, z }                  the screen's size as the kiosk is laid out (also the
//                                              first event's), the kiosk's box in it, the screen's
//                                              own size in real pixels [w, h] and the zoom the
//                                              kiosk is shown at (1 = none)
//   end     { why }                            the visit ended: done | guest | timeout | left |
//                                              interrupted | preview
//
// The first v holds the whole view. The view is flat: screen, section,
// orderType, lang, reach, prefs, basket, builder, details (name and tent as
// lengths only), detailStep, method, result, error, toast, link, value (the
// basket's total, pence), and 'ui:<key>' for what a screen keeps to itself
// (a dish being built, a combo's page, a sheet that is open, the "Are you
// still there?" countdown); and what of the menu this guest had: menus (the
// menus on at the time, null = every menu) and off (dishes sold out). Nothing a guest types is recorded, only how long
// it is; taps on the keyboard are recorded at the keyboard's middle.
//
// Everything here is plain functions on that data: the kiosk records it,
// the API sums it up with summariseJourney(), the admin lists the steps
// with journeySteps() and plays it back with frameAt().

export const JOURNEY_EVENT_KINDS = ['v', 'tap', 'swipe', 'scroll', 'vp', 'end']
export const END_REASONS = ['done', 'guest', 'timeout', 'left', 'interrupted', 'preview']

// What happened in the end. An order placed always counts as ordered.
export const OUTCOMES = ['ordered', 'started_again', 'timed_out', 'left', 'interrupted']
export const OUTCOME_LABELS = {
  ordered: 'Ordered',
  started_again: 'Started again',
  timed_out: 'Timed out',
  left: 'Walked away',
  interrupted: 'Cut short',
}
const OUTCOME_OF_END = { done: 'left', guest: 'started_again', timeout: 'timed_out', left: 'left', interrupted: 'interrupted', preview: 'interrupted' }

// How far a guest got, in order.
export const STAGES = ['start', 'menu', 'item', 'added', 'basket', 'details', 'pay', 'ordered']
export const STAGE_LABELS = {
  start: 'Touched the screen',
  menu: 'Opened the menu',
  item: 'Opened a dish',
  added: 'Added to the order',
  basket: 'Looked at the order',
  details: 'Name or number',
  pay: 'Paying',
  ordered: 'Ordered',
}

export const SCREEN_LABELS = {
  start: 'Start screen',
  menu: 'Menu',
  basket: 'Your order',
  details: 'Name or number',
  pay: 'How to pay',
  card: 'Card machine',
  voucher: 'Gift voucher',
  placing: 'Sending the order',
  done: 'Order number',
  failed: 'Order didn\'t go through',
  allergens: 'Allergens',
  dish: 'A dish (choosing)',
}

// What a visit's summary counts as changes of mind (summary.cancels).
export const CANCEL_KEYS = ['started_again', 'timed_out', 'left_items', 'removed', 'card_declined', 'card_unavailable', 'idle_asked', 'idle_answered', 'restart_asked', 'kept_ordering']

const SECTION_PAGES = { home: 'Home page', tiles: 'Section tiles' }

// A tap followed this soon by a change on screen is what caused it (one step).
const TAP_JOIN_MS = 700

/** The view with one v event's changes made. */
export function applyPatch(view, ev) {
  const next = { ...view }
  if (ev?.p) for (const [k, v] of Object.entries(ev.p)) next[k] = v
  if (Array.isArray(ev?.d)) for (const k of ev.d) delete next[k]
  return next
}

/** The changes from one view to the next as a v event's body ({ p, d }), or null when nothing changed. */
export function diffView(prev, next) {
  const p = {}
  const d = []
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) continue
    if (!(k in prev) || JSON.stringify(prev[k]) !== JSON.stringify(v)) p[k] = v
  }
  for (const k of Object.keys(prev)) if (!(k in next) || next[k] === undefined) d.push(k)
  if (!Object.keys(p).length && !d.length) return null
  return d.length ? { p, d } : { p }
}

/**
 * What the kiosk showed at time t (ms into the session): { view, scroll
 * (place -> { x, y }), vp ({ w, h, and when recorded b: the kiosk's box
 * [x, y, w, h], p: the screen's real pixels, z: the zoom }), taps (touches in the last `window` ms,
 * with age), v (how many view changes so far: a new number means the view
 * changed) }.
 */
export function frameAt(events, t, { window: win = 900 } = {}) {
  let view = {}
  let v = 0
  let vp = null
  const taps = []
  for (const ev of events || []) {
    if (ev.t > t) break
    if (ev.k === 'v') { view = applyPatch(view, ev); v++ }
    else if (ev.k === 'vp') { const { t: at, k, ...size } = ev; vp = size }
    else if ((ev.k === 'tap' || ev.k === 'swipe') && t - ev.t <= win) taps.push({ ...ev, age: t - ev.t })
  }
  // A screen change starts its boxes at the top: older scrolls on boxes the
  // new screen also has would be wrong, so only scrolls since the last
  // screen (or dish) change count.
  return { view, scroll: scrollSince(events, t), vp, taps, v }
}

function scrollSince(events, t) {
  let from = 0
  let screen
  let builder
  for (let i = 0; i < (events || []).length; i++) {
    const ev = events[i]
    if (ev.t > t) break
    if (ev.k !== 'v' || !ev.p) continue
    const s = 'screen' in ev.p ? ev.p.screen : screen
    const b = 'builder' in ev.p ? builderKey(ev.p.builder) : builder
    if (i > 0 && (s !== screen || b !== builder)) from = i
    screen = s
    builder = b
  }
  const scroll = {}
  for (let i = from; i < (events || []).length; i++) {
    const ev = events[i]
    if (ev.t > t) break
    if (ev.k === 'scroll') scroll[ev.s] = { x: ev.x || 0, y: ev.y || 0 }
  }
  return scroll
}

const builderKey = b => (b ? b.key || b.item_id : null)

// The screen a guest is on, a dish being built counting as its own ('dish').
const screenOf = view => (view.builder && view.screen && view.screen !== 'start' ? 'dish' : view.screen || null)

/**
 * The device's screen in its own pixels (p), turned the way the page is, and
 * the zoom the kiosk is really shown at (z, 1 = none). w: the browser's window;
 * kiosk: the zoom the kiosk put on the page (pos/src/kiosk/viewport.js
 * kioskZoomNow(): { zoom, by: 'tag' | 'css' | null }). A computer's browser can
 * have a zoom of its own beside it (Ctrl and +): that one shows as a page wider
 * or narrower than its window and is inside devicePixelRatio, so it is taken
 * out of the pixels and counts in z. A tablet's zoom ('tag') makes the page
 * wider than the window too, but isn't in devicePixelRatio, and a CSS zoom is
 * in neither, so nothing is counted twice.
 */
export function screenFacts(w, kiosk = null) {
  const scale = Number(w.visualViewport?.scale) || 1
  // The tag's zoom, also in the moment before the kiosk has seen the browser take it.
  const tag = kiosk?.by === 'tag' || (!kiosk?.by && scale !== 1)
  const zoom = kiosk?.by ? kiosk.zoom : scale
  const wide = w.outerWidth && w.innerWidth ? w.outerWidth / w.innerWidth : 1
  // A few pixels of window frame aren't a zoom.
  const browser = !tag && Math.abs(wide - 1) > 0.03 ? Math.round(wide * 100) / 100 : 1
  const dpr = (Number(w.devicePixelRatio) || 1) / browser
  const side = [w.screen?.width, w.screen?.height].map(n => Math.round((Number(n) || 0) * dpr))
  // Some tablets give their upright size both ways round.
  const p = (w.innerWidth > w.innerHeight) === (side[0] > side[1]) ? side : side.reverse()
  return { ...(p[0] && p[1] ? { p } : {}), z: Math.round(zoom * browser * 1000) / 1000 }
}

/** The session's length: its last event's time. */
export const journeyLength = events => (events?.length ? events[events.length - 1].t || 0 : 0)

/** How the session ended (an order placed is always 'ordered'). */
export function outcomeOf(events) {
  let ordered = false
  let why = null
  for (const ev of events || []) {
    if (ev.k === 'v' && ev.p?.result && ev.p.result.order_no != null) ordered = true
    if (ev.k === 'v' && ev.p?.result?.provisional && ev.p.result.pending) ordered = true
    if (ev.k === 'end') why = ev.why
  }
  if (ordered) return 'ordered'
  return OUTCOME_OF_END[why] || 'interrupted'
}

const nameOf = (names, id, fallback = 'a dish') => (id && names?.[id]) || fallback
const sectionName = (names, id) => SECTION_PAGES[id] || nameOf(names, id, 'a section')
const qtyText = (n, name) => (n > 1 ? n + ' x ' : '') + name

/**
 * A basket's entries by key: { key: { item_id, qty } }. The quantity is made a
 * whole number: what a kiosk sent is kept as it came, and the report's sums
 * (services/kioskVisitSql.js) can only add numbers up.
 */
function byKey(basket) {
  const m = new Map()
  for (const e of basket || []) m.set(e.key, { ...e, qty: Math.max(0, Math.min(999, Math.round(Number(e.qty) || 0))) })
  return m
}

/**
 * The visit as steps a person reads, in order: [{ t, dwell (ms until the
 * next step), kind, label, detail?, item_id?, tap? (the touch that caused
 * it), dead? }]. Kinds: screen, section, open, left, add, change, remove,
 * qty, lang, reach, prefs, idle, idle_answered, restart_ask, restart_kept,
 * card_declined, ordered, tap, typing, scroll, end.
 */
export function journeySteps(events, names = {}) {
  const steps = []
  let view = {}
  let pendingTap = null
  const push = (t, step, { join = false } = {}) => {
    // A touch just before a change on screen is that change's cause (a touch
    // on nothing that answers caused nothing, and scrolling isn't a change).
    if (join && pendingTap && t - pendingTap.t <= TAP_JOIN_MS) {
      step.tap = pendingTap
      const i = steps.indexOf(pendingTap.step)
      if (i >= 0) steps.splice(i, 1)
      pendingTap = null
    }
    steps.push({ t, ...step })
    return steps[steps.length - 1]
  }
  for (const ev of events || []) {
    if (ev.k === 'v') {
      const prev = view
      view = applyPatch(view, ev)
      for (const s of viewSteps(prev, view, ev.p || {}, names)) push(ev.t, s, { join: true })
      continue
    }
    if (ev.k === 'tap') {
      const last = steps[steps.length - 1]
      if (ev.el === 'keyboard') {
        if (last?.kind === 'typing' && !last.closed) { last.count++; continue }
        push(ev.t, { kind: 'typing', label: 'Typed on the keyboard', count: 1 })
        continue
      }
      const label = ev.hit === 0 ? 'Touched nothing that answers' + (ev.el ? ' (' + ev.el + ')' : '')
        : ev.hit === 2 ? 'Touched ' + quote(ev.el) + ' (not available yet)' : 'Touched ' + quote(ev.el)
      const dead = ev.hit === 0 || ev.hit === 2
      const step = push(ev.t, { kind: 'tap', label, dead, tap: ev })
      pendingTap = dead ? null : { ...ev, step }
      continue
    }
    if (ev.k === 'swipe') {
      push(ev.t, { kind: 'swipe', label: 'Swiped' + (ev.el ? ' on ' + quote(ev.el) : '') })
      continue
    }
    if (ev.k === 'scroll') {
      const last = steps[steps.length - 1]
      if (last?.kind === 'scroll') continue
      push(ev.t, { kind: 'scroll', label: 'Scrolled' })
      continue
    }
    if (ev.k === 'end') push(ev.t, { kind: 'end', label: 'Ended: ' + (OUTCOME_LABELS[outcomeOf(events)] || 'ended').toLowerCase() })
  }
  for (let i = 0; i < steps.length; i++) {
    steps[i].dwell = (i + 1 < steps.length ? steps[i + 1].t : journeyLength(events)) - steps[i].t
    if (steps[i].kind === 'typing') steps[i].label = 'Typed on the keyboard (' + steps[i].count + (steps[i].count === 1 ? ' key)' : ' keys)')
  }
  return steps
}

const quote = s => (s ? '“' + String(s) + '”' : 'the screen')

function viewSteps(prev, view, changed, names) {
  const out = []
  if ('screen' in changed && prev.screen !== view.screen) {
    let label = SCREEN_LABELS[view.screen] || view.screen
    if (view.screen === 'done') label = 'Order number' + (view.result?.order_no != null ? ' ' + view.result.order_no : view.result?.provisional ? ' ' + view.result.provisional : '')
    if (view.screen === 'details') label = view.detailStep === 'tent' ? 'Tent or table number' : 'Name'
    out.push({ kind: 'screen', screen: view.screen, label })
  } else if ('detailStep' in changed && view.screen === 'details' && prev.detailStep !== view.detailStep) {
    out.push({ kind: 'screen', screen: 'details', label: view.detailStep === 'tent' ? 'Tent or table number' : 'Name' })
  }
  if ('section' in changed && view.section && prev.section !== view.section && view.screen === 'menu') {
    out.push({ kind: 'section', section: view.section, label: 'Opened ' + sectionName(names, view.section) })
  }
  if ('orderType' in changed && view.orderType && prev.orderType !== view.orderType) {
    out.push({ kind: 'type', label: 'Picked ' + nameOf(names, view.orderType, 'an order type') })
  }
  if ('lang' in changed && prev.lang !== undefined && prev.lang !== view.lang) {
    out.push({ kind: 'lang', label: 'Language: ' + (names?.['lang:' + view.lang] || view.lang) })
  }
  if ('reach' in changed && prev.reach !== undefined && !!prev.reach !== !!view.reach) {
    out.push({ kind: 'reach', label: view.reach ? 'Moved the screen down (reach)' : 'Moved the screen back up' })
  }
  if ('prefs' in changed && prev.prefs !== undefined) {
    const codes = [...(view.prefs?.avoid || []), ...(view.prefs?.diet || [])]
    out.push({ kind: 'prefs', label: codes.length ? 'Allergens and diets: ' + codes.map(c => names?.['tag:' + c] || c).join(', ') : 'Cleared allergens and diets' })
  }
  // The dish being built, and the order.
  const hadB = prev.builder || null
  const hasB = view.builder || null
  // Back on the start screen the order is cleared for the next guest: not removals.
  const reset = view.screen === 'start' && prev.screen && prev.screen !== 'start'
  const basketChanged = 'basket' in changed && prev.basket !== undefined && !reset
  const before = byKey(prev.basket)
  const after = byKey(view.basket)
  if (hasB && (!hadB || builderKey(hadB) !== builderKey(hasB))) {
    out.push({ kind: 'open', item_id: hasB.item_id, label: (hasB.key ? 'Changing ' : 'Opened ') + nameOf(names, hasB.item_id) })
  }
  if (basketChanged) {
    for (const [key, e] of after) {
      const was = before.get(key)
      if (!was) out.push({ kind: 'add', item_id: e.item_id, qty: e.qty, label: 'Added ' + qtyText(e.qty, nameOf(names, e.item_id)) })
      else if (JSON.stringify(was.selection || {}) !== JSON.stringify(e.selection || {})) out.push({ kind: 'change', item_id: e.item_id, label: 'Changed ' + nameOf(names, e.item_id) })
      else if (was.qty !== e.qty) {
        out.push({
          kind: e.qty > was.qty ? 'add' : 'qty', item_id: e.item_id, qty: e.qty - was.qty,
          label: e.qty > was.qty ? 'Added ' + qtyText(e.qty - was.qty, nameOf(names, e.item_id)) + ' (now ' + e.qty + ')' : 'Took off ' + qtyText(was.qty - e.qty, nameOf(names, e.item_id)) + ' (now ' + e.qty + ')',
        })
      }
    }
    for (const [key, e] of before) if (!after.has(key)) out.push({ kind: 'remove', item_id: e.item_id, qty: e.qty, label: 'Removed ' + qtyText(e.qty, nameOf(names, e.item_id)) })
  }
  if (hadB && (!hasB || builderKey(hadB) !== builderKey(hasB))) {
    // Closed without the order changing: left the dish without adding it.
    const added = basketChanged && out.some(s => ['add', 'change'].includes(s.kind) && s.item_id === hadB.item_id)
    if (!added && !reset) {
      out.push({ kind: 'left', item_id: hadB.item_id, label: 'Left ' + nameOf(names, hadB.item_id) + (hadB.key ? ' unchanged' : ' without adding it') })
    }
  }
  // What screens keep to themselves.
  if ('ui:idle' in changed || ('ui:idle' in prev && !('ui:idle' in view))) {
    const was = prev['ui:idle'] ?? null
    const now = view['ui:idle'] ?? null
    if (was == null && now != null) out.push({ kind: 'idle', label: 'Asked “Are you still there?”' })
    if (was != null && now == null && view.screen !== 'start') out.push({ kind: 'idle_answered', label: 'Answered “I\'m here”' })
  }
  if ('ui:restart.ask' in changed || ('ui:restart.ask' in prev && !('ui:restart.ask' in view))) {
    const was = !!prev['ui:restart.ask']
    const now = !!view['ui:restart.ask']
    if (!was && now) out.push({ kind: 'restart_ask', label: 'Asked to start again' })
    if (was && !now && view.screen !== 'start') out.push({ kind: 'restart_kept', label: 'Kept ordering' })
  }
  if ('ui:card' in changed && view['ui:card'] === 'declined' && prev['ui:card'] !== 'declined') {
    out.push({ kind: 'card_declined', label: 'Card declined' })
  }
  if ('ui:card' in changed && view['ui:card'] === 'unavailable' && prev['ui:card'] !== 'unavailable') {
    out.push({ kind: 'card_unavailable', label: 'Card machine not available' })
  }
  if ('result' in changed && view.result && !prev.result) {
    const r = view.result
    out.push({
      kind: 'ordered', label: r.pending ? 'Paid, order waiting to reach the till' : 'Order placed' + (r.order_no != null ? ' (' + r.order_no + ')' : ''),
      total: r.total ?? null,
    })
  }
  return out
}

/** An order's total as the report can add it up: whole pence, or null when it isn't any. */
const pence = v => (v != null && Number.isFinite(Number(v)) ? Math.max(0, Math.min(1e9, Math.round(Number(v)))) : null)

/**
 * One visit summed up (stored with the session, migration 208): outcome,
 * how far the guest got, where the time went and what they did.
 */
export function summariseJourney(events, { names = {} } = {}) {
  const evs = Array.isArray(events) ? events : []
  const length = journeyLength(evs)
  const screens = {}
  const sections = {}
  const items = {}
  const reached = new Set(['start'])
  const cancels = Object.fromEntries(CANCEL_KEYS.map(k => [k, 0]))
  let taps = 0
  let dead = 0
  let swipes = 0
  let scrolls = 0
  let view = {}
  let segStart = 0
  let segScreen = null
  let segSection = null
  let openItem = null
  let openAt = 0
  let firstAdd = null
  let orderedAt = null
  let order = null
  let lastScreen = null
  let lang = null
  let langs = new Set()
  let reach = false
  let allergens = false
  const item = id => (items[id] ||= { views: 0, view_ms: 0, adds: 0, qty: 0, removed: 0, left: 0 })
  const closeSegment = t => {
    if (segScreen) screens[segScreen] = (screens[segScreen] || 0) + Math.max(0, t - segStart)
    if (segScreen === 'menu' && segSection) sections[segSection] = (sections[segSection] || 0) + Math.max(0, t - segStart)
    segStart = t
  }
  for (const ev of evs) {
    if (ev.k === 'tap') { taps++; if (ev.hit === 0 || ev.hit === 2) dead++; continue }
    if (ev.k === 'swipe') { swipes++; continue }
    if (ev.k === 'scroll') { scrolls++; continue }
    if (ev.k === 'end') { if (ev.why === 'guest') cancels.started_again++; if (ev.why === 'timeout') cancels.timed_out++; continue }
    if (ev.k !== 'v') continue
    const prev = view
    view = applyPatch(view, ev)
    const ch = ev.p || {}
    // Time on each screen (and each section of the menu while no dish is open).
    const builderChange = builderKey(prev.builder) !== builderKey(view.builder)
    if (prev.screen !== view.screen || prev.section !== view.section || builderChange) {
      closeSegment(ev.t)
      segScreen = screenOf(view)
      segSection = view.section || null
    }
    if (view.screen && view.screen !== 'start') lastScreen = screenOf(view)
    if (view.lang && view.screen !== 'start') lang = view.lang
    if (view.screen === 'menu' || view.screen === 'allergens') reached.add('menu')
    if (['basket', 'details', 'pay', 'card', 'voucher', 'placing', 'done', 'failed'].includes(view.screen)) reached.add('basket')
    if (view.screen === 'details') reached.add('details')
    if (['pay', 'card', 'voucher', 'placing', 'done', 'failed'].includes(view.screen)) reached.add('pay')
    if (view.lang) langs.add(view.lang)
    if (view.reach) reach = true
    if ((view.prefs?.avoid?.length || 0) + (view.prefs?.diet?.length || 0) > 0) allergens = true
    // A dish opened, left or added.
    if (builderChange) {
      if (openItem) { item(openItem).view_ms += Math.max(0, ev.t - openAt); openItem = null }
      if (view.builder) {
        openItem = view.builder.item_id
        openAt = ev.t
        reached.add('item')
        item(openItem).views++
      }
    }
    const reset = view.screen === 'start' && prev.screen && prev.screen !== 'start'
    if ('basket' in ch && prev.basket !== undefined && !reset) {
      const before = byKey(prev.basket)
      const after = byKey(view.basket)
      for (const [key, e] of after) {
        const was = before.get(key)
        const more = was ? e.qty - was.qty : e.qty
        if (more > 0) {
          item(e.item_id).adds++
          item(e.item_id).qty += more
          reached.add('item'); reached.add('added')
          if (firstAdd == null) firstAdd = ev.t
        } else if (more < 0) { item(e.item_id).removed += -more; cancels.removed += -more }
      }
      for (const [key, e] of before) if (!after.has(key)) { item(e.item_id).removed += e.qty; cancels.removed += e.qty }
    }
    // Closed a new dish without the order changing: left it (not counted
    // when the kiosk went back to its start screen: that is the visit ending).
    if (builderChange && prev.builder && !prev.builder.key && !reset) {
      const changed = 'basket' in ch && JSON.stringify(prev.basket) !== JSON.stringify(view.basket)
      if (!changed) { item(prev.builder.item_id).left++; cancels.left_items++ }
    }
    if ('ui:idle' in ch && ch['ui:idle'] != null && prev['ui:idle'] == null) cancels.idle_asked++
    if (prev['ui:idle'] != null && view['ui:idle'] == null && view.screen !== 'start') cancels.idle_answered++
    if (ch['ui:restart.ask'] && !prev['ui:restart.ask']) cancels.restart_asked++
    if (prev['ui:restart.ask'] && !view['ui:restart.ask'] && view.screen !== 'start') cancels.kept_ordering++
    if (ch['ui:card'] === 'declined' && prev['ui:card'] !== 'declined') cancels.card_declined++
    if (ch['ui:card'] === 'unavailable' && prev['ui:card'] !== 'unavailable') cancels.card_unavailable++
    if (ch.result && !prev.result) {
      order = { order_no: ch.result.order_no ?? null, provisional: ch.result.provisional ?? null, pending: !!ch.result.pending, total: pence(ch.result.total), check_id: ch.result.check ?? null }
      orderedAt = ev.t
      reached.add('ordered')
    }
  }
  if (openItem) item(openItem).view_ms += Math.max(0, length - openAt)
  closeSegment(length)
  const outcome = outcomeOf(evs)
  const furthest = [...STAGES].reverse().find(s => reached.has(s)) || 'start'
  const itemsAdded = Object.values(items).reduce((n, x) => n + x.qty, 0)
  return {
    outcome,
    duration_ms: length,
    furthest,
    stages: STAGES.filter(s => reached.has(s)),
    last_screen: outcome === 'ordered' ? 'done' : lastScreen || 'start',
    screens,
    sections,
    items,
    items_added: itemsAdded,
    basket_value: outcome === 'ordered' ? order?.total ?? view.value ?? 0 : lastValue(evs),
    order,
    first_add_ms: firstAdd,
    order_ms: orderedAt,
    cancels,
    taps,
    dead_taps: dead,
    swipes,
    scrolls,
    // The one the guest ordered in: the start screen the kiosk goes back to at
    // the end is in the menu's own language again. A guest who never left the
    // start screen: the last they picked there.
    lang: lang || view.lang || null,
    langs: [...langs],
    reach,
    allergens,
    names: Object.keys(names || {}).length,
  }
}

// The basket's value just before the guest gave up (a restart empties it).
function lastValue(events) {
  let value = 0
  for (const ev of events) if (ev.k === 'v' && ev.p && 'value' in ev.p && ev.p.value > 0) value = ev.p.value
  return value
}

const avg = (sum, n) => (n ? Math.round(sum / n) : 0)
const byKeyOf = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Many visits added up: everything in the overview that is a plain sum.
 * rows, newest first: [{ summary, outcome, duration_ms, total_pence,
 * basket_value_pence, device_id, hour (0-23, the venue's time), names }].
 * The API adds up the same sums in the database (services/kioskVisitSql.js
 * overviewSums()), so a new figure goes into both, and
 * api/test/kiosk-analytics-sums.test.mjs holds them together. Only the keys
 * the lists above name are added up (SCREEN_LABELS, STAGES, CANCEL_KEYS): a new
 * screen of the kiosk's goes into SCREEN_LABELS.
 *   visits, duration_ms, order_ms + order_ms_n (visits that ordered), taps,
 *   dead_taps, reach, allergens, bounced, left_value + left_n (orders given up)
 *   outcomes, stages, last (where visits that didn't order ended), cancels,
 *   langs: { key: visits (cancels: times) }
 *   screens: { screen: { n, ms } }
 *   hours: { hour: { n, ordered, revenue } }
 *   devices: [{ device_id, n, ordered, revenue, duration_ms }]
 *   items: [{ id, name, sessions, views, view_ms, adds, qty, removed, left }]
 */
export function sumJourneys(rows) {
  const sums = {
    visits: 0, duration_ms: 0, order_ms: 0, order_ms_n: 0, taps: 0, dead_taps: 0, reach: 0, allergens: 0, bounced: 0, left_value: 0, left_n: 0,
    outcomes: {}, stages: {}, last: {}, cancels: {}, langs: {}, screens: {}, hours: {},
  }
  const devices = new Map()
  const items = new Map()
  const add = (map, key, n = 1) => { map[key] = (map[key] || 0) + n }
  for (const r of Array.isArray(rows) ? rows : []) {
    const s = r.summary || {}
    const outcome = r.outcome || s.outcome || 'interrupted'
    const isOrder = outcome === 'ordered'
    const total = (isOrder && (r.total_pence ?? s.order?.total)) || 0
    const ms = r.duration_ms ?? s.duration_ms ?? 0
    const stages = s.stages || ['start']
    sums.visits++
    sums.duration_ms += ms
    sums.taps += s.taps || 0
    sums.dead_taps += s.dead_taps || 0
    if (s.reach) sums.reach++
    if (s.allergens) sums.allergens++
    add(sums.outcomes, outcome)
    for (const st of stages) add(sums.stages, st)
    for (const l of s.langs || []) add(sums.langs, l)
    for (const [k, n] of Object.entries(s.cancels || {})) add(sums.cancels, k, n || 0)
    for (const [k, n] of Object.entries(s.screens || {})) {
      if (!(k in SCREEN_LABELS)) continue
      const x = (sums.screens[k] ||= { n: 0, ms: 0 })
      x.n++
      x.ms += n
    }
    if (isOrder) {
      if (s.order_ms != null) { sums.order_ms += s.order_ms; sums.order_ms_n++ }
    } else {
      const value = r.basket_value_pence ?? s.basket_value ?? 0
      if (value > 0) { sums.left_value += value; sums.left_n++ }
      if (!stages.includes('item')) sums.bounced++
      add(sums.last, s.last_screen || 'start')
    }
    if (r.hour != null) {
      const h = (sums.hours[r.hour] ||= { n: 0, ordered: 0, revenue: 0 })
      h.n++
      if (isOrder) { h.ordered++; h.revenue += total }
    }
    const id = r.device_id || null
    if (!devices.has(id)) devices.set(id, { device_id: id, n: 0, ordered: 0, revenue: 0, duration_ms: 0 })
    const d = devices.get(id)
    d.n++
    d.duration_ms += ms
    if (isOrder) { d.ordered++; d.revenue += total }
    for (const [key, x] of Object.entries(s.items || {})) {
      if (!items.has(key)) items.set(key, { id: key, name: null, sessions: 0, views: 0, view_ms: 0, adds: 0, qty: 0, removed: 0, left: 0 })
      const a = items.get(key)
      a.sessions++
      for (const f of ['views', 'view_ms', 'adds', 'qty', 'removed', 'left']) a[f] += x[f] || 0
      // The newest visit's name for it: a dish renamed since shows as it is called now.
      a.name ??= r.names?.[key] || null
    }
  }
  return { ...sums, devices: [...devices.values()], items: [...items.values()] }
}

/**
 * The figures the Kiosk analytics page shows, from the sums: shares,
 * averages, labels and the order of every list (a tie goes by its key, so
 * the same visits always read the same).
 */
export function overviewOf(sums) {
  const n = sums.visits
  const ordered = sums.outcomes.ordered || 0
  const revenue = sums.devices.reduce((t, d) => t + d.revenue, 0)
  return {
    sessions: n,
    ordered,
    conversion: n ? ordered / n : 0,
    revenue,
    avg_order: avg(revenue, ordered),
    avg_duration_ms: avg(sums.duration_ms, n),
    avg_order_ms: avg(sums.order_ms, sums.order_ms_n),
    abandoned: n - ordered,
    abandoned_value: sums.left_value,
    abandoned_with_basket: sums.left_n,
    bounced: sums.bounced,
    outcomes: Object.fromEntries(OUTCOMES.map(o => [o, sums.outcomes[o] || 0])),
    funnel: STAGES.map(st => ({ stage: st, label: STAGE_LABELS[st], sessions: sums.stages[st] || 0 })),
    gave_up: Object.entries(sums.last).map(([screen, count]) => ({ screen, label: SCREEN_LABELS[screen] || screen, count }))
      .sort((a, b) => b.count - a.count || byKeyOf(a.screen, b.screen)),
    screens: Object.entries(sums.screens).map(([screen, x]) => ({ screen, label: SCREEN_LABELS[screen] || screen, visits: x.n, avg_ms: avg(x.ms, x.n), total_ms: x.ms }))
      .sort((a, b) => b.total_ms - a.total_ms || byKeyOf(a.screen, b.screen)),
    items: sums.items.map(x => ({ ...x, avg_view_ms: avg(x.view_ms, x.views) }))
      .sort((a, b) => b.views - a.views || b.qty - a.qty || byKeyOf(a.id, b.id)),
    cancels: Object.fromEntries(CANCEL_KEYS.map(k => [k, sums.cancels[k] || 0])),
    by_hour: Array.from({ length: 24 }, (_, h) => ({ hour: h, sessions: sums.hours[h]?.n || 0, ordered: sums.hours[h]?.ordered || 0, revenue: sums.hours[h]?.revenue || 0 })),
    by_device: sums.devices.map(d => ({ device_id: d.device_id, sessions: d.n, ordered: d.ordered, revenue: d.revenue, duration_ms: d.duration_ms, avg_duration_ms: avg(d.duration_ms, d.n) }))
      .sort((a, b) => b.sessions - a.sessions || byKeyOf(a.device_id || '', b.device_id || '')),
    taps_per_session: n ? sums.taps / n : 0,
    dead_tap_share: sums.taps ? sums.dead_taps / sums.taps : 0,
    reach_sessions: sums.reach,
    allergen_sessions: sums.allergens,
    langs: Object.fromEntries(Object.entries(sums.langs).filter(([, c]) => c).sort((a, b) => b[1] - a[1] || byKeyOf(a[0], b[0]))),
  }
}

/** Visits (newest first, as sumJourneys() takes them) as the overview: the rule the database's sums are checked against. */
export const aggregateJourneys = rows => overviewOf(sumJourneys(rows))
