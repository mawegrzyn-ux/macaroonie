// src/pages/LiveRestaurant.jsx
//
// The restaurant scene (/live-restaurant, docs/RESTAURANT_SCENE.md): the
// venue's floor in 3D, seen from above, with its real menu boards and kitchen
// screens on the walls and a guest for each counter order in the kitchen. It
// only watches: nothing at the venue changes from here. For practice its tills,
// kiosks and kitchen screens can be switched on in it and used. At a live venue
// Store tech at Manage can open a real one of its own beside the venue's
// (components/scene/Seat.jsx).
//
// The floor is the plan saved for the venue, the same for everyone, or the
// made-up sample until there is one. Store tech at Manage opens a plan's file,
// looks at it here and saves it, and links each device to its place
// (components/scene/Setup.jsx). A place with no device linked takes the next
// one of its kind (shared/scene/places.js).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { MonitorOff, Plus, Store, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePracticePlace } from '@/components/layout/venue'
import { Btn, Chip, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Section, Segmented, ViewOnly } from '@/components/kit'
import { usePosVenue } from '@/components/pos/shared'
import { usePermission } from '@/hooks/usePermission'
import Stage from '@/components/scene/Stage'
import { LinkCode, OpenReal, SwitchOff, SwitchOn, WORD, useSeats } from '@/components/scene/Seat'
import { Crew } from '@/components/scene/Crew'
import { Practice } from '@/components/scene/Practice'
import { ScreenHere } from '@/components/scene/ScreenHere'
import { AtMyTill, Wish } from '@/components/scene/Guest'
import { DraftPlan, FloorPlan, PlaceLinks } from '@/components/scene/Setup'
import { useOwnModels } from '@/components/scene/ownModels'
import { Board, KITCHEN_SIZE, KitchenScreen, partOf, useBoardNow } from '@/components/scene/live'
import { groundOf } from '@shared/scene/levels.js'
import { SAMPLE_PLAN } from '@shared/scene/plans/sample.js'
import { placeDevices, placesOf } from '@shared/scene/places.js'

const PULL_MS = 3000
const BOARD_PULL_MS = 30_000
const MAX_BOARDS = 12

const count = (n, one, many) => (n === 1 ? '1 ' + one : n + ' ' + many)

/** The venue's devices as placeDevices() takes them, each with what it shows. */
function devicesOf(live, boards) {
  if (!live) return []
  return [
    ...live.screens.map(s => ({ ...s, takes: 'screen', numbers: !!boards[s.id]?.config?.needs_orders, board: boards[s.id] || null })),
    ...live.devices.map(d => ({ ...d, takes: d.kind, kitchen: d.kind === 'kds' })),
  ]
}
/** The real device opened from the picture at a place of a live venue, once it is set up. */
const ownAt = (live, place) => live?.picture.find(d => d.place === place) || null
/** Menu and kitchen screens have something to show; tills and kiosks only say whether they are on. */
const shows = d => d.takes === 'screen' || d.takes === 'kds'

function Fitted({ w, h, children }) {
  const box = useRef(null)
  const [wide, setWide] = useState(0)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const s = Math.min(wide / w, 460 / h)
  return (
    <div ref={box} className="w-full overflow-hidden bg-black flex justify-center [&+*]:mt-4" style={{ height: wide ? h * s : 200 }}>
      <div style={{ width: w * s, height: h * s }}><div style={{ width: w, height: h, transform: `scale(${s})`, transformOrigin: '0 0' }}>{children}</div></div>
    </div>
  )
}

function OpenBoard({ data }) {
  const now = useBoardNow(data.config)
  const { w, h } = partOf(data.config, now?.design)
  return <Fitted w={w} h={h}><Board {...data} design={now?.design} from={now?.from} /></Fitted>
}

