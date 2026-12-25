// src/pages/LiveRestaurant.jsx
//
// The restaurant scene (/live-restaurant, a prototype: docs/RESTAURANT_SCENE.md):
// the venue's floor as isometric pixel art, with its real menu boards and
// kitchen screens on the walls and a guest for each counter order in the
// kitchen. It only watches: nothing at the venue changes from here.
//
// The floor is the sample restaurant until a plan's file is opened; that file
// stays in this browser. Screens go on the plan's in order (the first menu
// screen on the first of its menu screens), until a plan can say which is which.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { FileUp, MonitorOff, Store, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Section, Segmented } from '@/components/kit'
import { usePosVenue } from '@/components/pos/shared'
import Stage from '@/components/scene/Stage'
import { Board, KITCHEN_SIZE, KitchenScreen, useBoardNow } from '@/components/scene/live'
import { SAMPLE_PLAN } from '@shared/scene/plans/sample.js'
import { checkPlan } from '@shared/scene/plan.js'

const PULL_MS = 3000
const BOARD_PULL_MS = 30_000
const MAX_BOARDS = 12
const planKey = venueId => 'maca_scene_plan_' + venueId

function keptPlan(venueId) {
  try {
    const plan = JSON.parse(localStorage.getItem(planKey(venueId)))
    return plan && !checkPlan(plan) ? plan : null
  } catch { return null }
}

const count = (n, one, many) => (n === 1 ? '1 ' + one : n + ' ' + many)

/** What is on each screen of the plan: the venue's own, in order. */
function hang(plan, live, boards) {
  const shown = {}
  if (!live) return shown
  const menus = []
  const numbers = []
  live.screens.forEach((s, i) => { const b = boards[i]; (b?.config?.needs_orders ? numbers : menus).push({ id: s.id, name: s.name, online: s.online, board: b || null }) })
  const kitchens = live.devices.filter(d => d.kind === 'kds').map(d => ({ id: d.id, name: d.name, online: d.online, kitchen: true }))
  const next = { menuScreens: menus, statusScreen: numbers, screen: kitchens }
  // Kitchen screens on the walls that can be seen come first.
  const facing = i => (i.faces === 'west' || i.faces === 'south' ? 0 : 1)
  for (const item of [...plan.items].sort((a, b) => (a.kind === 'screen' && b.kind === 'screen' ? facing(a) - facing(b) : 0))) {
    if (item.kind === 'menuScreens') for (let n = 1; n <= (item.options?.count || 3); n += 1) { const on = menus.shift(); if (on) shown[item.id + ':' + n] = on }
    else if (next[item.kind]) { const on = next[item.kind].shift(); if (on) shown[item.id] = on }
  }
  // Those the plan has no place for are still in the list below the picture.
  for (const on of [...menus, ...numbers, ...kitchens]) shown['more:' + on.id] = on
  return shown
}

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
    <div ref={box} className="w-full overflow-hidden bg-black flex justify-center" style={{ height: wide ? h * s : 200 }}>
      <div style={{ width: w * s, height: h * s }}><div style={{ width: w, height: h, transform: `scale(${s})`, transformOrigin: '0 0' }}>{children}</div></div>
    </div>
  )
}

function OpenBoard({ data }) {
  const now = useBoardNow(data.config)
  return <Fitted w={now?.design?.width || 1920} h={now?.design?.height || 1080}><Board {...data} design={now?.design} from={now?.from} /></Fitted>
}

const State = ({ online }) => <Chip tone={online ? 'done' : 'plain'}>{online ? 'On' : 'Off'}</Chip>

function Opened({ picked, shown, plan, live, kitchenLink, onClose }) {
  const item = plan.items.find(i => i.id === (picked.item || picked.screen?.split(':')[0]))
  const on = picked.screen ? shown[picked.screen] : null
  const order = picked.order ? live?.orders.find(o => o.id === picked.order) : null
  const tills = plan.items.filter(i => i.kind === 'till')
  const device = picked.item && item?.kind === 'till' ? live?.devices.filter(d => d.kind === 'terminal')[tills.indexOf(item)]
    : item?.kind === 'kiosk' ? live?.devices.filter(d => d.kind === 'kiosk')[plan.items.filter(i => i.kind === 'kiosk').indexOf(item)] : null
  // A tall board gets a narrow card, so no black stands beside it.
  const tall = Object.values(on?.board?.config?.designs || {})[0]
  const width = tall && tall.height > tall.width ? 'w-[17rem]' : 'w-[min(46%,34rem)] min-w-[17rem]'
  const title = picked.order ? 'Order ' + (order?.number || '') : on?.name || device?.name || item?.name || 'Nothing here'
  return (
    <div className={'absolute right-3 top-3 z-10 rounded-xl border bg-background shadow-lg overflow-hidden ' + width} data-testid="scene-opened">
      <div className="flex items-center gap-2 pl-4 pr-1 min-h-[52px]">
        <p className="font-semibold text-sm min-w-0 truncate flex-1">{title}</p>
        {(on || device) && <State online={(on || device).online} />}
        <IconBtn icon={X} label="Close" onClick={onClose} />
      </div>
      {on?.kitchen && kitchenLink && <Fitted {...KITCHEN_SIZE}><KitchenScreen link={kitchenLink} id={on.id} name={on.name} /></Fitted>}
      {on?.board && <OpenBoard data={on.board} />}
      {picked.screen && !on && !device && <p className="px-4 pb-4 text-sm text-muted-foreground">No screen of this venue is here yet.</p>}
      {order && <p className="px-4 pb-4 text-sm">{order.status === 'active' ? `${order.made} of ${count(order.dishes, 'dish', 'dishes')} made.` : 'Ready to collect.'}{order.type ? ' ' + order.type + '.' : ''}</p>}
      {picked.order && !order && <p className="px-4 pb-4 text-sm">Collected.</p>}
    </div>
  )
}

