// Look mode of the kitchen test bench (?kitchen_test=<token>&look=1, KDS
// designer K2): the kitchen screen designer's preview in Store tech
// (admin/src/pages/KitchenDesigner.jsx) frames this page. One kitchen screen,
// no toolbar and no order controls, silent, scaled to fit, drawing the
// designer's draft on three sample orders sent once at the start.
//
// Messages (postMessage, as the kiosk designer's preview):
//   to the designer  { type: 'kds.ready', venue: { id, name },
//                      screens: [{ id, name, kds_design_id }],
//                      stations: [{ id, name, kind }],
//                      notice: null | 'no_stations' | 'no_dishes' }
//                    posted to window.parent with '*': names only, no token
//   from it          { type: 'kds.look', name, look, try, view }
//                    try: { screen_id } (one of the venue's screens) or
//                    { size, station_id } (a station's screen at a size);
//                    view: 'tickets' | 'on_order'. Only window.parent is
//                    listened to: the page can be framed only by the
//                    platform's own hosts (posSite.js framedPreview()).
// The draft is cleaned (normaliseKitchenLook()), its sections turned into
// this venue's ids (screenLook()) and handed to bench.setLook(): the frame
// pulls its config again and draws it. The screen link is the bench's own
// (useBenchLink() in Bench.jsx, passed in as useLink).

import { useEffect, useMemo, useRef, useState } from 'react'
import { createBench, benchScreens } from '@shared/pos/kitchenBench.js'
import { BUMP_KINDS, nodeState } from '@shared/pos/kitchen.js'
import { isCombo } from '@shared/combos.js'
import { ulid } from '@shared/pos/ids.js'
import { normaliseKitchenLook, screenLook } from '@shared/pos/kitchenLook.js'

const MIN = 60000
// The preview's own name for its taps (the bench's activity log).
const PREVIEW = { id: 'preview', name: 'Preview', settings: {} }

const NO_STATIONS = 'This venue has no kitchen stations, so there is nothing to preview. Pick another venue, or add stations in Store tech, Kitchen screens.'
const NO_DISHES = 'This venue\'s live menu has no dishes to show.'

/**
 * The three sample orders, each sent with the bench's clock set back (clock.back
 * in ms) so their timers read late, amber and new; the clock runs again after.
 * Each step is left out when the venue lacks what it needs (courses, tables,
 * order types, a meal deal). Returns null, or 'no_dishes'.
 *   1. Dine-in, 14 minutes old: a table of 4, a peanut allergy, a note, three
 *      dishes over two courses (the second held), the first with an option
 *      taken off and one added, its own allergy (sesame) and seat 2; then its
 *      last fired dish voided.
 *   2. GloriaFood, 9 minutes old: a delivery type, a name, a promised time and
 *      an option (the source chip and "for 18:30").
 *   3. A meal deal at the counter (two dishes when there is none), now, made a
 *      rush; then order 1's first dish remade.
 */
