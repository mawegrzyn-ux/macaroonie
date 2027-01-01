// The kitchen screen (KDS, docs/POS.md section 9). A device paired as a
// kitchen screen in Store tech opens here instead of the till.
//
// Tickets in columns, oldest first (rush orders first), with a timer that
// turns amber at the station's target time and red when late. Tap a dish to
// mark it done, tap a ticket to pick it, BUMP to finish it here: the dishes
// go on to the next station in the kitchen flow (Prep 1 > Prep 2 > Expo 1),
// and the expo (READY) or a runner (DONE) finishes the whole order. A
// station that shows dishes before they arrive marks them with where they
// are now ("At Prep 1"). Bump bars and keyboards work too: 1-9 / 0 pick a
// ticket, Enter or Space bumps, arrows page, R brings the last ticket back,
// S shows what is on order, P makes a ticket a rush.
//
// With more than one kitchen flow (migration 177), the flow button at the
// right of the top bar shows the one in use and switches to another: dishes
// sent from then on follow it, dishes already sent keep their way. The
// switch is a tap like a bump (29 Nov 2026): with no connection it waits on
// the screen (WAITING on the button and in the panel, where it can be taken
// back) and is sent with the other taps; through the venue hub it counts at once.
//
// At the pass and runners a tapped dish is ticked off (the packing check):
// the ticket stays, its top turning CHECKED once every dish is ticked, until
// READY / DONE (or, with the station's bump_when_checked, the last tick bumps
// it). How a ticket looks comes from the screen's design (migration 355, the
// screen's own pick or the group's default, shared/pos/kitchenLook.js
// lookFor()): each state's colours (shared/pos/kitchenColours.js), dish names
// in their menu section's colour, the parts of the ticket it shows, course
// bands and the order type edge. The allergy lines are never hidden, faded or
// smaller than dish names, and come first in their block.

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft, ChevronRight, Check, RotateCcw, ListOrdered, Flame, Settings, Maximize, Minimize, Clock,
  Wifi, WifiOff, X, Utensils, AlertTriangle, Keyboard, Volume2, PackageCheck, Workflow, ChevronDown,
} from 'lucide-react'
import {
  stationTickets, recentBumps, laterOrders, onOrderCounts, stationStats, ageTone, clockSince, clockSecs,
  itemState, readyOrders, isOrderLevel, stationSettings, partRows,
} from '@shared/pos/kitchen.js'
import { orderInfo } from '@shared/orderInfo.js'
import { skipWords } from '@shared/pos/flowWords.js'
import { ticketColours, sectionColour, rowLook, ticketLook, orderTypeLook } from '@shared/pos/kitchenColours.js'
import { lookFor, courseBand } from '@shared/pos/kitchenLook.js'
import {
  useKitchen, useOrders, useCfg, bootKitchen, nowIso, myStations, currentStation, setPrefs, bump, recall, itemDone, itemChecked,
  remake, priority, collected, unlockAudio, chime, loadConfig, toast, activeFlow, switchFlow, disconnect, moveScreen, inBench, inLiveView, flowSwitchHere,
  pendingFlow, cancelFlowSwitch, flowNow,
} from './store.js'
import { whenSafeToReload, idleFor } from '../lib/appUpdate.js'
import { belongsHere } from '../lib/appHost.js'
import { MoveNotice } from '../components/MoveNotice.jsx'

const cx = (...p) => p.filter(Boolean).join(' ')

function useTick(ms) {
  const [, set] = useState(0)
  useEffect(() => { const t = setInterval(() => set(n => n + 1), ms); return () => clearInterval(t) }, [ms])
}

function useWidth() {
  const [w, setW] = useState(window.innerWidth)
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  return w
}

/** Keep the screen on while the kitchen screen is open. */
function useWakeLock(on = true) {
  useEffect(() => {
    if (!on) return undefined
    let lock = null
    const get = async () => { try { lock = await navigator.wakeLock?.request('screen') } catch { lock = null } }
    get()
    const onVis = () => { if (!document.hidden) get() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release() } catch { /* ignore */ } }
  }, [on])
}

// The screen's text size (device settings text_size). item: dish names, and the
// order's allergy line and note; mod: options, parts, a dish's note and
// allergies, the ticket top's second line and the small badges; info: the
// Waiting / At / From / Then lines, a step below mod.
const TEXT = {
  normal: { item: 'text-[15px]', mod: 'text-[13px]', head: 'text-[15px]', info: 'text-[11px]' },
  large:  { item: 'text-[18px]', mod: 'text-[16px]', head: 'text-[17px]', info: 'text-[13px]' },
  xl:     { item: 'text-[22px]', mod: 'text-[19px]', head: 'text-[20px]', info: 'text-[16px]' },
}

// Filters: all, one per order type (the tenant's own, migration 170), online
// (the website's and GloriaFood's, migration 178).
const isOnline = o => o.source === 'online' || o.source === 'gloriafood'
function filtersFor(types) {
  return [
    { key: 'all', label: 'All orders', test: () => true },
    ...(types || []).map(t => ({ key: t.id, label: t.name, test: o => o.type === t.id })),
    { key: 'online', label: 'Online', test: isOnline },
  ]
}
const SOURCE_NAMES = { online: 'Online', gloriafood: 'GloriaFood' }

/**
 * A ticket's title and number badge. The screen's Ticket title setting
 * (Store tech > Kitchen screens, device settings ticket_main) picks the
 * order number, tent, table or customer name (shared/orderInfo.js); 'auto'
 * (and an order without the one picked) is the table, the name, else where
 * it came from, with the order number in the badge.
 */
export function ticketTitle(o, main) {
  const auto = { text: o.table ? 'Tbl ' + o.table : o.tab || o.guest || SOURCE_NAMES[o.source] || 'Counter', badge: o.number || '' }
  if (!main || main === 'auto') return auto
  const info = orderInfo(o, { main })
  if (info.key !== main) return auto
  if (main === 'number') return { text: 'Order ' + info.value, badge: o.table ? 'Tbl ' + o.table : o.tent ? 'Tent ' + o.tent : '' }
  return { text: info.caption ? info.caption + ' ' + info.value : info.value, badge: o.number || '' }
}
const REMAKE_REASONS = ['Dropped', 'Wrong dish', 'Undercooked', 'Cold', 'Sent back', 'Other']

// bench: the kitchen test bench's link when this screen runs inside it
// (Bench.jsx): its orders come from the bench's pretend kitchen. The live
// kitchen view (Live.jsx) gives the same kind of link with the venue's real
// orders: view only until its Allow bumping switch is on (store.js asks the
// link at every tap), the kitchen flow never switched from there.
export default function KitchenApp({ device, bench = null }) {
  useEffect(() => { bootKitchen(device, bench) }, [device, bench])
  useWakeLock(!bench)
  // A new copy of the app (lib/appUpdate.js) goes in once nobody has touched
  // the screen for 30 seconds; taps not sent yet stay in the outbox.
  useEffect(() => (bench ? undefined : whenSafeToReload(() => idleFor(30000))), [bench])
  const s = useKitchen()
  useEffect(() => {
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])
  let body
  if (s.phase === 'loading') body = <div className="h-full bg-black" />
  else if (!s.config) body = <NoConfig />
  else if (!myStations(s).length) body = <NoStations />
  else body = <Kitchen />
  // Paired on the till's address before kitchen screens had their own (lib/appHost.js).
  if (!bench && s.device && !belongsHere(s.device.kind || 'kds')) {
    body = <div className="h-full flex flex-col"><MoveNotice kind="kds" onMove={moveScreen} /><div className="flex-1 min-h-0">{body}</div></div>
  }
  return <div className="h-full bg-black text-white select-none">{body}<Toasts /></div>
}