export default function LiveRestaurant() {
  const api = useApi()
  const { venueId, venue, isLoading } = usePosVenue()
  const [own, setOwn] = useState(null)
  const [planError, setPlanError] = useState(null)
  const [picked, setPicked] = useState(null)
  const [near, setNear] = useState('all')
  const file = useRef(null)
  const top = useRef(null)
  useEffect(() => { setOwn(venueId ? keptPlan(venueId) : null); setPicked(null); setNear('all'); setPlanError(null) }, [venueId])
  const plan = own || SAMPLE_PLAN

  const { data: live, error } = useQuery({
    queryKey: ['scene', venueId], queryFn: () => api.get('/scene/venues/' + venueId), enabled: !!venueId, refetchInterval: PULL_MS,
  })
  const kitchens = live?.devices.some(d => d.kind === 'kds')
  const { data: kitchen } = useQuery({
    queryKey: ['scene-kitchen-link', venueId], queryFn: () => api.post('/scene/venues/' + venueId + '/kitchen-link', {}), enabled: !!venueId && !!kitchens, staleTime: 6 * 3600_000,
  })
  const boardIds = (live?.screens || []).slice(0, MAX_BOARDS).map(s => s.id)
  const boards = useQueries({
    queries: boardIds.map(id => ({
      queryKey: ['scene-board', venueId, id], queryFn: () => api.get(`/scene/venues/${venueId}/screens/${id}`), staleTime: BOARD_PULL_MS,
      // A board with order numbers on it follows them as the orders do.
      refetchInterval: q => (q.state.data?.config?.needs_orders ? PULL_MS : BOARD_PULL_MS),
    })),
    combine: list => list.map(q => q.data || null),
  })
  const shown = useMemo(() => hang(plan, live, boards), [plan, live?.screens, live?.devices, boards]) // eslint-disable-line react-hooks/exhaustive-deps

  async function openPlan(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      const text = await f.text()
      const wrong = checkPlan(JSON.parse(text))
      if (wrong) return setPlanError(new Error(wrong))
      localStorage.setItem(planKey(venueId), text)
      setOwn(JSON.parse(text)); setPlanError(null); setPicked(null); setNear('all')
    } catch { setPlanError(new Error('This file can\'t be read as a floor plan.')) }
  }
  function useSample() {
    localStorage.removeItem(planKey(venueId))
    setOwn(null); setPicked(null); setNear('all')
  }

  const cooking = (live?.orders || []).filter(o => o.status === 'active').length
  const says = !live ? 'Looking at the venue...' : (cooking ? count(cooking, 'order', 'orders') : 'No orders') + ' in the kitchen.'
  const looks = plan.looks || []
  const hung = Object.entries(shown)

  if (!isLoading && !venueId) return <div className="h-full overflow-y-auto p-6"><EmptyPage icon={Store} title="No venue yet" text="Add a venue first, then its restaurant can be drawn." /></div>
  return (
    <div className="h-full overflow-y-auto" ref={top}>
      <PageHeader icon={Store} title="Live restaurant" says={says}>
        {looks.length > 0 && <Segmented label="How close" value={near} onChange={setNear} testid="scene-near" options={[{ value: 'all', label: 'Whole floor' }, ...looks.map(l => ({ value: l.name, label: l.name }))]} />}
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={openPlan} data-testid="scene-plan-file" />
        {own ? <Btn onClick={useSample}>Use the sample floor</Btn> : <Btn onClick={() => file.current?.click()} disabled={!venueId}><FileUp className="w-4 h-4" /> Open a floor plan</Btn>}
      </PageHeader>
      <div className="px-4 pb-6 space-y-4 office:px-6">
        <ErrorNote error={error || planError} />
        <div className="relative">
          <Stage plan={plan} orders={live?.orders} shown={shown} kitchenLink={kitchen?.url} look={looks.find(l => l.name === near) || null} onPick={setPicked} />
          {picked && <Opened picked={picked} shown={shown} plan={plan} live={live} kitchenLink={kitchen?.url} onClose={() => setPicked(null)} />}
        </div>
        <Section title={'Screens at ' + (venue?.name || 'this venue')} hint="Tap one to see what it shows now. Nothing at the venue changes from here." testid="scene-screens">
          {live && !live.can_screens && <Note tone="info">You need Screens access to see the menu screens.</Note>}
          {live && !hung.length && <EmptyPage icon={MonitorOff} title="No screens to show" text="Link a menu screen or a kitchen screen at this venue and it appears on the wall." />}
          {hung.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {hung.map(([key, on]) => <Btn key={key} onClick={() => { setPicked({ screen: key }); top.current?.scrollTo({ top: 0 }) }} aria-pressed={picked?.screen === key}>{on.name} <State online={on.online} /></Btn>)}
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}
