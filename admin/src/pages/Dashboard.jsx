// src/pages/Dashboard.jsx
// The Overview page — a tile-based home page (migration 093). Existing
// fixed sections (the person's pins, today's stats, upcoming bookings,
// venues status) are now tiles like any other; two H&S status tiles are
// also available. The Your pins tile shows the person's own pins, kept on
// the server (components/home/Pins.jsx, migration 272). Layout control (add/remove/reorder/resize)
// and per-role visibility mirror the H&S Dashboard's widget system and
// the Nav Designer's per-role hiding, respectively — see
// dashboardTiles.js for the API side.

import { lazy, Suspense, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, addDays } from 'date-fns'
import { Check as Tick, Loader2, Pencil, Plus, Store, Users } from 'lucide-react'
import { lastTried } from '@/hooks/lastTried'
import { useApi } from '@/lib/api'
import { inRole } from '@/components/InRole'
import { cn, formatTime, STATUS_COLOURS, STATUS_LABELS } from '@/lib/utils'
import { MIN_ROWS, MAX_ROWS, rowSpanFor, heightForRows, gridStyle } from '@/lib/dashboardGrid'
import { LayoutCard, growingRows } from '@/components/dashboards/LayoutCard'
import { seenByWords } from '@/components/dashboards/dashboardWords'
import { RoleVisibilityModal } from '@/components/dashboards/RoleVisibilityModal'
import { NoAccess } from '@/components/dashboards/widgetTypes'
import { AllergenLookup } from '@/components/menus/AllergenMatrix'
import PinStrip from '@/components/home/Pins'
import { Btn, Chip, EmptyPage, ErrorNote, Modal, PageHeader } from '@/components/kit'
import { shortDay } from '../../../shared/checklistDue.js'

// The stock tile (inventory phase 6b, stock's): its code loads only when the Overview has it.
const StockOverviewTile = lazy(() => import('@/components/stock/OverviewTile'))

// Client-side mirror of the server's TILE_CATALOG defaults, used as a
// fallback for label/icon/sizing before the catalog query resolves (and
// for viewers who can't call the manage-only /dashboard-tiles/catalog
// endpoint at all).
const TILE_META = {
  quick_access:      { label: 'Your pins', default_col_span: 4, default_height_px: 200 },
  stats_today:       { label: 'Bookings today', default_col_span: 4, default_height_px: 180 },
  upcoming_bookings: { label: 'Next to arrive', default_col_span: 2, default_height_px: 420 },
  venues_status:     { label: 'Venues', default_col_span: 2, default_height_px: 280 },
  hs_today_status:   { label: 'H&S checks today', default_col_span: 2, default_height_px: 240 },
  hs_week_status:    { label: 'H&S checks this week', default_col_span: 2, default_height_px: 240 },
  allergen_lookup:   { label: 'Allergy check', default_col_span: 2, default_height_px: 480 },
  stock_status:      { label: 'Stock', default_col_span: 2, default_height_px: 320 },
}

// ── H&S status helpers ───────────────────────────────────────────────────────

const HS_STATUS = {
  green:    { dot: 'bg-emerald-600', tone: 'done', label: 'All done' },
  amber:    { dot: 'bg-amber-500',   tone: 'due',  label: 'Some to do' },
  red:      { dot: 'bg-red-600',     tone: 'late', label: 'Late or out of range' },
  grey:     { dot: 'bg-gray-300',    tone: 'plain', label: 'Nothing set up' },
  upcoming: { dot: 'border border-gray-400', tone: 'plain', label: 'To come' },
  closed:   { dot: 'bg-slate-400',   tone: 'plain', label: 'Closed' },
}

function mondayOfWeek(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z')
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d.toISOString().slice(0, 10)
}

// Four columns from 900 px, a tablet on its side included, so a card's width is
// what its layout says it is. Under that the page has 2 (sm) or one, and a card
// spans no more columns than there are.
const COLUMNS = 'grid-cols-1 sm:grid-cols-2 min-[900px]:grid-cols-4'
const SPAN_CLASSES = {
  1: 'col-span-1',
  2: 'col-span-1 sm:col-span-2',
  3: 'col-span-1 sm:col-span-2 min-[900px]:col-span-3',
  4: 'col-span-1 sm:col-span-2 min-[900px]:col-span-4',
}