function NoConfig() {
  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <WifiOff className="mx-auto text-red-400" size={44} />
        <div className="text-2xl font-bold">Can't reach Macaroonie</div>
        <div className="text-white/70">This kitchen screen needs to download its setup once. Check the Wi-Fi.</div>
        <button className="h-14 px-6 rounded-xl bg-white text-black font-bold" onClick={loadConfig}>Try again</button>
      </div>
    </div>
  )
}

function NoStations() {
  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <Utensils className="mx-auto text-white/60" size={44} />
        <div className="text-2xl font-bold">No kitchen stations yet</div>
        <div className="text-white/70">In Macaroonie, open Store tech, then Kitchen screens, and add a station (Grill, Fryer, Pass...).</div>
        <button className="h-14 px-6 rounded-xl bg-white text-black font-bold" onClick={loadConfig}>Check again</button>
      </div>
    </div>
  )
}

function Toasts() {
  const { toasts } = useKitchen()
  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 space-y-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} role="status" className={cx('px-5 py-3 rounded-xl font-semibold shadow-lg', t.kind === 'bad' ? 'bg-red-600' : t.kind === 'ok' ? 'bg-green-700' : 'bg-zinc-800')}>{t.text}</div>
      ))}
    </div>
  )
}

// ── The kitchen ──────────────────────────────────────────────────