/** What a till, kiosk or kitchen screen of a practice group is doing: yours here, run by the simulated staff, or nothing. */
function Doing({ seat, device, works }) {
  if (seat) return <Chip tone="done">Yours</Chip>
  if (!device) return <Chip tone="plain">Not set up</Chip>
  if (works.has(device.id)) return <Chip tone="done">Runs by itself</Chip>
  if (device.taken_by) return <Chip tone="info">{device.taken_by} has it</Chip>
  return <State online={device.online} />
}
const State = ({ online }) => <Chip tone={online ? 'done' : 'plain'}>{online ? 'On' : 'Off'}</Chip>
/** A menu screen says which wall it is part of. One set up here has no TV until one is linked: neither on nor off. */
const ScreenState = ({ on }) => (
  <>
    {on.wall && <Chip tone="info" className="block truncate max-w-[9rem]" testid="scene-wall">Wall: {on.wall}</Chip>}
    {on.takes === 'screen' && !on.paired ? <Chip tone="plain">No TV yet</Chip> : <State online={on.online} />}
  </>
)

function Opened({ works, venueId, picked, at, linked, shown, plan, live, kitchenLink, canSwitch, canScreen, canHang, seats, onTall, onClose }) {
  const key = picked.screen || picked.item
  const place = placesOf(plan).find(p => p.place === key)
  const item = plan.items.find(i => i.id === (place?.item || key))
  const on = key ? shown[key] || at[key] : null
  const guest = picked.asks ? live?.crew?.asking.find(g => g.id === picked.asks) : null
  const order = picked.order ? live?.orders.find(o => o.id === picked.order) : null
  // A tall board gets a narrow card, so no black stands beside it.
  const design = Object.values(on?.board?.config?.designs || {})[0]
  const part = design && partOf(on.board.config, design)
  const width = part && part.h > part.w ? 'w-[17rem]' : 'w-[min(46%,34rem)] min-w-[17rem]'
  const title = picked.asks ? guest?.name || 'A customer' : picked.order ? 'Order ' + (order?.number || '') : on?.name || place?.name || item?.name || 'Nothing here'
  // Switched on here: the device itself is in front of the picture, under this card (Stage.jsx).
  const card = useRef(null)
  const seat = !!on?.seat
  // A kiosk is tall, and a till with customers says a lot: the card stands beside them where there is room.
  const serves = on?.takes === 'terminal' && !seats.asks[key] && !!live?.crew?.running
  const beside = (on?.takes === 'kiosk' || serves) && window.innerWidth >= 900
  const real = !live?.practice
  const own = real ? ownAt(live, key) : null
  useEffect(() => {
    if (!seat) return undefined
    const ro = new ResizeObserver(() => onTall({ above: beside ? 0 : card.current.offsetHeight + 12, beside: beside ? card.current.offsetWidth + 12 : 0 }))
    ro.observe(card.current)
    return () => ro.disconnect()
  }, [seat, beside, onTall])
  if (seat) {
    const device = real ? own : linked.has(key) ? at[key] : null
    return (
      <div ref={card} className={'absolute top-3 z-10 rounded-xl border bg-background shadow-lg ' + (!beside ? 'inset-x-3' : serves ? 'right-3 w-72' : 'right-3 w-80')} data-testid="scene-opened">
        <div className="flex items-center gap-2 pl-4 pr-1 min-h-[52px]">
          <p className="font-semibold text-sm min-w-0 truncate flex-1">{title}</p>
          {real && <Chip tone="due">Real {WORD[place.takes]}</Chip>}
          <SwitchOff onClick={() => { seats.turnOff(key); onClose() }} />
          <IconBtn icon={X} label="Close" onClick={onClose} />
        </div>
        {seats.asks[key] && <LinkCode key={key + (device?.id || '')} venueId={venueId} place={place} device={device} real={real} />}
        {serves && <AtMyTill inline={!beside} guests={live.crew.asking.filter(g => g.device_id === device?.id)} />}
      </div>
    )
  }
  return (
    <div className={'absolute right-3 top-3 z-10 rounded-xl border bg-background shadow-lg overflow-x-hidden overflow-y-auto max-h-[calc(100%-1.5rem)] ' + width} data-testid="scene-opened">
      <div className="flex items-center gap-2 pl-4 pr-1 min-h-[52px]">
        <p className="font-semibold text-sm min-w-0 truncate flex-1">{title}</p>
        {on && (canSwitch && !real && on.takes !== 'screen' ? <Doing device={on} works={works} /> : <ScreenState on={on} />)}
        <IconBtn icon={X} label="Close" onClick={onClose} />
      </div>
      {on?.kitchen && kitchenLink && <Fitted {...KITCHEN_SIZE}><KitchenScreen link={kitchenLink} id={on.id} name={on.name} /></Fitted>}
      {on?.board && <OpenBoard data={on.board} />}
      {place && !on && !((canScreen || canHang) && place.takes === 'screen') && <p className="px-4 pb-4 text-sm text-muted-foreground">{place.takes === 'screen' && live && !live.can_screens ? 'You need Menu screens access to see this screen.' : 'None of this venue\'s devices is here yet.'}</p>}
      {(canScreen || canHang) && (on || place)?.takes === 'screen' && <ScreenHere key={key} venueId={venueId} plan={plan} place={place} at={at} screen={on} placed={!!live.plan_version} canSet={canScreen} canHang={canHang} onGone={onClose} />}
      {on && !on.online && (real || !canSwitch) && on.takes !== 'screen' && <p className="px-4 pb-4 text-sm text-muted-foreground">{live?.practice ? 'Save a floor plan first, then it can be switched on here.' : 'It shows On when the device itself is running.'}</p>}
      {canSwitch && real && place && place.takes !== 'screen' && <OpenReal place={place} device={own} stands={on} starting={seats.starting.includes(key)} onStart={() => seats.turnOn(key)} />}
      {canSwitch && !real && place && place.takes !== 'screen' && <SwitchOn device={on} starting={seats.starting.includes(key)} onStart={o => seats.turnOn(key, o)} />}
      {guest && !guest.served && <div className="px-4 pb-4 space-y-2"><Wish guest={guest} /><p className="text-sm">Put it through on {at[Object.keys(at).find(p => at[p].id === guest.device_id)]?.name || 'your till'}.</p></div>}
      {picked.asks && (!guest || guest.served) && <p className="px-4 pb-4 text-sm">{guest ? 'Served.' : 'Gone.'}</p>}
      {order && <p className="px-4 pb-4 text-sm">{order.status === 'active' ? `${order.made} of ${count(order.dishes, 'dish', 'dishes')} made.` : 'Ready to collect.'}{order.type ? ' ' + order.type + '.' : ''}</p>}
      {picked.order && !order && <p className="px-4 pb-4 text-sm">Collected.</p>}
    </div>
  )
}

