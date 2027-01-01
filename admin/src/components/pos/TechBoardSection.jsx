// src/components/pos/TechBoardSection.jsx
//
// Store tech > Device status (/pos/board, 22 Nov 2026, OUTSTANDING 44.7; the
// honeycomb 28 Nov 2026): is everything at this venue working? The sentence
// under the name says it (boardSentence() in deviceWords.js); then what needs
// someone, worst first, each with what to do; then every device, as the
// Honeycomb (TechHoneycomb.jsx, loaded when shown: a hexagon each, filled by
// its state with a mark for it, ringed by its kind, in a cluster per kind) or
// as a List, the accessible way to read it. Details opens a drawer with what
// is known about one and the link to where it is set up. Full screen is for a
// TV. Read again every minute (every 30 seconds full screen); nothing is live.
// GET /api/tech-board/venues/:venueId (routes/techBoard.js) and the
// platform's own light, GET /api/status/light (up, degraded or down). What
// state a device is in comes from the tile model in shared/techBoard.js
// (techTiles(), techModel()); deviceWords.js only says it.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw, Activity, Maximize2, Hexagon, List, Moon, Sun } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, ErrorNote, Note, Section, Segmented, btnCls } from '@/components/kit'
import { TechPage } from './TechPage'
import { ToneMark } from './deviceParts'
import { agoWords, boardSentence, longWords, tileNeeds, tileSays } from '@shared/deviceWords.js'
import { techTiles, techModel, nextTileChange, PLATFORM_LIGHT } from '@shared/techBoard.js'

const HexBoard = lazy(() => import('./TechHoneycomb'))
const FullBoard = lazy(() => import('./TechHoneycomb').then(m => ({ default: m.FullBoard })))
const TileSheet = lazy(() => import('./TechHoneycomb').then(m => ({ default: m.TileSheet })))

// A choice this person made on this device (the view, the theme); never anything that must last.
function useKept(key, initial) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) ?? initial } catch { return initial }
  })
  const keep = useCallback(v => {
    setValue(v)
    try { localStorage.setItem(key, v) } catch { /* private window: this visit only */ }
  }, [key])
  return [value, keep]
}

const darkQuery = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null)
function useDeviceDark() {
  const [dark, setDark] = useState(() => !!darkQuery()?.matches)
  useEffect(() => {
    const query = darkQuery()
    if (!query) return undefined
    const on = e => setDark(e.matches)
    query.addEventListener?.('change', on)
    return () => query.removeEventListener?.('change', on)
  }, [])
  return dark
}

// The time the board's "4 min ago" words are worked out from: every `every`
// ms, and at wakeAt (ms), the moment a tile's state runs out (techTiles()
// until), so a till turns Offline here when a signage screen's block turns it.
function useNow(every, wakeAt = null) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every])
  useEffect(() => {
    if (!wakeAt) return undefined
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, wakeAt - Date.now()) + 250)
    return () => clearTimeout(t)
  }, [wakeAt])
  return now
}