function Kitchen() {
  useTick(1000)
  const s = useKitchen()
  const orders = useOrders()
  const cfg = useCfg()
  const width = useWidth()
  const now = nowIso()
  const stations = myStations(s)
  const station = currentStation(s)
  const dev = s.config.device?.settings || {}
  const names = useMemo(() => Object.fromEntries((s.config.stations || []).map(x => [x.id, x.name])), [s.config.stations])
  const view = s.prefs.view || dev.view || 'tickets'
  const filterKey = s.prefs.filter || 'all'
  const text = TEXT[dev.text_size] || TEXT.normal
  const cols = Math.max(2, Math.min(10, dev.columns || Math.max(3, Math.floor(width / 230))))
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(null)
  const [panel, setPanel] = useState(null)   // 'recall' | 'sum' | 'later' | 'ready' | 'settings' | 'keys' | 'flow' | { remake }
  const [full, setFull] = useState(!!document.fullscreenElement)

  const all = useMemo(() => stationTickets(orders, station, now, cfg), [orders, station, now, cfg])
  const FILTERS = useMemo(() => filtersFor(s.config.order_types), [s.config.order_types])
  const filter = FILTERS.find(f => f.key === filterKey) || FILTERS[0]
  const tickets = all.filter(t => filter.test(t.order))
  const pages = Math.max(1, Math.ceil(tickets.length / cols))
  const pageNo = Math.min(page, pages - 1)
  const shown = tickets.slice(pageNo * cols, pageNo * cols + cols)
  const left = pageNo * cols
  const right = Math.max(0, tickets.length - left - shown.length)
  const sel = shown.find(t => t.order.id === selected) || shown[0] || null
  const later = laterOrders(orders, now)
  const flow = activeFlow(s)
  const waitingFlow = pendingFlow(s)
  const orderLevel = isOrderLevel(station)
  const ready = orderLevel ? readyOrders(orders, station, now) : []
  // The screen's design: each state's background and words, dish names by
  // section, the parts of a ticket shown (show), and course bands by course id.
  const design = useMemo(() => lookFor(s.config, dev), [s.config.looks, s.config.look_default, dev?.kds_design_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const look = useMemo(() => {
    const colours = design.look.colours
    const bands = design.look.course_bands
      ? Object.fromEntries((s.config.courses || []).map(c => [c.id, courseBand(c.colour)]).filter(([, b]) => b))
      : {}
    return { state: ticketColours(colours), nameOf: sectionId => sectionColour(colours, sectionId), show: design.look, bandOf: id => bands[id] || null }
  }, [design, s.config.courses])

  // The trading day starts at day_starts_at (04:00): the speed figures count from then.
  const dayFrom = useMemo(() => {
    const [h, m] = String(s.config.settings?.day_starts_at || '04:00').split(':').map(Number)
    const d = new Date(Date.parse(now))
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m)
    if (start > d) start.setDate(start.getDate() - 1)
    return start.toISOString()
  }, [s.config.settings?.day_starts_at, now.slice(0, 13)]) // eslint-disable-line react-hooks/exhaustive-deps
  const stats = stationStats(orders, station, dayFrom)

  useEffect(() => { if (page !== pageNo) setPage(pageNo) }, [page, pageNo])
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', f)
    return () => document.removeEventListener('fullscreenchange', f)
  }, [])

  const doBump = t => {
    const target = t || sel
    if (!target) return
    const r = bump(target.order.id, station.id)
    if (!r.ok) { toast(r.error, 'bad'); return }
    const idx = shown.indexOf(target)
    const next = shown[idx + 1] || shown[idx - 1]
    setSelected(next ? next.order.id : null)
  }
  const doRecallLast = () => {
    const last = recentBumps(orders, station, now, 1)[0]
    if (!last) { toast('Nothing to bring back'); return }
    const r = recall(last.order.id, station.id)
    if (!r.ok) toast(r.error, 'bad')
    else toast('Brought back ' + label(last.order), 'ok')
  }
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }

  // Bump bars and keyboards.
  const keyState = useRef({})
  keyState.current = { shown, sel, doBump, doRecallLast, pages, pageNo, panel, station }
  useEffect(() => {
    const onKey = e => {
      const k = keyState.current
      if (e.target.closest?.('input, textarea')) return
      if (k.panel && e.key === 'Escape') { setPanel(null); return }
      if (k.panel) return
      if (/^[0-9]$/.test(e.key)) {
        const i = e.key === '0' ? 9 : Number(e.key) - 1
        if (k.shown[i]) setSelected(k.shown[i].order.id)
      } else if (e.key === 'Enter' || e.key === ' ' || e.key.toLowerCase() === 'b') {
        e.preventDefault(); k.doBump()
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setPage(p => Math.min(k.pages - 1, p + 1))
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setPage(p => Math.max(0, p - 1))
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const i = k.shown.indexOf(k.sel) + (e.key === 'ArrowDown' ? 1 : -1)
        if (k.shown[i]) setSelected(k.shown[i].order.id)
      } else if (e.key.toLowerCase() === 'r') k.doRecallLast()
      else if (e.key.toLowerCase() === 's') setPanel('sum')
      else if (e.key.toLowerCase() === 'p' && k.sel) priority(k.sel.order.id, !k.sel.order.priority)
      else if (e.key === 'Home') setPage(0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const counts = Object.fromEntries(FILTERS.map(f => [f.key, all.filter(t => f.test(t.order)).length]))
  const live = s.online && s.socket === 'open'
  // Hub first: on the venue hub the screen works with the internet down too.
  const mode = s.hub === true ? { text: s.online ? 'Live · venue hub' : 'Venue hub · internet down', cls: 'bg-[#9be7a1] text-black' }
    : !s.online ? { text: 'Offline', cls: 'bg-red-600 text-white' }
      : live ? { text: 'Live', cls: 'bg-[#9be7a1] text-black' }
        : { text: s.link === 'checking' ? 'Checking the connection' : 'Checking every few seconds', cls: 'bg-amber-400 text-black' }

  return (
    <div className="h-full flex flex-col">
      {/* Tabs: filters and stations */}
      <div className="h-12 shrink-0 flex items-stretch bg-black border-b border-white/10">
        <div className="flex items-stretch overflow-x-auto no-scrollbar flex-1 min-w-0">
          {FILTERS.map(f => (
            <button key={f.key} onClick={() => { setPrefs({ filter: f.key }); setPage(0) }}
              className={cx('px-4 sm:px-6 font-bold whitespace-nowrap text-[15px] touch-manipulation',
                filterKey === f.key ? 'bg-[#0b6b35] text-white' : 'text-[#d8c58a]')}>
              <span className="inline-block max-w-[11rem] truncate align-bottom">{f.label}</span> ({counts[f.key]})
            </button>
          ))}
          {stations.length > 1 && <div className="w-px bg-white/20 my-2 mx-1" />}
          {stations.length > 1 && stations.map(st => (
            <button key={st.id} onClick={() => { setPrefs({ station_id: st.id }); setPage(0); setSelected(null) }}
              className={cx('px-4 font-bold whitespace-nowrap uppercase text-[14px] touch-manipulation',
                st.id === station.id ? 'bg-white text-black' : 'text-[#d8c58a]')}>
              {st.name}
            </button>
          ))}
        </div>
        {later.length > 0 && (
          <button onClick={() => setPanel('later')} className="px-3 flex items-center gap-1.5 text-[#d8c58a] font-bold whitespace-nowrap touch-manipulation">
            <Clock size={18} /> Later ({later.length})
          </button>
        )}
        {flow && (
          <button onClick={() => setPanel('flow')} data-testid="kds-flow-button" title="Kitchen flow"
            aria-label={'Kitchen flow: ' + flow.name + (waitingFlow ? ', switch to ' + waitingFlow.flow.name + ' waiting to be sent' : '')}
            className={cx('shrink-0 min-w-[48px] px-3 sm:px-4 flex items-center gap-2 font-bold whitespace-nowrap border-l border-white/15 text-white touch-manipulation active:brightness-125',
              waitingFlow ? 'bg-amber-900' : 'bg-[#13241a]')}>
            {waitingFlow ? <Clock size={18} className="text-amber-300 shrink-0" /> : <Workflow size={18} className="text-[#9be7a1] shrink-0" />}
            <span className="max-w-[8rem] sm:max-w-[14rem] truncate">{waitingFlow ? waitingFlow.flow.name : flow.name}</span>
            {waitingFlow && <span className="text-xs font-black text-amber-300" data-testid="kds-flow-waiting">WAITING</span>}
            <ChevronDown size={16} className="text-white/60 shrink-0" />
          </button>
        )}
      </div>
      {/* Stats bar */}
      <div className="h-11 shrink-0 bg-[#0b6b35] flex items-center gap-3 sm:gap-6 px-3 text-[13px] whitespace-nowrap overflow-x-auto no-scrollbar">
        <span className="font-bold tabular-nums">{'<--'}{left}</span>
        <span className="font-bold uppercase tracking-wide">{station.name} · {filter.label}</span>
        <Stat label="Avg bump" value={clockSecs(stats.avg_secs)} />
        <Stat label="Last 10" value={clockSecs(stats.moving_secs)} />
        <Stat label="Done today" value={stats.done} />
        <span className={cx('px-3 h-8 rounded flex items-center font-bold', mode.cls)} data-testid="kds-link">
          {s.online || s.hub === true ? <Wifi size={15} className="mr-1.5" /> : <WifiOff size={15} className="mr-1.5" />}
          {mode.text}{s.outbox.length ? ' · ' + s.outbox.length + ' to send' : ''}
        </span>
        <Stat label="On time" value={stats.on_time_pct == null ? '-' : stats.on_time_pct + '%'} />
        <span className="font-bold tabular-nums ml-auto">{new Date(Date.parse(now)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
        <span className="font-bold tabular-nums">{right}{'-->'}</span>
      </div>

      {/* Tickets */}
      {view === 'on_order'
        ? <OnOrderBoard orders={orders} station={station} now={now} cfg={cfg} />
        : (
          <div className="relative flex-1 min-h-0 grid gap-1.5 p-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {shown.map((t, i) => (
              <Ticket key={t.order.id} t={t} n={left + i + 1} station={station} now={now} text={text} names={names} types={s.config.order_types} titleBy={dev.ticket_main} look={look}
                selected={sel?.order.id === t.order.id} alert={s.alerts[t.order.id]}
                onSelect={() => setSelected(t.order.id)} />
            ))}
            {Array.from({ length: Math.max(0, cols - shown.length) }).map((_, i) => (
              <div key={'empty' + i} className="rounded bg-[#0d0d0d] border border-white/5" />
            ))}
            {!tickets.length && (
              <div className="absolute inset-x-0 top-1/2 text-center text-white/40 text-2xl font-bold pointer-events-none">
                {all.length ? 'Nothing in this view' : 'No orders. All clear.'}
              </div>
            )}
          </div>
        )}

      {/* Bottom bar: bump bar on screen */}
      <div className="h-[68px] shrink-0 bg-[#0b3d22] flex items-stretch gap-1 p-1">
        <BarBtn onClick={() => doBump()} disabled={!sel} className="bg-[#1f7a43] min-w-[88px] text-lg">
          {station.kind === 'expo' ? 'READY' : station.kind === 'runner' ? 'DONE' : 'BUMP'}
        </BarBtn>
        <div className="flex gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar">
          {Array.from({ length: cols }).map((_, i) => (
            <BarBtn key={i} onClick={() => shown[i] && setSelected(shown[i].order.id)} disabled={!shown[i]}
              className={cx('min-w-[52px] flex-1 text-xl', sel && shown[i] && sel === shown[i] ? 'bg-[#22d3ee] text-black' : 'bg-[#1f7a43]')}>
              {left + i + 1}
            </BarBtn>
          ))}
        </div>
        <BarBtn onClick={() => setPage(p => Math.max(0, p - 1))} disabled={pageNo === 0} className="bg-sky-500 w-14" title="Previous tickets on screen"><ChevronLeft size={26} /></BarBtn>
        <BarBtn onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={pageNo >= pages - 1} className="bg-sky-500 w-14" title="Next tickets on screen"><ChevronRight size={26} /></BarBtn>
        <BarBtn onClick={() => sel && priority(sel.order.id, !sel.order.priority)} disabled={!sel} className="bg-[#1f7a43] w-16" title="Rush">
          <Flame size={20} /><span className="text-[11px]">Rush</span>
        </BarBtn>
        <BarBtn onClick={() => setPanel(view === 'on_order' ? null : 'sum')} className="bg-[#1f7a43] w-16 text-sm">SUM</BarBtn>
        {orderLevel && (
          <BarBtn onClick={() => setPanel('ready')} className="bg-[#1f7a43] w-20" title="Ready to collect">
            <PackageCheck size={20} /><span className="text-[11px]">Ready ({ready.length})</span>
          </BarBtn>
        )}
        <BarBtn onClick={() => setPanel('recall')} className="bg-red-600 w-16" title="Previous tickets">
          <RotateCcw size={20} /><span className="text-[11px]">Prev</span>
        </BarBtn>
        <BarBtn onClick={() => setPanel({ remake: sel?.order.id || null })} className="bg-red-600 w-16" title="Remake a dish">
          <RotateCcw size={20} className="-scale-x-100" /><span className="text-[11px]">Remake</span>
        </BarBtn>
        <BarBtn onClick={() => setPanel('settings')} className="bg-zinc-700 w-14" title="Screen settings"><Settings size={22} /></BarBtn>
      </div>

      {panel === 'sum' && <SumPanel orders={orders} station={station} now={now} cfg={cfg} onClose={() => setPanel(null)} />}
      {panel === 'recall' && <RecallPanel orders={orders} station={station} now={now} onClose={() => setPanel(null)} />}
      {panel === 'ready' && <ReadyPanel ready={ready} now={now} onClose={() => setPanel(null)} />}
      {panel === 'later' && <LaterPanel later={later} now={now} onClose={() => setPanel(null)} />}
      {panel?.remake !== undefined && <RemakePanel orders={orders} station={station} now={now} cfg={cfg} orderId={panel.remake} onClose={() => setPanel(null)} />}
      {panel === 'settings' && (
        <SettingsPanel stations={stations} station={station} view={view} full={full} onFull={toggleFull}
          onKeys={() => setPanel('keys')} onClose={() => setPanel(null)} />
      )}
      {panel === 'keys' && <KeysPanel onClose={() => setPanel(null)} />}
      {panel === 'flow' && <FlowPanel s={s} names={names} onClose={() => setPanel(null)} />}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <span className="flex flex-col items-center leading-tight">
      <span className="text-[10px] uppercase text-white/70">{label}</span>
      <span className="font-bold tabular-nums">{value}</span>
    </span>
  )
}

function BarBtn({ children, onClick, disabled, className, title }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-label={title}
      className={cx('rounded flex flex-col items-center justify-center font-bold text-white touch-manipulation shrink-0 disabled:opacity-35 active:brightness-125', className)}>
      {children}
    </button>
  )
}

const label = o => o.table ? 'Table ' + o.table : o.tab ? o.tab : o.guest ? o.guest : 'Order ' + o.number

// ── A ticket ─────────────────────────────────────────────────────

const hhmm = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

function Ticket({ t, n, station, now, text, selected, alert, onSelect, names, types, titleBy, look }) {
  const o = t.order
  const title = ticketTitle(o, titleBy)
  // Only dishes a Sleeper still holds: the clock shows when they come.
  const asleep = !!t.sleeping_until
  const tone = asleep ? 'ok' : ageTone(t.since, now, station)
  const fresh = alert && Date.now() - alert < 30000
  // At the expo / a runner: every dish made and here (prepared), or every
  // dish is ticked off, waiting for READY / DONE (the packing check).
  const { key: headKey, prepared: allDone, checked } = ticketLook(t, station, !!fresh)
  // Dishes on this ticket go on different ways: label each one.
  const live = t.items.filter(i => i.state !== 'voided' && i.state !== 'held')
  const nextKeys = new Set(live.map(i => (i.next || []).join(',')))
  const showNext = !isOrderLevel(station) && nextKeys.size > 1
  const head = look.state[headKey]
  const timer = tone === 'late' ? look.state.timer_late : tone === 'warn' ? look.state.timer_warn : null
  const typeLook = orderTypeLook(types, o.type)
  const groups = groupByCourse(t.items)
  const show = look.show
  const allergy = look.state.allergy
  const noteLook = look.state.note
  // The order type edge: the badge's colour down the left, only when the order has a type.
  const edge = show.type_edge && o.type ? { borderLeft: '6px solid ' + typeLook.bg } : undefined
  return (
    <div onClick={onSelect} data-testid="kds-ticket" data-order={o.id} data-checked={checked ? 'true' : undefined}
      data-edge={edge ? 'true' : undefined} style={edge}
      className={cx('min-h-0 flex flex-col rounded overflow-hidden bg-[#0d0d0d] cursor-pointer',
        selected ? 'ring-[3px] ring-[#22d3ee]' : 'ring-1 ring-white/10')}>
      <div className="shrink-0 px-2 py-1.5" style={{ background: head.bg, color: head.ink }} data-testid="kds-head" data-look={headKey}>
        <div className="flex items-center gap-1.5">
          <span className={cx('font-bold truncate min-w-0 flex-1', text.head)} data-testid="kds-title">{title.text}</span>
          {title.badge && <span className="bg-white text-black font-black px-2 rounded tabular-nums text-[17px] whitespace-nowrap" data-testid="kds-badge">{title.badge}</span>}
          <span className={cx('font-black px-1.5 rounded tabular-nums text-[17px]', !timer && 'bg-black/30 text-white')}
            style={timer ? { background: timer.bg, color: timer.ink } : undefined}
            data-testid="kds-timer" data-tone={tone}>{asleep ? 'at ' + hhmm(t.sleeping_until) : clockSince(t.since, now)}</span>
        </div>
        <div className={cx('flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1', text.mod)} data-testid="kds-head-line">
          {show.head.number && <span className="font-semibold opacity-80 tabular-nums" data-testid="kds-number">#{n}</span>}
          {o.priority && <span className="font-black px-1.5 rounded" style={{ background: head.ink, color: head.bg }}>RUSH</span>}
          {fresh && !o.priority && <span className="font-black">NEW</span>}
          {show.head.source && o.source === 'gloriafood' && <span className="bg-[#e8542a] text-white font-bold px-1.5 rounded whitespace-nowrap shrink-0" data-testid="kds-source">GloriaFood</span>}
          {checked
            ? <span className="font-black" data-testid="kds-checked">CHECKED</span>
            : allDone && <span className="font-black">PREPARED</span>}
          {isOrderLevel(station) && !checked && t.ticked > 0 && (
            <span className="font-semibold opacity-80 tabular-nums" data-testid="kds-ticked">{t.ticked} ticked</span>
          )}
          {(o.type_name || o.tent) && (
            <span className="px-1.5 rounded font-bold whitespace-nowrap shrink-0" style={{ background: typeLook.bg, color: typeLook.ink }} data-testid="kds-type">
              {[o.type_name, o.tent ? 'Tent ' + o.tent : null].filter(Boolean).join(' · ')}
            </span>
          )}
          {show.head.promised && o.promised_at && <span className="font-semibold" data-testid="kds-promised">for {new Date(o.promised_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
          <span className="ml-auto min-w-0 opacity-80 truncate">{show.head.covers && o.covers ? o.covers + ' cvr' : ''}{show.head.server && o.server ? ' · ' + o.server : ''}</span>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
        {/* The order's allergy line: first, at the dish name size, never faded (no opacity here or above). */}
        {o.allergy && <div className={cx('px-2 py-1 font-bold', text.item)} style={{ background: allergy.bg, color: allergy.ink }} data-testid="kds-allergy"><AlertTriangle size="1em" className="inline -mt-0.5 mr-1" />Allergy: {o.allergy}</div>}
        {o.note && <div className={cx('px-2 py-1 font-semibold', text.item)} style={{ background: noteLook.bg, color: noteLook.ink }} data-testid="kds-note">{o.note}</div>}
        {show.body.elsewhere && t.elsewhere?.length > 0 && (
          <div className="bg-zinc-800 text-white/80 px-2 py-0.5 text-[12px] font-semibold" data-testid="kds-elsewhere">
            Also on this order: {t.elsewhere.map(x => x.count + ' via ' + (names[x.station_id] || 'another station')).join(', ')}
          </div>
        )}
        {groups.map(g => {
          // A fired course in its own colour (the design's course bands); a held one stays grey.
          const band = !g.held && g.course_id ? look.bandOf(g.course_id) : null
          return (
            <div key={g.key}>
              {g.title && (
                <div className={cx('px-2 py-0.5 text-[12px] font-bold uppercase tracking-wide', !band && (g.held ? 'bg-zinc-700 text-zinc-300' : 'bg-zinc-800 text-white/80'))}
                  style={band ? { background: band.bg, color: band.ink } : undefined} data-testid="kds-course" data-band={band ? 'true' : undefined}>
                  {g.held ? 'Hold · ' : ''}{g.title}
                </div>
              )}
              {g.items.map(i => <ItemRow key={i.id} item={i} order={o} station={station} text={text} names={names} showNext={showNext} look={look} />)}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function groupByCourse(items) {
  const map = new Map()
  for (const i of items) {
    const key = (i.state === 'held' ? 'h:' : '') + (i.course_id || '')
    if (!map.has(key)) map.set(key, { key, course_id: i.course_id || null, title: i.course || (i.state === 'held' && i.fire_at ? 'Later' : null), held: i.state === 'held', sort: i.course_sort ?? -1, items: [] })
    map.get(key).items.push(i)
  }
  return [...map.values()].sort((a, b) => (a.held ? 1 : 0) - (b.held ? 1 : 0) || a.sort - b.sort)
}

function ItemRow({ item, order, station, text, names, showNext, look }) {
  const st = item.state
  const orderLevel = isOrderLevel(station)
  const tap = e => {
    e.stopPropagation()
    if (st === 'voided' || st === 'held') return
    // The pass and runners tick dishes off (the packing check); prep stations mark them done.
    const r = orderLevel
      ? itemChecked(order.id, station.id, item.id, !item.ticked)
      : itemDone(order.id, station.id, item.id, st !== 'done')
    if (!r.ok) toast(r.error, 'bad')
  }
  // A meal deal's part tapped on its own: that part (the same part twice: both) done or
  // ticked off here, or not any more. The last part ticked is the whole dish (shared rules).
  const tapPart = row => e => {
    e.stopPropagation()
    if (st === 'voided' || st === 'held') return
    const r = orderLevel
      ? itemChecked(order.id, station.id, item.id, !row.ticked, row.indexes)
      : itemDone(order.id, station.id, item.id, !row.ticked, row.indexes)
    if (!r.ok) toast(r.error, 'bad')
  }
  const parts = item.parts && item.parts.length ? item.parts : null
  const from = (item.from || []).map(id => names[id]).filter(Boolean)
  const key = rowLook(item)
  const c = look.state[key]
  // The info lines' own tints are for dark rows; on a light row they take its words' colour.
  const light = c.ink === '#000000'
  const info = tint => cx('px-2 pb-0.5 font-semibold', text.info, light ? 'opacity-80' : tint)
  // A dish's name in its menu section's colour (not when voided: struck through in the void colour).
  const nameColour = key === 'voided' ? null : look.nameOf(item.section_id)
  const ticked = key === 'ticked'
  const show = look.show
  // A ticked, on its way or held dish fades its words (dim), never its allergy line.
  const dim = c.dim < 1 ? { opacity: c.dim } : undefined
  const allergy = look.state.allergy
  const noteLook = look.state.note
  return (
    <div onClick={tap} data-testid="kds-item" data-state={st} data-look={key} data-ticked={item.ticked ? 'true' : undefined}
      className="border-b border-black/60 touch-manipulation" style={{ background: c.bg, color: c.ink }}>
      <div style={dim}>
        <div className={cx('flex items-start gap-1.5 px-2 py-1 font-bold', text.item, st === 'voided' && 'line-through')}>
          <span className="tabular-nums shrink-0" style={nameColour ? { color: nameColour } : undefined}>{item.qty}</span>
          <span className="flex-1 min-w-0 break-words" style={nameColour ? { color: nameColour } : undefined} data-testid="kds-item-name">{item.name}</span>
          {!ticked && item.parts_ticked > 0 && (
            <span className={cx('font-bold bg-black/40 text-white px-1 rounded shrink-0 tabular-nums', text.mod)} data-testid="kds-parts-count">
              {item.parts_ticked}/{parts.length}
            </span>
          )}
          {ticked && <Check size={18} className="shrink-0" data-testid="kds-tick" />}
          {st === 'voided' && <span className={cx('no-underline bg-red-600 text-white px-1 rounded shrink-0', text.mod)}>VOID</span>}
          {item.added && st !== 'voided' && <span className={cx('bg-white text-black px-1 rounded shrink-0', text.mod)}>ADD</span>}
          {item.remakes > 0 && <span className={cx('bg-orange-500 text-black px-1 rounded shrink-0', text.mod)}>REMAKE</span>}
          {show.body.seats && item.seat != null && <span className={cx('bg-black/40 text-white px-1 rounded shrink-0', text.mod)}>S{item.seat}</span>}
        </div>
      </div>
      {/* The dish's own allergy line: first under its name, at the dish name size, outside the dim wrapper. */}
      {item.allergies?.length > 0 && (
        <div className={cx('pl-5 pr-2 py-0.5 font-bold', text.item)} style={{ background: allergy.bg, color: allergy.ink }} data-testid="kds-item-allergy">
          Allergy: {item.allergies.join(', ')}
        </div>
      )}
      {/* A closed station it skipped: nobody made it there. Outside the dim wrapper too. */}
      {st !== 'voided' && <Skipped skipped={item.skipped} text={text} />}
      <div style={dim}>
        {show.body.route_lines && st === 'upcoming' && item.sleeps?.length > 0 && (
          <div className={info('text-indigo-200')} data-testid="kds-sleeps">
            Waiting at {item.sleeps.map(x => names[x.station_id] || 'a Sleeper').join(', ')} until {hhmm(item.sleeps.map(x => x.until).sort().pop())}
          </div>
        )}
        {show.body.route_lines && st === 'upcoming' && item.where?.length > 0 && (
          <div className={info('text-amber-200')} data-testid="kds-where">At {item.where.map(id => names[id] || 'another station').join(', ')}</div>
        )}
        {show.body.route_lines && st === 'active' && !orderLevel && from.length > 0 && (
          <div className={info('text-sky-200')} data-testid="kds-from">From {from.join(', ')}</div>
        )}
        {show.body.route_lines && showNext && st !== 'voided' && item.next?.length > 0 && (
          <div className={info('opacity-70')} data-testid="kds-next">Then {item.next.map(id => names[id] || 'another station').join(', ')}</div>
        )}
        <Mods mods={item.mods} text={text} depth={1} look={look} />
        {parts && partRows(parts).map((row, idx) => {
          const p = row.part
          const partColour = key === 'voided' ? null : look.nameOf(p.section_id)
          // A part ticked on a dish that isn't yet: the part takes the ticked colours on its own.
          const own = row.ticked && !ticked && key !== 'voided' ? look.state.ticked : null
          return (
            <div key={idx} onClick={tapPart(row)} data-testid="kds-part-row" data-ticked={row.ticked ? 'true' : undefined}
              data-parts={row.indexes.join(',')} className="touch-manipulation" style={own ? { background: own.bg, color: own.ink } : undefined}>
              <div className={cx('min-h-[48px] flex items-center gap-1.5 pl-5 pr-2 py-0.5 font-semibold', text.mod)}>
                <span className="flex-1 min-w-0 break-words" style={partColour ? { color: partColour } : undefined} data-testid="kds-part">› {row.count > 1 ? row.count + ' x ' : ''}{p.name}</span>
                {row.ticked && <Check size={16} className="shrink-0" data-testid="kds-part-tick" />}
              </div>
              {st !== 'voided' && <Skipped skipped={p.skipped} text={text} />}
              <Mods mods={p.mods} text={text} depth={2} look={look} />
            </div>
          )
        })}
        {item.note && <div className={cx('pl-5 pr-2 py-0.5 font-semibold', text.mod)} style={{ background: noteLook.bg, color: noteLook.ink }} data-testid="kds-item-note">{item.note}</div>}
      </div>
    </div>
  )
}

/** "Grill is off" on a dish, or a meal deal's part, that skipped a closed station. */
function Skipped({ skipped, text }) {
  const words = skipWords(skipped)
  return words ? <div className="pl-5 pr-2 pb-0.5"><span className={cx('inline-block bg-orange-500 text-black font-bold px-1 rounded', text.mod)} data-testid="kds-skipped">{words}</span></div> : null
}

function Mods({ mods, text, depth, look }) {
  if (!mods || !mods.length) return null
  // Taken off and added: the design's words on their own background (white unless set).
  const tone = m => (m.kind === 'remove' ? look.state.option_removed : m.kind === 'add' ? look.state.option_added : null)
  return mods.map((m, i) => {
    const t = tone(m)
    return (
      <div key={i} style={{ paddingLeft: 12 + (depth + (m.depth || 0)) * 10, ...(t ? { background: t.bg, color: t.ink } : {}) }}
        className={cx('pr-2 py-0.5', text.mod, t ? 'font-bold' : 'font-semibold')} data-testid={t ? 'kds-option' : undefined} data-kind={t ? m.kind : undefined}>
        {m.text}
      </div>
    )
  })
}

// ── The On order board (a station's view, or the SUM panel) ──────

function OnOrderBoard({ orders, station, now, cfg }) {
  const counts = onOrderCounts(orders, station, now, cfg)
  return (
    <div className="flex-1 min-h-0 bg-[#eef0ee] text-black flex flex-col">
      <div className="bg-[#0b6b35] border-b-[6px] border-[#a29a59] text-white text-center font-black text-4xl py-3 tracking-wide">ON ORDER</div>
      <div className="flex-1 min-h-0 overflow-y-auto grid gap-6 p-8 content-start" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }} data-testid="kds-on-order">
        {counts.map(c => (
          <div key={c.id} className="text-center">
            <div className="text-[#0b6b35] font-black text-3xl uppercase">{c.name}</div>
            <div className="text-7xl font-black mt-4 tabular-nums">{c.count || ''}</div>
          </div>
        ))}
        {!counts.length && <div className="text-center text-black/40 text-2xl font-bold col-span-full">Nothing on order</div>}
      </div>
      <div className="border-t-[6px] border-[#a29a59] bg-[#0b6b35] h-4" />
    </div>
  )
}

// ── Panels ───────────────────────────────────────────────────────

function Panel({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-40 bg-black/60 flex justify-end" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={cx('h-full bg-zinc-900 flex flex-col w-full', wide ? 'max-w-2xl' : 'max-w-md')}>
        <div className="h-14 shrink-0 flex items-center px-4 gap-3 border-b border-white/10">
          <div className="text-lg font-bold flex-1">{title}</div>
          <button onClick={onClose} className="w-12 h-12 flex items-center justify-center rounded-xl active:bg-white/10" aria-label="Close"><X size={24} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">{children}</div>
      </div>
    </div>
  )
}

function SumPanel({ orders, station, now, cfg, onClose }) {
  const counts = onOrderCounts(orders, station, now, cfg)
  return (
    <Panel title={'On order · ' + station.name} onClose={onClose}>
      {!counts.length && <div className="text-white/50 p-4">Nothing on order.</div>}
      {counts.map(c => (
        <div key={c.id} className="flex items-center gap-3 bg-[#0e6b33] rounded-lg px-4 h-14">
          <div className="flex-1 font-bold text-lg truncate">{c.name}</div>
          <div className="text-3xl font-black tabular-nums">{c.count}</div>
        </div>
      ))}
    </Panel>
  )
}

function RecallPanel({ orders, station, now, onClose }) {
  const list = recentBumps(orders, station, now)
  const [confirm, setConfirm] = useState(null)
  return (
    <Panel title="Previous tickets" onClose={onClose}>
      {!list.length && <div className="text-white/50 p-4">Nothing bumped here in the last hours.</div>}
      {list.map(({ order, bump: b }) => (
        <div key={order.id} className="bg-zinc-800 rounded-lg p-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-bold truncate">{label(order)}{order.number ? ' · ' + order.number : ''}</div>
            <div className="text-sm text-white/60">
              Bumped {new Date(b.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {clockSecs(b.seconds)}
              {order.items.length ? ' · ' + order.items.filter(i => b.set.some(([id]) => id === i.id)).map(i => i.qty + ' ' + i.name).join(', ') : ''}
            </div>
          </div>
          {confirm === order.id
            ? <button className="h-12 px-4 rounded-lg bg-red-600 font-bold" onClick={() => { const r = recall(order.id, station.id); if (!r.ok) toast(r.error, 'bad'); onClose() }}>Yes, bring back</button>
            : <button className="h-12 px-4 rounded-lg bg-white text-black font-bold" onClick={() => setConfirm(order.id)}>Bring back</button>}
        </div>
      ))}
    </Panel>
  )
}

function ReadyPanel({ ready, now, onClose }) {
  return (
    <Panel title="Ready to collect" onClose={onClose}>
      {!ready.length && <div className="text-white/50 p-4">No orders waiting to be collected.</div>}
      {ready.map(o => (
        <div key={o.id} className="bg-zinc-800 rounded-lg p-3 flex items-center gap-3">
          <div className="text-3xl font-black tabular-nums w-20">{o.number}</div>
          <div className="flex-1 min-w-0">
            <div className="font-bold truncate">{o.guest || label(o)}</div>
            <div className="text-sm text-white/60">Ready {clockSince(o.ready_at, now)} ago</div>
          </div>
          <button className="h-12 px-4 rounded-lg bg-[#1d9a52] font-bold" onClick={() => { const r = collected(o.id); if (!r.ok) toast(r.error, 'bad') }}>Collected</button>
        </div>
      ))}
    </Panel>
  )
}

function LaterPanel({ later, onClose }) {
  return (
    <Panel title="Orders for later" onClose={onClose}>
      <div className="text-sm text-white/60 px-1">Online and GloriaFood orders for a later time. Each one comes onto the screen when it's time to start it.</div>
      {later.map(({ order, fire_at }) => (
        <div key={order.id} className="bg-zinc-800 rounded-lg p-3">
          <div className="flex items-center gap-3">
            <div className="text-2xl font-black tabular-nums">{order.number}</div>
            <div className="flex-1 font-bold truncate">{order.guest || SOURCE_NAMES[order.source] || 'Online'}{order.source === 'gloriafood' && order.guest ? <span className="ml-2 text-xs font-semibold text-white/60">GloriaFood</span> : null}</div>
            <div className="text-right text-sm">
              <div>Starts {new Date(fire_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
              {order.promised_at && <div className="text-white/60">for {new Date(order.promised_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>}
            </div>
          </div>
          <div className="text-sm text-white/70 mt-1">{order.items.map(i => i.qty + ' ' + i.name).join(', ')}</div>
        </div>
      ))}
    </Panel>
  )
}

function RemakePanel({ orders, station, now, cfg, orderId, onClose }) {
  const candidates = useMemo(() => {
    const list = []
    const add = o => { if (o && !list.includes(o)) list.push(o) }
    add(orders[orderId])
    for (const r of recentBumps(orders, station, now, 8)) add(r.order)
    return list.filter(Boolean)
  }, [orders, station, now, orderId])
  const [pick, setPick] = useState(null)
  const [reason, setReason] = useState(null)
  const mine = o => o.items.filter(i => !i.voided_at && i.route?.[station.id] && itemState(i, station, now, cfg) !== 'held')
  return (
    <Panel title="Remake a dish" onClose={onClose} wide>
      {!candidates.length && <div className="text-white/50 p-4">Pick a ticket first, or bump one: remakes come from what is on screen or just bumped.</div>}
      {candidates.map(o => (
        <div key={o.id} className="bg-zinc-800 rounded-lg p-3 space-y-2">
          <div className="font-bold">{label(o)}{o.number ? ' · ' + o.number : ''}</div>
          <div className="flex flex-wrap gap-2">
            {mine(o).map(i => (
              <button key={i.id} onClick={() => setPick({ order: o, item: i })}
                className={cx('min-h-[48px] px-3 rounded-lg font-semibold text-left', pick?.item.id === i.id && pick.order.id === o.id ? 'bg-white text-black' : 'bg-[#0e6b33]')}>
                {i.qty} {i.name}
              </button>
            ))}
          </div>
        </div>
      ))}
      {pick && (
        <div className="bg-zinc-800 rounded-lg p-3 space-y-3 sticky bottom-0">
          <div className="font-bold">Why? <span className="font-normal text-white/60">(for the waste report)</span></div>
          <div className="flex flex-wrap gap-2">
            {REMAKE_REASONS.map(r => (
              <button key={r} onClick={() => setReason(r)} className={cx('min-h-[48px] px-4 rounded-full font-semibold', reason === r ? 'bg-white text-black' : 'bg-zinc-700')}>{r}</button>
            ))}
          </div>
          <button className="w-full h-14 rounded-xl bg-red-600 font-bold text-lg disabled:opacity-40" disabled={!reason}
            onClick={() => {
              const r = remake(pick.order.id, station.id, pick.item.id, reason)
              if (!r.ok) toast(r.error, 'bad')
              else toast('Remake: ' + pick.item.name, 'ok')
              onClose()
            }}>
            Remake {pick.item.qty} {pick.item.name}
          </button>
        </div>
      )}
    </Panel>
  )
}

function SettingsPanel({ stations, station, view, full, onFull, onKeys, onClose }) {
  const s = useKitchen()
  const st = stationSettings(station)
  return (
    <Panel title="This screen" onClose={onClose}>
      <div className="text-sm text-white/60 px-1">{s.config.venue?.name} · {s.config.device?.name || s.device?.name}</div>
      {stations.length > 1 && (
        <div className="space-y-2">
          <div className="text-xs uppercase font-bold text-white/60 px-1">Station</div>
          <div className="flex flex-wrap gap-2">
            {stations.map(x => (
              <button key={x.id} onClick={() => setPrefs({ station_id: x.id })}
                className={cx('min-h-[48px] px-4 rounded-lg font-bold', x.id === station.id ? 'bg-white text-black' : 'bg-zinc-700')}>{x.name}</button>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-2">
        <div className="text-xs uppercase font-bold text-white/60 px-1">Show</div>
        <div className="flex flex-wrap gap-2">
          {[['tickets', 'Tickets'], ['on_order', 'On order counts']].map(([k, l]) => (
            <button key={k} onClick={() => setPrefs({ view: k })}
              className={cx('min-h-[48px] px-4 rounded-lg font-bold', view === k ? 'bg-white text-black' : 'bg-zinc-700')}>{l}</button>
          ))}
        </div>
      </div>
      <button onClick={onFull} className="w-full min-h-[52px] rounded-lg bg-zinc-700 font-bold flex items-center justify-center gap-2">
        {full ? <Minimize size={20} /> : <Maximize size={20} />} {full ? 'Leave full screen' : 'Full screen'}
      </button>
      <button onClick={() => { unlockAudio(); chime() }} className="w-full min-h-[52px] rounded-lg bg-zinc-700 font-bold flex items-center justify-center gap-2">
        <Volume2 size={20} /> Test the new-order sound
      </button>
      <button onClick={onKeys} className="w-full min-h-[52px] rounded-lg bg-zinc-700 font-bold flex items-center justify-center gap-2">
        <Keyboard size={20} /> Bump bar and keyboard keys
      </button>
      <div className="text-sm text-white/60 px-1 pt-2">
        Tickets turn amber after {st.target_mins} min and red after {st.late_mins} min. Stations and timings are set in Macaroonie: Store tech, Kitchen screens. What goes where is set on the Kitchen flow designer.
      </div>
      {isOrderLevel(station) && (
        <div className="text-sm text-white/60 px-1" data-testid="kds-tick-note">
          {st.bump_when_checked
            ? 'Tap a dish to tick it off: ticking off the last one sends the order on, as ' + (station.kind === 'runner' ? 'DONE' : 'READY') + ' does.'
            : 'Tap a dish to tick it off (a packing check): the ticket stays, marked CHECKED once every dish is ticked, until you press ' + (station.kind === 'runner' ? 'DONE' : 'READY') + '.'}
          {' '}A meal deal's parts can be ticked off one by one: the last part ticks off the meal.
        </div>
      )}
      {!isOrderLevel(station) && (
        <div className="text-sm text-white/60 px-1" data-testid="kds-part-note">
          Tap a dish to mark it done. A meal deal's parts made here can be marked one by one: the last part done is the meal done.
        </div>
      )}
      {!inBench() && <DisconnectBox waiting={s.outbox.length} />}
    </Panel>
  )
}

/** Disconnect this screen: asked twice; taps not sent yet are named. */
function DisconnectBox({ waiting }) {
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  return (
    <div className="mt-3 pt-3 border-t border-white/10 space-y-2" data-testid="kds-disconnect">
      <div className="text-xs uppercase font-bold text-white/60 px-1">Disconnect</div>
      <div className="text-sm text-white/60 px-1">This device stops being a kitchen screen and shows a code. Link that code in Store tech (Kitchen screens, Link a device) or with the installer app to set it up again: the screen keeps its name, stations and settings.</div>
      {step === 0 && (
        <button onClick={() => setStep(1)} className="w-full min-h-[52px] rounded-lg bg-zinc-700 text-red-300 font-bold">Disconnect this screen</button>
      )}
      {step === 1 && (
        <div className="space-y-2">
          <div className="font-bold px-1">Disconnect this screen?{waiting ? ` ${waiting} taps haven't been sent yet and will be lost.` : ''}</div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={async () => { setBusy(true); await disconnect() }} className="flex-1 min-h-[52px] rounded-lg bg-red-600 font-bold disabled:opacity-60" data-testid="kds-disconnect-yes">Yes, disconnect</button>
            <button onClick={() => setStep(0)} className="flex-1 min-h-[52px] rounded-lg bg-zinc-700 font-bold">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

const whenText = at => {
  const d = new Date(at)
  const today = new Date().toDateString() === d.toDateString()
  return d.toLocaleString('en-GB', today ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * The kitchen's flows: the one in use, and a switch to another (confirmed
 * first). A switch with no connection waits on the screen (WAITING, with
 * Cancel), and dishes keep going the old way until it arrives.
 */
function FlowPanel({ s, names, onClose }) {
  const config = s.config
  const flows = config.flows || []
  const active = activeFlow(s)
  const waiting = pendingFlow(s)
  const now = flowNow(s)
  // The live view (Live.jsx) only shows which flow is in use, bumping on or off.
  const liveView = inLiveView()
  const canSwitch = flowSwitchHere() && config.device?.settings?.can_switch_flow !== false
  const [confirm, setConfirm] = useState(null)
  const go = f => {
    const r = switchFlow(f.id)
    if (!r.ok) { toast(r.error, 'bad', 6000); return }
    if (r.waiting) toast('No connection: the switch to ' + f.name + ' waits on this screen and goes when the connection is back', 'info', 8000)
    onClose()
  }
  const cancel = () => {
    if (cancelFlowSwitch()) toast('Switch taken back: dishes keep following ' + (active?.name || 'the flow in use'), 'info')
    setConfirm(null)
  }
  return (
    <Panel title="Kitchen flow" onClose={onClose}>
      <div className="text-sm text-white/60 px-1">Which way dishes go through the kitchen. A switch counts for dishes sent from then on: dishes already on the screens stay where they are.</div>
      {waiting && (
        <div className="rounded-lg p-3 bg-amber-950 border border-amber-500/60 text-sm text-amber-100" data-testid="kds-flow-waiting-note">
          Waiting to be sent: no connection. Dishes keep following {active?.name || 'the flow in use'} until it reaches the kitchen.
        </div>
      )}
      {flows.map(f => {
        const on = f.id === active?.id
        const pending = waiting?.flow.id === f.id
        const where = f.station_ids.map(id => names[id]).filter(Boolean)
        return (
          <div key={f.id} className={cx('rounded-lg p-3', on ? 'bg-[#0e6b33]' : pending ? 'bg-amber-900/70' : 'bg-zinc-800')} data-testid="kds-flow" data-active={on ? 'true' : 'false'}>
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-lg truncate">{f.name}{f.shared && <span className="ml-2 text-xs font-semibold text-white/60 align-middle" data-testid="kds-flow-shared">SHARED</span>}</div>
                <div className="text-sm text-white/70 truncate">{where.length ? where.join(', ') : 'No stations in it yet'}</div>
              </div>
              {on
                ? <span className="shrink-0 px-3 h-10 rounded-lg bg-[#9be7a1] text-black font-black flex items-center">IN USE</span>
                : pending
                  ? (
                    <div className="shrink-0 flex items-center gap-2">
                      <span className="px-3 h-10 rounded-lg bg-amber-400 text-black font-black flex items-center gap-1.5" data-testid="kds-flow-pending"><Clock size={16} /> WAITING</span>
                      {canSwitch && (
                        <button className="h-12 px-4 rounded-lg bg-zinc-700 font-bold touch-manipulation" onClick={cancel} data-testid="kds-flow-cancel">Cancel</button>
                      )}
                    </div>
                  )
                  : canSwitch && !f.ready
                    // A flow that sends dishes nowhere here can't be put in use from a screen:
                    // ready comes from the sequencer's rule (flowReadyForScreens()), never worked out here.
                    ? <span className="shrink-0 px-3 h-10 rounded-lg bg-zinc-700 text-white/60 text-sm font-semibold flex items-center" data-testid="kds-flow-empty">Not ready</span>
                    : canSwitch && confirm !== f.id && (
                      <button className="shrink-0 h-12 px-5 rounded-lg bg-white text-black font-bold touch-manipulation" onClick={() => setConfirm(f.id)}>Switch</button>
                    )}
            </div>
            {!on && !pending && confirm === f.id && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[11rem] text-sm font-semibold">
                  Send new dishes the {f.name} way?
                </div>
                <button className="h-12 px-4 rounded-lg bg-[#1d9a52] font-bold touch-manipulation" onClick={() => go(f)}>Yes, switch</button>
                <button className="h-12 px-4 rounded-lg bg-zinc-700 font-bold touch-manipulation" onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            )}
          </div>
        )
      })}
      {now.switched_at && (
        <div className="text-sm text-white/50 px-1">Last switched {whenText(now.switched_at)}{now.switched_by ? ' by ' + now.switched_by : ''}.</div>
      )}
      {liveView
        ? <div className="text-sm text-white/60 px-1" data-testid="kds-flow-view-only">This is the live view: switch flows on a kitchen screen or in Macaroonie: Store tech, Kitchen flow designer.</div>
        : !canSwitch && <div className="text-sm text-amber-300 px-1">This screen can't switch flows. It can be allowed in Macaroonie: Store tech, Kitchen screens.</div>}
    </Panel>
  )
}

function KeysPanel({ onClose }) {
  const rows = [
    ['1 to 9, 0', 'Pick ticket 1 to 10 on the screen'],
    ['Enter, Space or B', 'Bump the picked ticket (expo: ready; runner: done)'],
    ['Left / Right, Page Up / Down', 'More tickets'],
    ['Up / Down', 'Pick the previous / next ticket'],
    ['R', 'Bring back the last ticket bumped here'],
    ['S', 'What is on order'],
    ['P', 'Rush the picked ticket'],
    ['Esc', 'Close a panel'],
  ]
  return (
    <Panel title="Bump bar and keyboard" onClose={onClose}>
      <div className="text-sm text-white/60 px-1">USB and Bluetooth bump bars type keys: set yours to send these.</div>
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-3 bg-zinc-800 rounded-lg p-3">
          <div className="w-44 shrink-0 font-mono font-bold">{k}</div>
          <div className="text-white/80">{v}</div>
        </div>
      ))}
      <div className="flex items-center gap-2 text-white/50 text-sm px-1"><ListOrdered size={16} /> Tickets are numbered across the screen, left to right.</div>
    </Panel>
  )
}