const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

// ── Tile bodies ──────────────────────────────────────────────────────────────

function StatsTodayBody({ bookings, covers, paid, upcoming }) {
  const stat = (label, value) => (
    <div className="rounded-lg border bg-background px-4 py-3">
      <p className="text-2xl font-extrabold tabular-nums">{value}</p>
      <p className="text-sm">{label}</p>
    </div>
  )
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {stat(bookings === 1 ? 'booking' : 'bookings', bookings)}
      {stat(covers === 1 ? 'guest' : 'guests', covers)}
      {stat('still to come', upcoming)}
      {stat('paid in deposits', '£' + paid.toFixed(2))}
    </div>
  )
}

function UpcomingBookingsBody({ upcoming }) {
  if (!upcoming.length) return <p className="text-sm text-muted-foreground">Nobody else is booked today.</p>
  return (
    <ul className="rounded-lg border bg-background divide-y overflow-hidden">
      {upcoming.map(b => (
        <li key={b.id} className="flex items-center gap-4 px-4 py-3">
          <span className="w-12 text-sm font-extrabold tabular-nums">{formatTime(b.starts_at)}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold break-words">{b.guest_name}, {b.covers}</span>
            <span className="block text-sm text-muted-foreground break-words">{[b.venue_name, b.table_label].filter(Boolean).join(', ')}</span>
          </span>
          <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', STATUS_COLOURS[b.status])}>{STATUS_LABELS[b.status]}</span>
        </li>
      ))}
    </ul>
  )
}

function VenuesStatusBody({ venues }) {
  return (
    <ul className="rounded-lg border bg-background divide-y overflow-hidden">
      {venues.map(v => (
        <li key={v.id} className="px-4 py-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold break-words">{v.name}</span>
          <span className="text-muted-foreground">{Number(v.table_count) === 1 ? '1 table' : (v.table_count || 0) + ' tables'}</span>
          {!v.is_active && <Chip tone="due">Hidden from guests</Chip>}
          {v.is_training && <Chip tone="info">Training</Chip>}
        </li>
      ))}
    </ul>
  )
}