function sendSample(bench, data, clock) {
  const items = Object.values(data.items || {})
  if (!items.length) return 'no_dishes'
  const plain = items.filter(it => !isCombo(it))
  const dishes = plain.length ? plain : items
  const types = data.order_types || []
  const typeLike = re => types.find(t => re.test(t.name || ''))
  const nowIso = () => new Date(Date.now() - clock.back).toISOString()
  const event = (type, payload) => ({ id: ulid(), type, payload, client_at: nowIso() })
  try {
    // 1. Dine-in, late.
    clock.back = 14 * MIN
    const sortOf = id => (data.courses || []).find(c => c.id === id)?.sort_order ?? 0
    const courseIds = [...new Set(dishes.map(d => d.course_id).filter(Boolean))].sort((a, b) => sortOf(a) - sortOf(b))
    let picked
    let hold = false
    if (courseIds.length >= 2) {
      const first = dishes.filter(d => d.course_id === courseIds[0])
      const later = dishes.filter(d => d.course_id === courseIds[1])
      picked = [first[0], first[1] || dishes.find(d => !d.course_id) || null, later[0]].filter(Boolean)
      hold = true
    } else {
      picked = dishes.slice(0, 3)
    }
    const one = bench.sendOrder({
      source: 'till',
      order_type_id: (typeLike(/eat|dine|table/i) || types[0])?.id || null,
      table_id: data.tables?.[0]?.id || null,
      covers: 4,
      allergy: { allergens: [{ code: 'peanuts', name: 'Peanuts' }], diets: [], note: null },
      note: 'Birthday: candle with dessert',
      hold_courses: hold,
      lines: picked.map((d, i) => (i === 0
        ? { item_id: d.id, qty: 1, modifiers: [{ label: 'Onion', prefix: 'no' }, { label: 'Cheese' }], allergies: ['Sesame'], seat: 2 }
        : { item_id: d.id, qty: i === 1 ? 2 : 1 })),
    })
    if (!one.ok) return /dish/i.test(one.error || '') ? 'no_dishes' : null
    // Its last fired dish voided (never the first, which carries the options and allergy).
    const fired = (bench.state.checks[one.id]?.lines || []).filter(l => !l.held)
    if (fired.length > 1) bench.voidItem(one.id, fired.at(-1).id)

    // 2. GloriaFood, amber.
    clock.back = 9 * MIN
    bench.sendOrder({
      source: 'gloriafood',
      order_type_id: (typeLike(/deliver/i) || types[1] || types[0])?.id || null,
      name: 'Sam Taylor',
      promised_at: new Date(Date.now() - clock.back + 20 * MIN).toISOString(),
      lines: [{ item_id: (dishes[3] || dishes[0]).id, qty: 1, modifiers: [{ label: 'Extra sauce' }] }],
    })

    // 3. A meal deal, new, made a rush; order 1's first dish remade.
    clock.back = 0
    const deal = items.find(isCombo)
    const three = bench.sendOrder({
      source: 'till',
      order_type_id: (typeLike(/take|counter|collect/i) || types[0])?.id || null,
      lines: deal ? [{ item_id: deal.id, qty: 1 }] : dishes.slice(0, 2).map(d => ({ item_id: d.id, qty: 1 })),
    })
    if (three.ok) bench.submit(PREVIEW, [event('kitchen.priority', { order_id: three.id, on: true })])
    const order = bench.state.orders[one.id]
    const dish = order?.items?.find(i => !i.voided_at && i.route)
    if (dish) {
      const cfg = bench.cfg()
      const at = Object.keys(dish.route).find(sid => BUMP_KINDS.includes(cfg.stations[sid]?.kind) && nodeState(dish, sid, cfg, nowIso()) === 'active')
      if (at) bench.submit(PREVIEW, [event('kitchen.remake', { order_id: one.id, station_id: at, item_id: dish.id, reason: 'Dropped' })])
    }
    return null
  } finally {
    clock.back = 0
  }
}

function Note({ children }) {
  return (
    <div className="h-full flex items-center justify-center p-6 bg-black">
      <div className="max-w-md text-center text-white/80 text-lg" data-testid="bench-look-note">{children}</div>
    </div>
  )
}