export default function LiveRestaurant() {
  const { venueId, venue, isLoading } = usePosVenue()
  if (!isLoading && !venueId) return <div className="h-full overflow-y-auto p-6"><EmptyPage icon={Store} title="No venue yet" text="Add a venue first, then its restaurant can be drawn." /></div>
  // Another venue starts afresh: its own plan, and nothing left open.
  return venueId ? <Restaurant key={venueId} venueId={venueId} venue={venue} /> : null
}

/** The picture over everything: [ref, whether it is, on and off]. Where the browser has no full screen it fills the window. */
function useFull() {
  const ref = useRef(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const left = () => { if (!(document.fullscreenElement || document.webkitFullscreenElement)) setFull(false) }
    for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(e, left)
    return () => { for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.removeEventListener(e, left) }
  }, [])
  function toggle() {
    const el = ref.current
    if (full) {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
      setFull(false)
      return
    }
    setFull(true)
    Promise.resolve((el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el)).catch(() => { /* the window it is */ })
  }
  return [ref, full, toggle]
}

function Restaurant({ venueId, venue }) {
  const api = useApi()
  useOwnModels()
  const perm = usePermission('pos_setup')
  const screensPerm = usePermission('screens')
  const { here, pin: anyPin } = usePracticePlace()
  const pin = here ? anyPin : null
  const [draft, setDraft] = useState(null)   // a plan opened here and not saved yet
  const [picked, setPicked] = useState(null)
  const [near, setNear] = useState('all')
  const [picksLevel, setLevel] = useState(null)   // the level seen: null as the plan opens, on the one with the door
  const [taken, setTaken] = useState({ above: 64, beside: 0 })     // what the card of a device in use takes of the picture
  const top = useRef(null)
  const [frame, full, onFull] = useFull()

  const { data: live, error } = useQuery({
    queryKey: ['scene', venueId], queryFn: () => api.get('/scene/venues/' + venueId), refetchInterval: PULL_MS,
  })
  const version = live?.plan_version
  const { data: saved, error: planError } = useQuery({
    queryKey: ['scene-plan', venueId, version], queryFn: () => api.get(`/scene/venues/${venueId}/plan`), enabled: !!version, staleTime: Infinity,
    // A newer plan is on its way: the one before it stays on the page until then.
    placeholderData: before => before,
  })
  const plan = draft || (!live ? null : version ? saved?.plan : SAMPLE_PLAN) || null
  const kitchens = live?.devices.some(d => d.kind === 'kds')
  const { data: kitchen } = useQuery({
    queryKey: ['scene-kitchen-link', venueId], queryFn: () => api.post('/scene/venues/' + venueId + '/kitchen-link', {}), enabled: !!kitchens, staleTime: 6 * 3600_000,
  })
  const links = useMemo(() => Object.fromEntries((live?.links || []).map(l => [l.place, l.device_id || l.screen_id])), [live?.links])
  // A venue with more screens than are drawn: those given a place come first.
  const boardIds = useMemo(() => {
    const given = new Set(Object.values(links))
    const all = (live?.screens || []).map(s => s.id)
    return [...all.filter(id => given.has(id)), ...all.filter(id => !given.has(id))].slice(0, MAX_BOARDS)
  }, [live?.screens, links])
  const boards = useQueries({
    queries: boardIds.map(id => ({
      queryKey: ['scene-board', venueId, id], queryFn: () => api.get(`/scene/venues/${venueId}/screens/${id}`), staleTime: BOARD_PULL_MS,
      // A board with order numbers on it follows them as the orders do.
      refetchInterval: q => (q.state.data?.config?.needs_orders ? PULL_MS : BOARD_PULL_MS),
    })),
    combine: list => Object.fromEntries(list.map((q, i) => [boardIds[i], q.data || null])),
  })
  const devices = useMemo(() => devicesOf(live, boards), [live?.screens, live?.devices, boards]) // eslint-disable-line react-hooks/exhaustive-deps
  const { at, linked, rest } = useMemo(() => (plan ? placeDevices(plan, devices, links) : { at: {}, linked: new Set(), rest: [] }), [plan, devices, links])
  // For practice the tills, kiosks and kitchen screens can be switched on here; at a live venue, real ones of their own.
  const canSwitch = !!(live?.can_play && version && !draft)
  const practice = !!live?.practice
  // A menu screen needs no device to hang here: it is set up in the picture, at a live venue too.
  const canScreen = !!live?.can_screens && screensPerm.canManage && !draft
  // Which of the venue's menu screens hangs at a place is said on the saved plan, as where each device is.
  const canHang = !!live?.can_screens && perm.canManage && !!version && !draft
  const places = useMemo(() => (plan ? placesOf(plan) : []), [plan])
  const seats = useSeats(venueId, places, canSwitch, live?.practice)
  // What hangs in the picture, then those the plan has no place for: they are in the list below it.
  const shown = useMemo(() => Object.fromEntries([
    ...Object.entries(at).filter(([, d]) => shows(d)), ...rest.filter(shows).map(d => ['more:' + d.id, d]),
    ...places.filter(p => seats.urls[p.place]).map(p => [p.place, { seat: seats.urls[p.place], takes: p.takes, name: (practice ? linked.has(p.place) && at[p.place] : ownAt(live, p.place))?.name || p.name, online: true, onCode: seats.onCode[p.place] }]),
  ]), [at, rest, places, linked, practice, live?.picture, seats.urls, seats.onCode]) // eslint-disable-line react-hooks/exhaustive-deps
  const inUse = picked && shown[picked.screen || picked.item]?.seat ? picked.screen || picked.item : null
  const using = useMemo(() => (inUse ? { place: inUse, ...taken } : null), [inUse, taken])

  const worksKey = (live?.crew?.works || []).join('|')
  const works = useMemo(() => new Set(worksKey.split('|')), [worksKey])

  // Tills and kiosks that are on, or that the simulated staff and customers use: their screens are lit, not shown.
  const onKey = Object.entries(at).filter(([, d]) => !shows(d) && (d.online || works.has(d.id))).map(([place]) => place).sort().join('|')
  const on = useMemo(() => new Set(onKey.split('|')), [onKey])

  // The tills in use here, whose staff step aside, and where each order was made.
  const takenKey = places.filter(p => p.takes === 'terminal' && seats.urls[p.place]).map(p => p.place).join('|')
  const takenTills = useMemo(() => (takenKey ? takenKey.split('|') : []), [takenKey])
  const orders = useMemo(() => {
    const placeOf = Object.fromEntries([...Object.entries(at).map(([place, d]) => [d.id, place]), ...(live?.picture || []).map(d => [d.id, d.place])])
    const who = Object.fromEntries((live?.crew?.asking || []).filter(g => g.served).map(g => [g.served.check_id, g.id]))
    return live?.orders.map(o => ({ ...o, place: placeOf[o.device_id] || null, guest: who[o.id] || null }))
  }, [live?.orders, live?.picture, live?.crew?.asking, at])
  const asking = useMemo(() => (live?.crew?.asking || []).filter(g => !g.served).map(g => ({ id: g.id, place: Object.keys(at).find(p => at[p].id === g.device_id) })), [live?.crew?.asking, at])

  // At a practice copy a tapped device is yours at once, unless someone else has it.
  function pick(tapped) {
    // A row of menu screens tapped where none hangs yet: its first free place.
    const free = tapped?.item && (canScreen || canHang) ? places.find(p => p.item === tapped.item && p.takes === 'screen' && !at[p.place]) : null
    const next = free ? { screen: free.place } : tapped
    setPicked(next)
    const place = next?.screen || next?.item
    const d = canSwitch && practice && place ? at[place] : null
    if (d && d.takes !== 'screen' && !seats.urls[place] && (!d.online || d.yours)) seats.turnOn(place)
  }
  const level = plan && (picksLevel === 'all' || plan.levels.some(l => l.id === picksLevel) ? picksLevel : plan.spots?.door?.[2] || groundOf(plan))
  // From the list below the picture: its level comes with it.
  const show = place => {
    const on = places.find(p => p.place === place)?.level
    if (on && level !== 'all') setLevel(on)
    pick({ screen: place })
    top.current?.scrollTo({ top: 0 })
  }
  function lookNear(name) {
    setNear(name)
    const on = plan.looks?.find(l => l.name === name)?.level
    if (on) setLevel(on)
  }

  function look(next) { setDraft(next); setPicked(null); setNear('all'); setLevel(null); top.current?.scrollTo({ top: 0 }) }

  const cooking = (live?.orders || []).filter(o => o.status === 'active').length
  const says = !live ? 'Looking at the venue...' : (cooking ? count(cooking, 'order', 'orders') : 'No orders') + ' in the kitchen.'
  const looks = plan?.looks || []
  // Those that can be used are in the list above it.
  const hung = Object.entries(shown).filter(([key, d]) => !(canSwitch && practice && d.takes !== 'screen' && places.some(p => p.place === key)))
  const bare = canScreen || canHang ? places.filter(p => p.takes === 'screen' && !at[p.place]) : []

  return (
    <div className="h-full overflow-y-auto" ref={top}>
      <PageHeader icon={Store} title="Live restaurant" says={says}>
        <ViewOnly perm={perm} />
        {looks.length > 0 && <Segmented label="How close" value={near} onChange={lookNear} testid="scene-near" options={[{ value: 'all', label: 'Whole floor' }, ...looks.map(l => ({ value: l.name, label: l.name }))]} />}
      </PageHeader>
      <div className="px-4 pb-6 space-y-4 office:px-6">
        <ErrorNote error={error || planError || seats.error} />
        {draft && <DraftPlan venueId={venueId} venue={venue} draft={draft} live={live} onDone={() => look(null)} />}
        {/* kit-ok: the picture itself, full screen; it can't be moved into a window without its devices starting again */}
        <div ref={frame} className={full ? 'fixed inset-0 z-50 bg-black' : 'relative min-h-[440px]'}>
          {plan && <Stage plan={plan} brand={live?.brand} level={level} onLevel={id => { setLevel(id); if (near !== 'all') setNear('all') }} orders={orders} taken={takenTills} asking={asking} shown={shown} on={on} kitchenLink={kitchen?.url} look={looks.find(l => l.name === near) || null} using={using} full={full} onFull={onFull} onPick={pick} />}
          {picked && plan && <Opened works={works} venueId={venueId} canSwitch={canSwitch} canScreen={canScreen} canHang={canHang} seats={seats} onTall={setTaken} linked={linked} picked={picked} at={at} shown={shown} plan={plan} live={live} kitchenLink={kitchen?.url} onClose={() => setPicked(null)} />}
        </div>
        {live?.crew && <Crew venueId={venueId} crew={live.crew} can={!!live.can_play} onStart={() => top.current?.scrollTo({ top: 0 })} />}
        {canSwitch && !practice && places.some(p => p.takes !== 'screen') && (
          <Section title="Use a real device here" hint={`Pick a place and open a till, a kiosk or a kitchen screen of your own there. It is real: what you sell on it counts and goes to the kitchen at ${venue?.name || 'this venue'}. The devices in the restaurant carry on as they are.`} testid="scene-real-devices">
            <div className="flex flex-wrap gap-2">
              {places.filter(p => p.takes !== 'screen').map(p => <Btn key={p.place} onClick={() => show(p.place)} aria-pressed={picked?.screen === p.place}>{p.name} {seats.urls[p.place] ? <Chip tone="due">{ownAt(live, p.place)?.name || 'Open'}</Chip> : ownAt(live, p.place) && <Chip tone="plain">{ownAt(live, p.place).name}</Chip>}</Btn>)}
            </div>
          </Section>
        )}
        {canSwitch && practice && (
          <Section title="Devices you can use" hint={'This is for practice. Tap a till, a kiosk or a kitchen screen, here or in the picture, and it opens for you to use. ' + (pin ? 'Sign in to a till with PIN ' + pin + ', or with your own. ' : '') + 'Others can open this page too and each take a device: you all work in the same restaurant.'} testid="scene-switch">
            <div className="flex flex-wrap gap-2">
              {places.filter(p => p.takes !== 'screen').map(p => <Btn key={p.place} onClick={() => show(p.place)} aria-pressed={picked?.screen === p.place}>{at[p.place]?.name || p.name} <Doing seat={seats.urls[p.place]} device={at[p.place]} works={works} /></Btn>)}
            </div>
          </Section>
        )}
        <Section title={'Screens at ' + (venue?.name || 'this venue')} hint={'Tap one to see what it shows now. ' + (canSwitch && !practice ? 'Looking changes nothing at the venue.' : 'Nothing at the venue changes from here.')} testid="scene-screens">
          {live && !live.can_screens && <Note tone="info">You need Menu screens access to see the menu screens.</Note>}
          {live && !hung.length && !bare.length && <EmptyPage icon={MonitorOff} title="No screens to show" text="Link a menu screen or a kitchen screen at this venue and it appears on the wall." />}
          {hung.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {hung.map(([key, on]) => <Btn key={key} onClick={() => show(key)} aria-pressed={picked?.screen === key}>{on.name} <ScreenState on={on} /></Btn>)}
            </div>
          )}
          {bare.length > 0 && (
            <div className="space-y-2" data-testid="scene-bare-screens">
              <p className="text-sm">Nothing hangs here yet. Pick a place, then one of your menu screens for it, or a new one. No TV needed.</p>
              <div className="flex flex-wrap gap-2">
                {bare.map(p => <Btn key={p.place} onClick={() => show(p.place)} aria-pressed={picked?.screen === p.place}><Plus className="w-4 h-4" /> {p.name}</Btn>)}
              </div>
            </div>
          )}
        </Section>
        {live && !draft && <Practice version={version} canManage={perm.canManage} />}
        {perm.canManage && live && !draft && <FloorPlan venueId={venueId} venue={venue} live={live} saved={version ? saved : null} onOpen={look} />}
        {perm.canManage && live && !draft && version && plan && <PlaceLinks key={version} venueId={venueId} plan={plan} live={live} devices={devices} links={links} at={at} linked={linked} onMove={moved => Promise.all(moved.filter(p => seats.urls[p]).map(seats.turnOff))} />}
      </div>
    </div>
  )
}