/** What needs someone, worst first, and what to do about it. */
function NeedsALook({ model, now, onOpen }) {
  return (
    <Section title="Needs a look" testid="tech-summary">
      <ul className="rounded-xl border bg-background divide-y overflow-hidden">
        {model.attention.map(t => {
          const need = tileNeeds(t, now)
          return (
            <li key={t.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="tech-attention" data-tone={t.tone}>
              <ToneMark tone={t.tone} />
              <div className="flex-1 min-w-[14rem]">
                <p className="text-sm"><span className="font-semibold">{t.name}</span> {need.does}.</p>
                <p className="text-sm text-muted-foreground">{need.todo}</p>
              </div>
              <Btn onClick={() => onOpen(t.key)} title={'Details of ' + t.name}>Details</Btn>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** The same on the full screen view: a line each, to tap for its details. */
function FullAttention({ model, now, onOpen }) {
  const list = model.attention
  const worst = list[0]?.tone
  return (
    <div className={cn('rounded-lg px-4 py-2 border', worst === 'bad' ? 'border-red-400/60 bg-red-500/15' : worst ? 'border-amber-300/60 bg-amber-400/10' : 'border-emerald-400/50 bg-emerald-500/10')}
      data-testid="tech-summary" style={{ fontSize: 'clamp(14px, 1.15vw, 24px)' }}>
      <p className="font-semibold flex items-center gap-2"><ToneMark tone={worst || (model.health.tone === 'ok' ? 'ok' : 'muted')} />{boardSentence(model, now)}</p>
      {list.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
          {list.map(t => (
            <li key={t.key} data-testid="tech-attention" data-tone={t.tone}>
              {/* kit-ok: a line of the full screen picture that opens its details */}
              <button type="button" onClick={() => onOpen(t.key)} className="text-left inline-flex items-center gap-2 min-h-[48px] rounded-md px-1 -mx-1 touch-manipulation hover:bg-white/10">
                <ToneMark tone={t.tone} className="w-5 h-5" /><span><span className="font-medium">{t.name}</span> {tileNeeds(t, now).does}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Every device as rows, a tile for each kind. */
function DeviceList({ model, now, onOpen }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      {model.groups.map(g => (
        <Section key={g.key} title={g.label} testid={'tech-' + g.key} hint={g.key === 'card' ? 'A card machine doesn\'t say whether it is on. Its last payment shows it worked.' : undefined}
          actions={<Link to={g.link} className={btnCls('quiet')}>Open {g.label}</Link>}>
          <ul className="rounded-xl border bg-background divide-y overflow-hidden">
            {g.tiles.map(t => (
              <li key={t.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2" data-testid="tech-item" data-tone={t.tone} data-kind={t.kind}>
                <ToneMark tone={t.tone} />
                <div className="min-w-[9rem] flex-1">
                  <p className="text-sm font-semibold break-words">{t.name}</p>
                  <p className="text-sm">{tileSays(t, now)}</p>
                  {t.detail && <p className="text-xs text-muted-foreground break-words">{longWords(t.detail)}</p>}
                </div>
                <Btn kind="quiet" onClick={() => onOpen(t.key)} title={'Details of ' + t.name}>Details</Btn>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  )
}

const Waiting = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

function TechBoard({ venueId, setup }) {
  const api = useApi()
  const [view, setView] = useKept('mcrn_tech_board_view', 'hex')
  const [theme, setTheme] = useKept('mcrn_tech_board_theme', '')
  const deviceDark = useDeviceDark()
  const dark = theme ? theme === 'dark' : deviceDark
  const [full, setFull] = useState(false)
  const [openKey, setOpenKey] = useState(null)
  const every = full ? 30_000 : 60_000
  const board = useQuery({
    queryKey: ['tech-board', venueId], queryFn: () => api.get('/tech-board/venues/' + venueId),
    enabled: !!venueId, refetchInterval: every,
  })
  const light = useQuery({ queryKey: ['status-light'], queryFn: () => api.get('/status/light'), refetchInterval: every })
  const [wakeAt, setWakeAt] = useState(null)
  const now = Math.max(useNow(full ? 15_000 : 30_000, wakeAt), board.dataUpdatedAt)
  const b = board.data

  // The one tile model (shared/techBoard.js): tiles, groups, health, what needs someone.
  const model = useMemo(() => (b ? techModel(techTiles(b, { setup, now }), { light: light.data }) : null), [b, setup, light.data, now])
  useEffect(() => { setWakeAt(model ? nextTileChange(model.tiles, now) : null) }, [model, now])
  const platform = PLATFORM_LIGHT[light.data?.state] || null
  const [checking, setChecking] = useState(false)
  const refresh = useCallback(async () => {
    setChecking(true)
    await Promise.all([board.refetch(), light.refetch()])
    setChecking(false)
  }, [board, light])
  const closeSheet = useCallback(() => setOpenKey(null), [])
  const openTile = useCallback(key => setOpenKey(key), [])
  const fullButton = useRef(null)
  // Leaving full screen gives the focus back to the button that opened it.
  const closeFull = useCallback(() => {
    setFull(false)
    setOpenKey(null)
    requestAnimationFrame(() => fullButton.current?.focus())
  }, [])

  if (!model) {
    return <TechPage says="Whether every device here is working.">{board.error ? <ErrorNote error={board.error} /> : <Waiting />}</TechPage>
  }
  const empty = !model.tiles.length
  const hex = view !== 'list'
  const says = boardSentence(model, now)

  return (
    <TechPage says={says} tools={<>
      <Btn ref={fullButton} onClick={() => setFull(true)} disabled={empty} data-testid="tech-full-open"><Maximize2 className="w-4 h-4" aria-hidden="true" /> Full screen</Btn>
      <Btn onClick={refresh} disabled={checking}><RefreshCw className={cn('w-4 h-4', checking && 'animate-spin')} aria-hidden="true" /> Check now</Btn>
    </>}>
      <div className="space-y-6" data-testid="tech-board" data-view={hex ? 'hex' : 'list'}>
        {/* The one live region: a screen reader hears when the count changes, never the minutes moving on. */}
        <p className="sr-only" role="status" data-testid="tech-announce">
          {empty ? '' : 'Device status: ' + (model.attention.length ? model.attention.length + (model.attention.length === 1 ? ' needs' : ' need') + ' a look' : 'nothing needs a look')}
        </p>
        {board.error && <Note tone="late">We couldn&apos;t check just now. This is how it was {agoWords(b.checked_at, now)}.</Note>}
        {platform && platform.tone !== 'ok' && <Note tone={platform.tone === 'bad' ? 'late' : 'due'}>{platform.text}.</Note>}
        {!empty && model.attention.length > 0 && <NeedsALook model={model} now={now} onOpen={openTile} />}

        {empty ? (
          <EmptyPage icon={Activity} title="No devices here yet" text="Tills, kitchen screens, kiosks, printers, card machines and signage screens show here once they are added.">
            <Link to="/pos/tills" className={btnCls('main')}>Add a till</Link>
          </EmptyPage>
        ) : (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold flex-1 min-w-[8rem]">Every device</h2>
              <Segmented value={hex ? 'hex' : 'list'} onChange={setView} label="Show the devices as" testid="tech-view"
                options={[{ value: 'hex', label: 'Honeycomb', icon: Hexagon }, { value: 'list', label: 'List', icon: List }]} />
              {hex && (
                // Its words say what it does (Dark while light), so no pressed state to contradict them.
                <Btn onClick={() => setTheme(dark ? 'light' : 'dark')} data-testid="tech-theme" aria-label={dark ? 'Show the honeycomb light' : 'Show the honeycomb dark'}>
                  {dark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />} {dark ? 'Light' : 'Dark'}
                </Btn>
              )}
            </div>
            {hex ? (
              <Suspense fallback={<Waiting />}>
                <HexBoard model={model} now={now} dark={dark} openKey={full ? null : openKey} setOpenKey={openTile} />
              </Suspense>
            ) : <DeviceList model={model} now={now} onOpen={openTile} />}
          </section>
        )}
        <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-2" data-testid="tech-platform" data-state={light.data?.state}>
          {platform?.tone === 'ok' && <span>{platform.text}.</span>}
          <span>Checked {agoWords(b.checked_at, now)}, and again every minute.</span>
        </p>
      </div>

      {openKey && !full && <Suspense fallback={null}><TileSheet openKey={openKey} model={model} now={now} onClose={closeSheet} onOpen={openTile} /></Suspense>}
      {full && (
        <Suspense fallback={null}>
          <FullBoard model={model} now={now} venueName={b.venue_name} timezone={b.timezone} checkedAt={b.checked_at}
            fetching={checking} onRefresh={refresh} onClose={closeFull}
            openKey={openKey} setOpenKey={openTile} closeSheet={closeSheet}
            attention={<FullAttention model={model} now={now} onOpen={openTile} />} />
        </Suspense>
      )}
    </TechPage>
  )
}

export function TechBoardSection(props) {
  return <TechBoard key={props.venueId} {...props} />
}