export default function BenchLook({ data, token, sizes, useLink }) {
  const framed = window.parent !== window
  const hasStations = (data.stations || []).some(s => BUMP_KINDS.includes(s.kind))
  // The bench and its samples, sent before any frame is on the page (the
  // screen takes its clock from the sync's server_time).
  const { bench, notice } = useMemo(() => {
    const clock = { back: 0 }
    const b = createBench(data, { now: () => new Date(Date.now() - clock.back).toISOString() })
    return { bench: b, notice: hasStations ? sendSample(b, data, clock) : 'no_stations' }
  }, [data, hasStations])

  // The designer's latest message.
  const [msg, setMsg] = useState(null)
  useEffect(() => {
    function onMessage(e) {
      if (!framed || e.source !== window.parent) return
      const m = e.data
      if (!m || typeof m !== 'object' || m.type !== 'kds.look' || !m.look || typeof m.look !== 'object') return
      const t = m.try && typeof m.try === 'object' ? m.try : {}
      setMsg({
        name: String(m.name || '').slice(0, 60),
        look: m.look,
        try: { screen_id: t.screen_id || null, station_id: t.station_id || null, size: t.size || null },
        view: m.view === 'on_order' ? 'on_order' : 'tickets',
      })
    }
    window.addEventListener('message', onMessage)
    // Ready: the designer answers with the draft.
    if (framed) {
      window.parent.postMessage({
        type: 'kds.ready',
        venue: { id: data.venue.id, name: data.venue.name },
        screens: (data.screens || []).map(s => ({ id: s.id, name: s.name, kds_design_id: s.settings?.kds_design_id || null })),
        stations: (data.stations || []).filter(s => BUMP_KINDS.includes(s.kind)).map(s => ({ id: s.id, name: s.name, kind: s.kind })),
        notice,
      }, '*')
    }
    return () => window.removeEventListener('message', onMessage)
  }, [data, framed, notice])

  useEffect(() => { document.title = 'Kitchen screen preview' }, [])

  // The screen in the frame: one of the venue's screens, or a station's at a size.
  const t = msg?.try || {}
  const target = useMemo(() => {
    const own = (data.screens || []).find(s => s.id === t.screen_id)
    if (own) return { screen: { ...own, settings: own.settings || {} }, size: sizes[0] }
    const perStation = benchScreens(data, 'stations')
    const screen = perStation.find(s => s.id === t.station_id) || perStation[0] || null
    return { screen, size: sizes.find(z => z.key === t.size) || sizes[0] }
  }, [data, sizes, t.screen_id, t.station_id, t.size])
  const view = msg?.view || 'tickets'
  const screen = useMemo(() => (target.screen
    ? { ...target.screen, settings: { ...target.screen.settings, view } }
    : null), [target.screen, view])
  const screens = useMemo(() => (screen ? [screen] : []), [screen])
  const { broadcast } = useLink(bench, data, { screens })

  // The draft on the screen: every message (a change of the draft, the
  // screen or the view) is a new look stamp, so the frame pulls its config.
  useEffect(() => {
    if (!msg) return
    bench.setLook({ id: 'draft', name: msg.name || 'Draft', look: screenLook(normaliseKitchenLook(msg.look), data.sections || []) })
    broadcast({ type: 'pos.config' })
  }, [msg, bench, data, broadcast])

  // Scaled to fit the page.
  const box = useRef(null)
  const [room, setRoom] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const fit = () => setRoom({ w: el.clientWidth, h: el.clientHeight })
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [notice])

  if (notice === 'no_stations') return <Note>{NO_STATIONS}</Note>
  // Framed: the frame goes on once the designer has sent its draft.
  const show = screen && (msg || !framed)
  const { w, h } = target.size
  const scale = room.w && room.h ? Math.min(room.w / w, room.h / h) : 0
  return (
    <div className="h-full flex flex-col bg-black" data-testid="bench-look">
      {notice === 'no_dishes' && (
        <div className="shrink-0 px-4 py-2 bg-amber-400 text-black font-semibold text-center" data-testid="bench-look-no-dishes">{NO_DISHES}</div>
      )}
      <div ref={box} className="flex-1 min-h-0 relative overflow-hidden">
        {show && scale > 0 && (
          <iframe
            key={screen.id}
            title={screen.name}
            data-testid="bench-look-frame"
            src={'/?kitchen_test=' + encodeURIComponent(token) + '&screen=' + encodeURIComponent(screen.id) + '&look=1'}
            style={{
              width: w, height: h, border: 0, position: 'absolute',
              left: Math.max(0, (room.w - w * scale) / 2), top: Math.max(0, (room.h - h * scale) / 2),
              transform: `scale(${scale})`, transformOrigin: '0 0',
            }}
          />
        )}
      </div>
    </div>
  )
}