function HsTodayStatusBody({ api }) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-hs-status-today', today],
    queryFn: () => api.get(`/dashboard-tiles/hs-status?from=${today}&to=${today}&today=${today}`),
  })

  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  const day = data?.days?.[0]
  if (!day) return null
  const style = HS_STATUS[day.status]
  const multiVenue = day.venues.length > 1

  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Chip tone={style.tone}>{style.label}</Chip>
        {day.expected > 0 && <span>{day.completed} of {day.expected} checks done</span>}
      </p>
      <div className="space-y-3">
        {day.venues.map(v => {
          const checklists = v.checklists ?? []
          const categories = v.categories ?? []
          if (checklists.length === 0 && categories.length === 0) return null
          return (
            <div key={v.venue_id} className="space-y-1">
              {multiVenue && (
                <p className="text-sm font-semibold break-words">{v.venue_name}{v.closed ? ', closed' : ''}</p>
              )}
              {!multiVenue && v.closed && (
                <p className="text-xs text-muted-foreground">Closed today, so the daily checks aren&apos;t needed.</p>
              )}
              {checklists.map(c => (
                <div key={c.id} className={cn('flex items-center gap-2 text-sm', c.not_required && !c.completed && 'opacity-60')}>
                  <span className={cn('w-2 h-2 rounded-full shrink-0', c.completed ? 'bg-emerald-500' : 'bg-gray-300')} />
                  <span className="flex-1 min-w-0 break-words">{c.name}</span>
                  <span className="text-sm text-muted-foreground shrink-0">{c.completed ? 'Done' : c.not_required ? 'Not needed' : c.due === 'late' ? 'Late' : c.counts ? 'Not done' : 'By ' + shortDay(c.do_by)}</span>
                </div>
              ))}
              {categories.map(cat => {
                const cStyle = HS_STATUS[cat.status]
                return (
                  <div key={cat.key} className="flex items-center gap-2 text-sm">
                    <span className={cn('w-2 h-2 rounded-full shrink-0', cStyle.dot)} />
                    <span className="flex-1 min-w-0 break-words">{cat.label}</span>
                    <span className="text-sm text-muted-foreground shrink-0">{cat.summary ?? cat.completed + ' of ' + cat.expected}</span>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function HsWeekStatusBody({ api }) {
  const today = format(new Date(), 'yyyy-MM-dd')
  const weekStart = mondayOfWeek(today)
  const weekEnd = addDays(new Date(weekStart + 'T00:00:00Z'), 6).toISOString().slice(0, 10)

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-hs-status-week', weekStart],
    queryFn: () => api.get(`/dashboard-tiles/hs-status?from=${weekStart}&to=${weekEnd}&today=${today}`),
  })

  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  const days = data?.days ?? []
  const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  return (
    // 24 px a day: the whole week fits the card at the height it comes with.
    <ul>
      {days.map((day, i) => {
        const style = HS_STATUS[day.status]
        return (
          <li key={day.date} className="h-6 flex items-center gap-3 text-sm" data-testid="hs-week-day">
            <span className="w-10 font-semibold">{dayLabels[i]}</span>
            <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', style.dot)} />
            <span className="flex-1 min-w-0 truncate">{style.label}</span>
            {day.expected > 0 && <span className="text-muted-foreground tabular-nums whitespace-nowrap">{day.completed} of {day.expected}</span>}
          </li>
        )
      })}
    </ul>
  )
}

// ── Add a card ──────────────────────────────────────────────────

function AddTileModal({ catalog, existingTypes, onClose, onAdd, isSaving, error }) {
  const available = catalog.filter(t => !existingTypes.includes(t.tile_type))
  return (
    <Modal title="Add a card" onClose={onClose} dirty={false}>
      {!available.length && <p className="text-sm">Every card is on the Overview already.</p>}
      <div className="grid gap-2">
        {available.map(t => <Btn key={t.tile_type} className="justify-start" disabled={isSaving} onClick={() => onAdd(t.tile_type)}>{TILE_META[t.tile_type]?.label ?? t.label}</Btn>)}
      </div>
      <ErrorNote error={error} />
    </Modal>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

function Dashboard() {
  const api = useApi()
  const qc  = useQueryClient()
  const navigate = useNavigate()
  const today = format(new Date(), 'yyyy-MM-dd')

  const [editing, setEditing] = useState(false)
  const [addTileOpen, setAddTileOpen] = useState(false)
  const [visibilityFor, setVisibilityFor] = useState(null) // tile row or null
  const [newId, setNewId] = useState(null) // the card just added: the page goes to it

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const canManage = me?.permissions?.dashboard === 'manage' || me?.is_platform_admin
  // The two cards about bookings read a route of the Bookings area.
  const seesBookings = !!me?.is_platform_admin || (me?.permissions?.bookings ?? 'none') !== 'none'

  const { data: venues = [], isSuccess: venuesLoaded, error: venuesError } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  const { data: todaysBookings = [], isSuccess: bookingsRead, error: bookingsError } = useQuery({
    queryKey: ['bookings-today', today],
    queryFn:  () => api.get(`/bookings?date=${today}&status=confirmed&limit=200`),
    enabled:  !!me && seesBookings,
  })

  const { data: catalog = [] } = useQuery({
    queryKey: ['dashboard-tile-catalog'],
    queryFn:  () => api.get('/dashboard-tiles/catalog'),
    enabled:  canManage,
  })
  const { data: fullTiles = [], isSuccess: tilesRead, error: tilesError } = useQuery({
    queryKey: ['dashboard-tiles'],
    queryFn:  () => api.get('/dashboard-tiles'),
    enabled:  canManage && editing,
  })
  const { data: roles = [] } = useQuery({
    queryKey: ['access-roles'],
    queryFn:  () => api.get('/access/roles'),
    enabled:  canManage && editing,
  })

  const tiles = editing && canManage ? fullTiles : (me?.dashboard_tiles ?? [])

  // Handed back, so a change is busy until the page has read it again: a
  // second tap on "Yes, take it off" would ask for a card that has gone.
  const invalidateTiles = () => {
    qc.invalidateQueries({ queryKey: ['me'] })
    return qc.invalidateQueries({ queryKey: ['dashboard-tiles'] })
  }
  const addTile = useMutation({
    mutationFn: (tile_type) => api.post('/dashboard-tiles', { tile_type }),
    onSuccess: row => { setAddTileOpen(false); setNewId(row.id); return invalidateTiles() },
  })
  const removeTile = useMutation({
    mutationFn: (id) => api.delete(`/dashboard-tiles/${id}`),
    onSuccess: invalidateTiles,
  })
  const patchTile = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/dashboard-tiles/${id}`, body),
    onSuccess: () => { setVisibilityFor(null); return invalidateTiles() },
  })
  const reorderTiles = useMutation({
    mutationFn: (ids) => api.patch('/dashboard-tiles/reorder', { ids }),
    onSuccess: invalidateTiles,
  })

  function moveTile(idx, dir) {
    const next = [...tiles]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return
    ;[next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    reorderTiles.mutate(next.map(t => t.id))
  }

  // A training venue's bookings are in the list, by their venue's name, not in the totals (services/training.js).
  const training = venues.filter(v => v.is_training).map(v => v.id)
  const counted = training.length < venues.length ? todaysBookings.filter(b => !training.includes(b.venue_id)) : todaysBookings
  const totalCovers  = counted.reduce((s, b) => s + b.covers, 0)
  // payment_amount is a numeric, sent as a string in pounds: added as text it
  // made '025.00' and toFixed() then threw.
  const totalRevenue = counted.reduce((s, b) => s + (Number(b.payment_amount) || 0), 0)
  const stillToCome = useMemo(() => todaysBookings
    .filter(b => new Date(b.starts_at) > new Date())
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)), [todaysBookings])

  function renderTileBody(tileType) {
    if (tileType === 'stats_today' || tileType === 'upcoming_bookings') {
      if (me && !seesBookings) return <NoAccess meta={{ module: 'bookings' }} />
      if (bookingsError) return <ErrorNote error={bookingsError} />
      if (!bookingsRead) return <Spinner />
    }
    switch (tileType) {
      case 'quick_access':      return <PinStrip />
      case 'stats_today':       return <StatsTodayBody bookings={counted.length} covers={totalCovers} paid={totalRevenue} upcoming={stillToCome.filter(b => counted.includes(b)).length} />
      case 'upcoming_bookings': return <UpcomingBookingsBody upcoming={stillToCome.slice(0, 8)} />
      case 'venues_status':     return venuesError ? <ErrorNote error={venuesError} /> : venuesLoaded ? <VenuesStatusBody venues={venues} /> : <Spinner />
      case 'hs_today_status':   return <HsTodayStatusBody api={api} />
      case 'hs_week_status':    return <HsWeekStatusBody api={api} />
      case 'allergen_lookup':   return <AllergenLookup storeKey="maca_allergen_lookup_overview" />
      case 'stock_status':      return <Suspense fallback={null}><StockOverviewTile /></Suspense>
      default:                  return null
    }
  }

  // The last thing tried, when it failed. Adding a card and taking one off say so in their own window and question.
  const last = lastTried(reorderTiles, patchTile, addTile, removeTile)
  const problem = (editing ? tilesError : null) ?? (last === reorderTiles || (last === patchTile && !visibilityFor) ? last.error : null)
  // One filled button: Done, or adding the first card.
  const empty = tilesRead && tiles.length === 0
  const addCard = <Btn kind={empty ? 'main' : 'plain'} onClick={() => { addTile.reset(); setAddTileOpen(true) }}><Plus className="w-4 h-4" /> Add a card</Btn>
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Overview" says={editing ? 'Each change is kept as you make it, for everyone.' : format(new Date(), 'EEEE d MMMM')}>
        {canManage && (editing
          ? <>{addCard}<Btn kind={empty ? 'plain' : 'main'} onClick={() => { setEditing(false); setNewId(null) }}><Tick className="w-4 h-4" /> Done</Btn></>
          : <Btn onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /> Change the layout</Btn>)}
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10 space-y-4">
        <ErrorNote error={problem} />
        {venuesLoaded && venues.length === 0 && (me?.is_platform_admin || me?.permissions?.venues === 'manage') && (
          <EmptyPage icon={Store} title="Set up your first venue" testid="overview-first-venue"
            text="Step by step: the venue, your brand and theme, the menu from photos or a PDF, opening hours and tables.">
            <Btn kind="main" onClick={() => navigate('/new-location')}>Start</Btn>
          </EmptyPage>
        )}
        {tiles.length === 0 && !editing && me && <p className="text-sm text-muted-foreground">Nothing here yet.{canManage && ' Tap Change the layout to add cards.'}</p>}
        <div className={COLUMNS} style={{ ...gridStyle(), ...(editing && growingRows) }}>
          {tiles.map((tile, i) => {
            const meta = TILE_META[tile.tile_type]
            if (!meta) return null
            const colSpan = Math.min(tile.col_span ?? meta.default_col_span, 4), rows = rowSpanFor(tile.height_px ?? meta.default_height_px)
            const patch = body => patchTile.mutate({ id: tile.id, ...body })
            return (
              <LayoutCard key={tile.id} type={tile.tile_type} className={SPAN_CLASSES[colSpan]} style={{ gridRow: `span ${rows}` }}
                title={tile.title_override || meta.label} defaultTitle={meta.label} isCustom={!!tile.title_override} maxLength={100}
                editing={editing} from="the Overview" isFirst={i === 0} isLast={i === tiles.length - 1} colSpan={colSpan} columns={4} rows={rows}
                isNew={tile.id === newId}
                isRemoving={removeTile.isPending && removeTile.variables === tile.id} removeError={removeTile.variables === tile.id ? removeTile.error : null} onKeep={removeTile.reset}
                isRenaming={patchTile.isPending && patchTile.variables?.id === tile.id && 'title_override' in patchTile.variables}
                onRename={title_override => patch({ title_override })}
                onMoveUp={() => moveTile(i, -1)} onMoveDown={() => moveTile(i, 1)} onRemove={() => removeTile.mutate(tile.id)}
                onResizeWidth={delta => patch({ col_span: Math.min(4, Math.max(1, colSpan + delta)) })}
                onResizeRows={n => patch({ height_px: heightForRows(Math.min(MAX_ROWS, Math.max(MIN_ROWS, n))) })}
                settings={<Btn onClick={() => { patchTile.reset(); setVisibilityFor(tile) }}><Users className="w-4 h-4" /> Seen by: {seenByWords(tile.hidden_role_ids, roles)}</Btn>}>
                {renderTileBody(tile.tile_type)}
              </LayoutCard>
            )
          })}
        </div>
      </div>

      {addTileOpen && (
        <AddTileModal catalog={catalog} existingTypes={fullTiles.map(t => t.tile_type)} onClose={() => setAddTileOpen(false)}
          onAdd={tile_type => addTile.mutate(tile_type)} isSaving={addTile.isPending} error={addTile.error} />
      )}
      {visibilityFor && (
        <RoleVisibilityModal title={'Who can see ' + (visibilityFor.title_override || TILE_META[visibilityFor.tile_type]?.label)}
          hiddenRoleIds={visibilityFor.hidden_role_ids} roles={roles} error={patchTile.error} isSaving={patchTile.isPending}
          onClose={() => setVisibilityFor(null)} onSave={hidden_role_ids => patchTile.mutate({ id: visibilityFor.id, hidden_role_ids })} />
      )}
    </div>
  )
}

export default inRole('dashboard', 'Overview', Dashboard)
