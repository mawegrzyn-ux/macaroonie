// src/pages/Screens.jsx
//
// Digital signage (module `screens`, migrations 166, 167 and 441, docs/SIGNAGE.md). Four pages, each with
// its own address and main menu entry since migration 241 (they were tabs of
// one page; /screens?tab=<key> still opens the right one):
//   /screens            Digital signage: this venue's screens, what each shows now
//                       and whether it is working: link one by the code it
//                       shows or add it now and link it later, its settings (a board or a playlist, size,
//                       how it hangs, in which place), its name on it, load it again, take it
//                       off; a message over them, one thing on several of them at once
//   /screens/boards     Signage boards: the boards (each opened in the
//                       designer, /screens/boards/:id)
//   /screens/playlists  Signage playlists: boards taking turns, each for some
//                       seconds at the times of day it is set for, coming on
//                       with a transition
//   /screens/walls      Signage walls: several screens showing one board (or
//                       playlist) between them
// Tabs under the page's name go between the four. Boards and playlists are
// the group's, shared by every venue, or one venue's own; screens and walls belong to a venue, the
// one in the bar above the page. What the pages say: components/screens/screenWords.js.
// The player runs on screens.<domain> (screen/ + routes/screenSite.js).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Film, Grid2x2, LayoutGrid, MessageSquare, Link2, ListVideo, Loader2, Monitor, Plus, Presentation, Smartphone, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { installerHref } from '@/lib/hosts'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  Ask, Btn, Check, Chip, ConfirmDelete, Drawer, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, PageHeader, Pick, SaveRow, Section, Segmented,
  SortableRows, Tabs, ViewOnly, btnCls, inputCls,
} from '@/components/kit'
import { useLeaveQuestion, useShellLeave, useUnsavedWork } from '@/components/layout/leaveGuard'
import { usePageVenue } from '@/components/layout/venue'
import { freshCopy, othersSaved } from '@/components/layout/designer'
import { Fold } from '@/components/pos/shared'
import { CopyLine, Facts, Step, Steps, WindowFoot, useNow } from '@/components/pos/deviceParts'
import { agoWords } from '@/components/pos/deviceWords'
import { ScheduleEditor } from '@/components/orders/ScheduleEditor'
import {
  BoardPreview, useScreenData, ROTATIONS, FITS, PxBox, usePreviewTech, hasTechBlock, useSeenAt, SCREENS_PLACE_KEY, previewTechWords,
} from '@/components/screens/shared'
import { BoardOptions, ContentPicker, MediaButtons, PlacePick, ShowWindow, WhosePick, forVenue, isMedia, useLimited } from '@/components/screens/content'
import { MessageWindow, MessagesOn, useMessages } from '@/components/screens/messages'
import { NewBoard } from '@/components/screens/NewBoard'
import {
  boardToDraw, boardsSentence, firstBoard, goesFrom, mergeOrder, placeName, playlistSays, placesUsed, playlistsSentence, screenNow, screenShows, screenWall, screensSentence, sizeForContent, usedOn, wallSays, wallsSentence, withTurns,
} from '@/components/screens/screenWords'
import { BOARD_SIZES, TRANSITIONS, DEFAULT_TRANSITION_MS, itemsOnAt, localParts, wallBoardSize, wallRegion, venuesShowing } from '@shared/screenLayout.js'
import { PlaylistPreview, WallPreview, useFullDesigns } from '@/components/screens/previews'
import { isScheduled } from '@shared/menuSchedule.js'
import { samePlace } from '@shared/signage.js'

// The key is the page (admin/src/routes/screens.jsx passes it as `page`) and the old ?tab= value.
export const SCREEN_PAGES = [
  { key: 'screens', path: '/screens', label: 'Screens', title: 'Digital signage', icon: Monitor },
  { key: 'boards', path: '/screens/boards', label: 'Boards', title: 'Signage boards', icon: Presentation },
  { key: 'playlists', path: '/screens/playlists', label: 'Playlists', title: 'Signage playlists', icon: ListVideo },
  { key: 'walls', path: '/screens/walls', label: 'Walls', title: 'Signage walls', icon: Grid2x2 },
]

function useVenues() {
  const api = useApi()
  return useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') }).data || []
}
function useDesigns() {
  const api = useApi()
  return useQuery({ queryKey: ['screen-designs', 'all'], queryFn: () => api.get('/screens/designs?media=true') })
}
function usePlaylists() {
  const api = useApi()
  return useQuery({ queryKey: ['screen-playlists'], queryFn: () => api.get('/screens/playlists') })
}
function useWalls() {
  const api = useApi()
  return useQuery({ queryKey: ['screen-walls'], queryFn: () => api.get('/screens/walls') })
}
function useScreens(every) {
  const api = useApi()
  return useQuery({ queryKey: ['screens'], queryFn: () => api.get('/screens/screens'), ...(every ? { refetchInterval: every } : {}) })
}

function Screens({ page = 'screens' }) {
  const [params] = useSearchParams()
  const perm = usePermission('screens')
  // An old link to a tab (/screens?tab=boards): that page has its own address now.
  const old = page === 'screens' ? SCREEN_PAGES.find(t => t.key !== 'screens' && t.key === params.get('tab')) : null
  if (old) return <Navigate to={old.path} replace />
  const Part = { screens: ScreensPage, boards: BoardsPage, playlists: PlaylistsPage, walls: WallsPage }[page] || ScreensPage
  return <Part perm={perm} canManage={perm.canManage} />
}

/** One of the four pages: its name and sentence, its one tool, the way to the others. */
function Shell({ page, says, tool, perm, wide, children }) {
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const at = SCREEN_PAGES.find(p => p.key === page)
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title={at.title} says={says}>{!(page === 'screens' ? perm.canUse : perm.canManage) && <ViewOnly perm={perm} />}{tool}</PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className={cn('space-y-5', wide ? 'max-w-6xl' : 'max-w-4xl')}>
          <Tabs value={page} label="Digital signage pages" testid="screens-pages" tabs={SCREEN_PAGES}
            onChange={key => { if (key !== page) leave(() => navigate(SCREEN_PAGES.find(p => p.key === key).path)) }} />
          {children}
        </div>
      </div>
    </div>
  )
}

const Loading = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-4" aria-label="Loading" />
const Quiet = ({ children, ...rest }) => <p {...rest} className="text-sm text-muted-foreground">{children}</p>

/**
 * A form over the server's copy (`row`, made into the form by formOf; bodyOf is
 * what a save sends of it, and what is compared). What was typed stays while a
 * save runs and when a fresh copy arrives; the fresh copy goes on screen while
 * nothing here is unsaved, else it is what reset() shows and `others` says that
 * someone else saved it (freshCopy()). kept(row, sent): what a save answered.
 */
function useForm(row, formOf, bodyOf) {
  const start = form => ({ form, base: form, others: false })
  const [at, setAt] = useState(() => start(formOf(row)))
  useEffect(() => {
    setAt(s => {
      const fresh = formOf(row)
      const how = freshCopy({ base: bodyOf(s.base), draft: bodyOf(s.form), fresh: bodyOf(fresh) })
      return how === 'same' ? s : how === 'take' ? start(fresh) : { ...s, base: fresh, others: true }
    })
  }, [row]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(bodyOf(at.form)) !== JSON.stringify(bodyOf(at.base))
  return {
    form: at.form, dirty, others: at.others && dirty,
    set: patch => setAt(s => ({ ...s, form: { ...s.form, ...(typeof patch === 'function' ? patch(s.form) : patch) } })),
    kept: (saved, sent) => setAt(s => (s.form === sent ? start(formOf(saved)) : { ...s, base: formOf(saved), others: false })),
    reset: () => setAt(s => start(s.base)),
  }
}

// ── The screens ────────────────────────────────────────────────────

/** What a screen shows, drawn small, its part of the board when it is in a wall; a dark box when nothing is picked. */
function ScreenPicture({ design, wall, data, tech }) {
  const { w, h } = wallRegion(design?.width || 1920, design?.height || 1080, wall)
  return (
    <span className="own-look w-32 h-[72px] shrink-0 rounded-md bg-black overflow-hidden flex items-center justify-center" aria-hidden="true">
      {design ? <BoardPreview design={design} wall={wall} data={data} tech={tech} width={Math.min(128, Math.round(72 * w / h))} className="border-0 rounded-none" />
        : <Monitor className="w-5 h-5 text-white/50" />}
    </span>
  )
}

function ScreensPage({ perm, canManage }) {
  const { canUse } = perm
  const api = useApi()
  const qc = useQueryClient()
  const now = useNow()
  const venues = useVenues()
  const [venueId] = usePageVenue(venues, { storageKey: SCREENS_PLACE_KEY })
  const { data: messages = [], error: messagesError } = useMessages()
  // While a message is on, sooner: the screens say within seconds that they have it.
  const { data, isLoading, error } = useScreens(messages.some(m => m.venue_id === venueId) ? 5_000 : 30_000)
  const all = useMemo(() => data?.screens || [], [data])
  const screens = useMemo(() => all.filter(s => s.venue_id === venueId), [all, venueId])
  const places = placesUsed(screens)
  const [place, setPlace] = useState('')
  const seen = useMemo(() => screens.filter(s => !place || !places.includes(place) || samePlace(s.place, place)), [screens, place, places.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: designs = [] } = useDesigns()
  const { data: playlists = [] } = usePlaylists()
  const [open, setOpen] = useState(null) // { add } | { settings: id } | { replace: id } | { message } | { show: id or 'several' }
  useEffect(() => { setOpen(null); setPlace('') }, [venueId])
  const at = id => screens.find(s => s.id === id)
  const close = () => setOpen(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['screens'] })
  const reorder = useMutation({ mutationFn: ids => api.patch('/screens/screens/reorder', { ids: mergeOrder(all, ids) }), onSettled: refresh })
  const identify = useMutation({ mutationFn: id => api.post(`/screens/screens/${id}/identify`, {}) })
  // The screen shows its name for 20 seconds, and so long this page says to look for it.
  useEffect(() => {
    if (!identify.isSuccess) return undefined
    const t = setTimeout(identify.reset, 20_000)
    return () => clearTimeout(t)
  }, [identify.isSuccess, identify.submittedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const boardOf = s => boardToDraw(s, playlists, now)
  const full = useFullDesigns(screens.map(boardOf))
  const drawn = Object.fromEntries((full.data || []).filter(Boolean).map(d => [d.id, d]))
  const { data: menuData } = useScreenData({ venueId })
  const tech = usePreviewTech(hasTechBlock(...Object.values(drawn).map(d => d.layout)) ? venueId : '')
  const venueName = venues.find(v => v.id === venueId)?.name
  const add = canManage && venueId && <Btn kind="main" onClick={() => setOpen({ add: true })} data-testid="screen-add"><Plus className="w-4 h-4" /> Add a screen</Btn>
  const tools = !!screens.length && (
    <>
      {canUse && <Btn onClick={() => setOpen({ message: true })} data-testid="message-open"><MessageSquare className="w-4 h-4" /> Show a message</Btn>}
      {canUse && screens.length > 1 && <Btn onClick={() => setOpen({ show: 'several' })} data-testid="show-open"><LayoutGrid className="w-4 h-4" /> Show on several</Btn>}
      {add}
    </>
  )

  return (
    <Shell page="screens" perm={perm} says={data ? screensSentence(screens, now) : ' '} tool={tools}>
      <ErrorNote error={error || reorder.error || messagesError} />
      <MessagesOn messages={messages} venueId={venueId} screens={screens} now={now} canUse={canUse} />
      {places.length > 0 && screens.length > 2 && (
        <div><Segmented value={places.includes(place) ? place : ''} onChange={setPlace} label="Where they hang" testid="place-filter" className="flex-wrap"
          options={[{ value: '', label: 'All ' + screens.length }, ...places.map(p => ({ value: p, label: p }))]} /></div>
      )}
      {isLoading ? <Loading /> : data && !screens.length ? (
        <EmptyPage icon={Monitor} title="No screens here yet"
          text="A screen is a TV, a tablet or a TV box that shows what you choose: your menu, an offer, a notice, or the orders that are ready. Any with Chrome will do.">{add}</EmptyPage>
      ) : (
        <SortableRows items={seen} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={s => {
            const st = screenNow(s, now)
            const asked = identify.variables === s.id
            return (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2" data-testid="screen-row">
                <ScreenPicture design={drawn[boardOf(s)]} wall={s.wall} data={menuData} tech={tech} />
                <div className="flex-1 min-w-[14rem]">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-base font-semibold break-words min-w-0">{s.name}</span> <Chip tone={st.tone}>{st.word}</Chip>{s.wall && <Chip tone="info" className="block truncate max-w-full" testid="screen-wall">{screenWall(s)}</Chip>}{s.place && <Chip testid="screen-place">{s.place}</Chip>}</p>
                  <Quiet>{screenShows(s, now)}</Quiet>
                  {st.todo && <p className="text-sm mt-1">{st.todo}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {st.tone === 'done' && <Btn onClick={() => identify.mutate(s.id)} busy={identify.isPending && asked} title={'Show the name ' + s.name + ' on the screen for 20 seconds'}>Which one is it?</Btn>}
                  {st.tone !== 'done' && canManage && <ReplaceButton screen={s} onClick={() => setOpen({ replace: s.id })} />}
                  {canUse && !canManage && !s.wall && <Btn onClick={() => setOpen({ show: s.id })} data-testid="screen-show">Change what it shows</Btn>}
                  <Btn onClick={() => setOpen({ settings: s.id })} title={'Settings for ' + s.name} data-testid="screen-settings">Settings</Btn>
                </div>
                {asked && identify.isSuccess && <p className="basis-full text-sm text-emerald-700" role="status">Look for the screen that says {s.name}. It shows its name for 20 seconds.</p>}
                {asked && identify.error && <div className="basis-full"><ErrorNote error={identify.error} /></div>}
              </div>
            )
          }} />
      )}
      {!!screens.length && <InstallerLine />}
      {open?.message && <MessageWindow venueId={venueId} venues={venues} screens={screens} onClose={close} />}
      {open?.show && (open.show === 'several' || at(open.show)) && (
        <ShowWindow venueId={venueId} venueName={venues.length > 1 ? venueName : null} screens={screens} designs={designs} playlists={playlists} only={at(open.show) || null} onClose={close} />
      )}
      {open?.add && <AddScreen venueId={venueId} venueName={venues.length > 1 ? venueName : null} playerUrl={data?.player_url} screens={screens} designs={designs} playlists={playlists} now={now}
        onSettings={id => setOpen({ settings: id })} onClose={close} />}
      {at(open?.settings) && <ScreenSettings key={open.settings} screen={at(open.settings)} screens={screens} playerUrl={data?.player_url} venues={venues} designs={designs} playlists={playlists} canManage={canManage} now={now}
        onReplace={() => setOpen({ replace: open.settings })} onClose={close} />}
      {at(open?.replace) && <ReplaceScreen screen={at(open.replace)} playerUrl={data?.player_url} onClose={close} />}
    </Shell>
  )
}

/** One line pointing at the installer app, which links a screen by its QR code. */
function InstallerLine() {
  const href = installerHref('/install') || '/install'
  return (
    <p className="text-sm text-muted-foreground flex items-start gap-2">
      <Smartphone className="w-4 h-4 shrink-0 mt-1" />
      <span>At the venue with a phone? Open <a href={href} target="_blank" rel="noreferrer" className="font-medium text-primary underline">the installer</a> on it and scan the QR code each screen shows.</span>
    </p>
  )
}

const ReplaceButton = ({ screen, onClick, disabled }) => (
  <Btn onClick={onClick} disabled={disabled} title={(screen.paired ? 'Replace the device ' + screen.name + ' is on' : 'Link a device as ' + screen.name)} data-testid="link-device">
    <Link2 className="w-4 h-4" /> {screen.paired ? 'Replace the device' : 'Link a device'}
  </Btn>
)

/** A code as the screen shows it: ABC-DEF. */
const tidyCode = v => {
  const raw = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  return raw.length > 3 ? raw.slice(0, 3) + '-' + raw.slice(3) : raw
}
const codeReady = c => /^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(c)

/** The code a screen shows, and how to get it. */
function CodeSteps({ playerUrl, value, onChange, onEnter }) {
  return (
    <Steps testid="shown-code">
      <Step title="On the screen, open this address in Chrome">
        <CopyLine text={playerUrl || ''} shown={playerUrl || 'the screens address'} what="the address" />
        <Quiet>
          It shows a code of six letters and numbers, and a QR code. For the whole screen, choose Install app or Add to Home screen in
          Chrome&apos;s menu, or make the address the start page in Fully Kiosk.
        </Quiet>
      </Step>
      <Step title="Type the code it shows">
        <input className={cn(inputCls, 'h-16 text-center font-mono !text-3xl font-bold tracking-[0.2em] uppercase')} value={value}
          onChange={e => onChange(tidyCode(e.target.value))} placeholder="ABC-DEF" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          onKeyDown={e => { if (e.key === 'Enter' && codeReady(value)) onEnter?.() }}
          autoFocus aria-label="Code on the screen" data-testid="shown-code-input" />
      </Step>
    </Steps>
  )
}

// Not linked first (disconnected, or its device was swapped), then the rest.
const unlinkedFirst = list => [...list].sort((a, b) => (a.paired ? 1 : 0) - (b.paired ? 1 : 0))
const keeps = s => 'It keeps the name ' + s.name + ', what it shows' + (s.wall ? ', its place in the wall ' + s.wall.name : '') + ' and its size.'
  + (s.paired ? ' The device ' + s.name + ' is on now goes back to showing a code.' : '')

/** Add a screen: the code, a name and what it shows, linked. Or no code: it is added now and linked later. */
function AddScreen({ venueId, venueName, playerUrl, screens, designs, playlists, now, onSettings, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [step, setStep] = useState('code') // code | name | done, or later | added
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [content, setContent] = useState({ design_id: forVenue(designs, venueId).find(d => !isMedia(d))?.id || null, playlist_id: null })
  const [place, setPlace] = useState(null)
  const [size, setSize] = useState(null) // picked here, else its board's
  const choices = useMemo(() => unlinkedFirst(screens), [screens])
  // A code can go on a screen already here instead (it keeps its boards and
  // wall place); the one screen that isn't linked is the first guess.
  const [reuseId, setReuseId] = useState(() => {
    const free = screens.filter(s => !s.paired)
    return free.length === 1 ? free[0].id : null
  })
  const reused = choices.find(s => s.id === reuseId)
  const check = useMutation({
    mutationFn: async () => {
      const found = await api.post('/installer/lookup', { code })
      if (found.status === 'linked') throw new Error('That code has been used already. Type the one the screen shows now.')
      if (found.status === 'expired') throw new Error('That code has run out. Type the new one the screen shows.')
      if (found.kind && found.kind !== 'screen') throw new Error('That code is on another kind of device, not a signage screen. Add it on its own page in Store tech.')
    },
    onSuccess: () => setStep('name'),
  })
  const link = useMutation({
    mutationFn: () => api.post('/screens/screens/claim', reuseId ? { code, screen_id: reuseId } : { code, name: name.trim(), venue_id: venueId, place, ...content }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['screens'] }); setStep('done') },
  })
  // With no device yet: nothing says how big it is, so it starts at its board's size.
  const madeSize = size || sizeForContent(content, designs, playlists)
  const later = useMutation({
    mutationFn: () => api.post('/screens/screens', { name: name.trim(), venue_id: venueId, place, ...content, ...madeSize }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['screens'] }); setStep('added') },
  })
  const next = () => { if (codeReady(code) && !check.isPending) check.mutate() }
  if (step === 'added') {
    const s = later.data
    return (
      <Modal title={s.name + ' is added'} onClose={onClose} dirty={false} testid="screen-added"
        footer={<WindowFoot label="Done" onSave={onClose}><Btn onClick={() => { later.reset(); setName(''); setPlace(null); setStep('later') }} data-testid="add-screen-another">Add another</Btn></WindowFoot>}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone="due">Not linked</Chip> {s.shows ? 'It is set to show ' + s.shows.name + '.' : 'Pick what it shows in its settings.'}</p>
        <p className="text-sm">When the screen is up, tap Link a device beside {s.name} and type the code the screen shows.</p>
      </Modal>
    )
  }
  if (step === 'done') {
    const s = screens.find(x => x.id === link.data?.id && x.last_seen_at) || link.data
    const st = screenNow(s, now)
    return (
      <Modal title={s.name + ' is linked'} onClose={onClose} dirty={false} testid="screen-linked"
        footer={<WindowFoot label="Done" onSave={onClose}><Btn onClick={() => onSettings(s.id)}>Its settings</Btn></WindowFoot>}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {s.shows ? 'It shows ' + s.shows.name + ' in a few seconds.' : 'Pick what it shows in its settings.'}</p>
      </Modal>
    )
  }
  const nameField = autoFocus => (
    <Field label="Name" hint="So you can tell which one it is.">
      <input className={inputCls} value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="e.g. Counter left" autoFocus={autoFocus} data-testid="add-screen-name" />
    </Field>
  )
  const contentField = <Field group label="What it shows" hint="You can change it any time."><ContentPicker designs={designs} playlists={playlists} venueId={venueId} size={size || { width: 1920, height: 1080 }} value={content} onChange={setContent} /></Field>
  const placeField = <Field label="Where it hangs" hint="Then you can show something in the window, or at the counter, only."><PlacePick value={place} onChange={setPlace} screens={screens} /></Field>
  if (step === 'later') {
    return (
      <Modal title={'Add a screen' + (venueName ? ' at ' + venueName : '')} onClose={onClose} testid="screen-later-window"
        footer={<WindowFoot label="Add the screen" busy={later.isPending} disabled={!name.trim() || !madeSize.width || !madeSize.height} onSave={() => later.mutate()} error={later.error}
          onCancel={() => { later.reset(); setStep('code') }} cancel="Back" testid="add-screen-later-save" />}>
        <p className="text-sm">It waits here until you link the real one.</p>
        <ReadOnlyFieldset disabled={later.isPending} className="space-y-4">
          {nameField(true)}
          {placeField}
          {contentField}
          <SizePick key={content.design_id || content.playlist_id || 'none'} value={madeSize} onChange={v => setSize({ ...madeSize, ...v })} hint="The size and shape of the TV or tablet. You can change it later." />
        </ReadOnlyFieldset>
      </Modal>
    )
  }
  const naming = step === 'name'
  return (
    <Modal title={'Add a screen' + (venueName ? ' at ' + venueName : '')} onClose={onClose} testid="screen-add-window"
      footer={(
        <WindowFoot testid={naming ? 'add-screen-save' : 'screen-code-next'} label={!naming ? 'Next: name it' : reused ? 'Link it as ' + reused.name : 'Link the screen'}
          busy={check.isPending || link.isPending} disabled={naming ? !reuseId && !name.trim() : !codeReady(code)}
          onSave={naming ? () => link.mutate() : next} error={naming ? link.error : check.error}
          onCancel={naming ? () => { link.reset(); setStep('code') } : onClose} cancel={naming ? 'Back' : 'Cancel'} />
      )}>
      <ReadOnlyFieldset disabled={check.isPending || link.isPending} className="space-y-4">
        {!naming ? (
          <>
            <CodeSteps playerUrl={playerUrl} value={code} onChange={v => { setCode(v); check.reset() }} onEnter={next} />
            <div className="border-t pt-4 flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[14rem] text-sm">No screen to link yet? Add it now with its name and what it shows.</p>
              <Btn onClick={() => { check.reset(); setStep('later') }} data-testid="add-screen-later">Link it later</Btn>
            </div>
          </>
        ) : (
          <>
            {!!choices.length && (
              <div className="space-y-3" data-testid="reuse-pick">
                <Field group label="Is it a new screen?">
                  <Segmented value={reuseId ? 'reuse' : 'new'} onChange={v => setReuseId(v === 'new' ? null : choices[0].id)}
                    options={[{ value: 'new', label: 'A new one' }, { value: 'reuse', label: 'One already here' }]} />
                </Field>
                {reuseId && (
                  <div className="rounded-xl border divide-y overflow-hidden" role="group" aria-label="Which screen">
                    {choices.map(s => {
                      const st = screenNow(s, now)
                      const on = s.id === reuseId
                      return (
                        // kit-ok: a whole row that picks a screen
                        <button key={s.id} type="button" onClick={() => setReuseId(s.id)} aria-pressed={on} data-testid="reuse-row"
                          className={cn('w-full flex flex-wrap items-center gap-3 px-3 py-2 min-h-[52px] text-left touch-manipulation', on ? 'bg-foreground text-background' : 'bg-background hover:bg-muted')}>
                          <span className="flex-1 min-w-[8rem] text-sm font-medium break-words">{s.name}</span>
                          <Chip tone={st.tone}>{st.word}</Chip>
                        </button>
                      )
                    })}
                  </div>
                )}
                {reused && <Quiet data-testid="reuse-note">{keeps(reused)}</Quiet>}
              </div>
            )}
            {!reuseId && (
              <>
                {nameField(!choices.length)}
                {placeField}
                {contentField}
              </>
            )}
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

/** A new device for a screen already here: it keeps its name, boards, wall place and size. */
function ReplaceScreen({ screen, playerUrl, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const link = useMutation({
    mutationFn: () => api.post('/screens/screens/claim', { code, screen_id: screen.id }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['screens'] }); onClose() },
  })
  const go = () => { if (codeReady(code) && !link.isPending) link.mutate() }
  return (
    <Modal title={screen.paired ? 'Replace the device ' + screen.name + ' is on' : 'Link a device as ' + screen.name} onClose={onClose}
      footer={<WindowFoot label={screen.paired ? 'Replace the device' : 'Link it'} busy={link.isPending} disabled={!codeReady(code)} onSave={go} onCancel={onClose} error={link.error} testid="link-device-submit" />}>
      <p className="text-sm">{keeps(screen)}</p>
      <ReadOnlyFieldset disabled={link.isPending}><CodeSteps playerUrl={playerUrl} value={code} onChange={setCode} onEnter={go} /></ReadOnlyFieldset>
    </Modal>
  )
}

const sizeKey = f => BOARD_SIZES.find(s => s.width === f.width && s.height === f.height)?.key || 'custom'
/** A size from the usual ones, or typed in: onChange({ width, height }). */
function SizePick({ value, onChange, hint, label = 'Size' }) {
  const [own, setOwn] = useState(() => sizeKey(value) === 'custom')
  return (
    <Field group label={label} hint={hint}>
      <Pick className="w-full" label={label} value={own ? 'custom' : sizeKey(value)}
        onChange={v => {
          setOwn(v === 'custom')
          const p = BOARD_SIZES.find(s => s.key === v)
          if (p) onChange({ width: p.width, height: p.height })
        }}
        options={[...BOARD_SIZES.map(s => ({ value: s.key, label: `${s.label} (${s.width} x ${s.height})` })), { value: 'custom', label: 'Another size' }]} />
      {own && (
        <div className="grid grid-cols-2 gap-3 mt-3">
          <PxBox label="Width" value={value.width} min={240} max={8192} onChange={v => onChange({ width: v })} />
          <PxBox label="Height" value={value.height} min={240} max={8192} onChange={v => onChange({ height: v })} />
        </div>
      )}
    </Field>
  )
}

const screenForm = s => ({
  name: s.name, venue_id: s.venue_id, place: s.place, width: s.width, height: s.height, rotation: s.rotation, fit: s.fit, design_id: s.design_id, playlist_id: s.playlist_id,
})

function ScreenSettings({ screen, screens, playerUrl, venues, designs, playlists, canManage, now, onReplace, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState(() => screenForm(screen))
  const [f, setF] = useState(start)
  const set = patch => setF(x => ({ ...x, ...patch }))
  const dirty = JSON.stringify(f) !== JSON.stringify(start)
  const [asking, setAsking] = useState(false)
  const leave = useShellLeave()
  const refresh = () => qc.invalidateQueries({ queryKey: ['screens'] })
  const save = useMutation({
    mutationFn: () => {
      // In a wall the screen's own board waits: don't send it.
      const { design_id, playlist_id, ...rest } = f
      return api.patch(`/screens/screens/${screen.id}`, screen.wall ? rest : f)
    },
    onSuccess: () => { refresh(); onClose() },
  })
  const reload = useMutation({ mutationFn: () => api.post(`/screens/screens/${screen.id}/reload`, {}) })
  const remove = useMutation({ mutationFn: () => api.delete(`/screens/screens/${screen.id}`), onSuccess: () => { refresh(); onClose() } })
  useUnsavedWork(dirty && !save.isSuccess)
  const st = screenNow(screen, now)
  const dev = screen.device_info || {}
  const offline = screen.status?.offline_secs > 120 ? Math.round(screen.status.offline_secs / 60) : 0
  return (
    <Drawer title={start.name + ' settings'} onClose={onClose} wide dirty={dirty}
      footer={canManage && <WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !f.name.trim()} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={!f.name.trim() ? 'Give the screen a name.' : null} testid="screen-save" />}>
      <ReadOnlyFieldset disabled={!canManage || save.isPending} className="space-y-4">
        <Section title="What it shows">
          {screen.wall ? (
            <>
              <p className="text-sm">It is part of the wall <span className="font-semibold">{screen.wall.name}</span> ({placeName(screen.wall)}), so it shows its part of what the wall shows.</p>
              <Link to="/screens/walls" onClick={leave.link('/screens/walls')} className={btnCls('plain')}>Open Signage walls</Link>
            </>
          ) : <ContentPicker designs={designs} playlists={playlists} venueId={f.venue_id} size={f} value={f} onChange={set} />}
        </Section>
        <Section title="The screen">
          <Field label="Name"><input className={inputCls} value={f.name} onChange={e => set({ name: e.target.value })} maxLength={80} /></Field>
          {venues.length > 1 && (
            <Field label="Venue" hint="It shows this venue's sold out dishes and orders.">
              <Pick className="w-full" label="Venue" value={f.venue_id} onChange={v => { const keep = (list, id) => (list.some(x => x.id === id && x.venue_id && x.venue_id !== v) ? null : id); set({ venue_id: v, design_id: keep(designs, f.design_id), playlist_id: keep(playlists, f.playlist_id) }) }} options={venues.map(v => ({ value: v.id, label: v.name }))} />
            </Field>
          )}
          <Field label="Where it hangs" hint="For showing something in one place only, or a message there."><PlacePick value={f.place} onChange={v => set({ place: v })} screens={screens} /></Field>
          <Field label="How it hangs" hint="Turn the board here when the TV hangs on its side and can't turn the picture itself.">
            <Pick className="w-full" label="How it hangs" value={String(f.rotation)} onChange={v => set({ rotation: Number(v) })} options={ROTATIONS.map(r => ({ value: String(r.value), label: r.label }))} />
          </Field>
          <SizePick value={f} onChange={set} hint={dev.width ? `The device said ${Math.round(dev.width * (dev.dpr || 1))} x ${Math.round(dev.height * (dev.dpr || 1))} when it was linked.` : null} />
          <Field label="When a board is another shape">
            <Pick className="w-full" label="When a board is another shape" value={f.fit} onChange={v => set({ fit: v })} options={FITS} />
          </Field>
        </Section>
        <Section title="The device it is on">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
          {offline > 0 && <Quiet>It was offline for {offline} minutes before that.</Quiet>}
          {canManage && !asking && (
            <div className="flex flex-wrap gap-2">
              {screen.paired && <Btn onClick={() => reload.mutate()} busy={reload.isPending} disabled={dirty} data-testid="screen-reload">Load it again</Btn>}
              <ReplaceButton screen={screen} onClick={onReplace} disabled={dirty} />
              <Btn disabled={dirty} onClick={() => setAsking(true)} data-testid="take-off">Take it off</Btn>
            </div>
          )}
          {asking && (
            <Ask title={'Take ' + start.name + ' off?'} yes="Yes, take it off" busy={remove.isPending} error={remove.error} testid="take-off-ask"
              text={'It goes back to showing a code at once, and its name and settings go.' + (screen.wall ? ' Its place in the wall ' + screen.wall.name + ' is left empty.' : '')}
              onYes={() => remove.mutate()} onNo={() => setAsking(false)} />
          )}
          {reload.isSuccess && <p className="text-sm text-emerald-700" role="status">It is loading again. It is back in a few seconds.</p>}
          <ErrorNote error={reload.error} />
          {canManage && dirty && <Quiet>Save your changes first to load it again, replace the device or take it off.</Quiet>}
          <Fold id="screen-plays" title="What it showed" says="The last seven days"><Plays screenId={screen.id} /></Fold>
          <Fold id="screen-details" title="Technical details">
            <Facts rows={[
              ['Short name', screen.short_code], ['Address', playerUrl], ['Last seen', agoWords(screen.last_seen_at, now)],
              ['Linked', screen.paired_at ? new Date(screen.paired_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never'],
              ['App version', screen.app_version], ['Browser', dev.kiosk ? 'Fully Kiosk' : null],
            ]} />
          </Fold>
        </Section>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

const howLong = secs => (secs < 60 ? 'under a minute' : secs < 3600 ? Math.round(secs / 60) + ' min' : Math.floor(secs / 3600) + ' h ' + Math.round((secs % 3600) / 60) + ' min')
/** How long it showed each thing each day, as it counted it itself. */
function Plays({ screenId }) {
  const api = useApi()
  const { data, error, isLoading } = useQuery({ queryKey: ['screen-plays', screenId], queryFn: () => api.get(`/screens/screens/${screenId}/plays?days=7`) })
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  if (!data.length) return <Quiet>Nothing counted yet. A screen counts what it shows and says so every ten minutes.</Quiet>
  const days = [...new Set(data.map(r => r.day))]
  return (
    <div className="space-y-3" data-testid="screen-plays">
      {days.map(d => (
        <div key={d}>
          <p className="text-sm font-semibold">{new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <Facts rows={data.filter(r => r.day === d).map(r => [r.name, howLong(r.seconds) + (r.times > 1 ? ', ' + r.times + ' times' : '')])} />
        </div>
      ))}
      <Quiet>The screen can&apos;t tell whether the TV itself was switched on. For every screen together, make a report on what the screens showed.</Quiet>
    </div>
  )
}

// ── Boards ──────────────────────────────────────────────────────────

function BoardsPage({ perm, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data: all = [], isLoading, error, isSuccess } = useDesigns()
  const venues = useVenues()
  const limited = useLimited()
  const [venueId] = usePageVenue(venues, { storageKey: SCREENS_PLACE_KEY })
  const list = useMemo(() => forVenue(all, venueId).filter(d => !isMedia(d)), [all, venueId])
  const venueOf = d => venues.find(v => v.id === d.venue_id)?.name
  const mine = d => canManage && (!limited || !!d.venue_id)
  // Boards are the group's: the pictures show them as at the venue the office
  // works at; with none, Store status parts draw example kit, marked as such.
  const seenAt = useSeenAt(venues)
  const { data: screenData } = useScreenData({ venueId: seenAt?.id || '' })
  const [creating, setCreating] = useState(false)
  const full = useQuery({
    queryKey: ['screen-designs-full', list.map(d => d.id + d.updated_at).join()],
    queryFn: () => Promise.all(list.map(d => api.get(`/screens/designs/${d.id}`))),
    enabled: list.length > 0,
  })
  const byId = useMemo(() => Object.fromEntries((full.data || []).map(d => [d.id, d])), [full.data])
  const withTech = hasTechBlock(...(full.data || []).map(d => d.layout))
  const tech = usePreviewTech(withTech ? seenAt?.id || '' : '')
  const refresh = () => ['screen-designs', 'screens', 'screen-playlists'].forEach(k => qc.invalidateQueries({ queryKey: [k] }))
  const copy = useMutation({ mutationFn: d => api.post('/screens/designs', { name: `${d.name} copy`, copy_from: d.id, venue_id: limited ? venueId : d.venue_id }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: id => api.delete(`/screens/designs/${id}`), onSettled: refresh })
  const make = canManage && <Btn kind="main" onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> New board</Btn>

  return (
    <Shell page="boards" perm={perm} wide says={isSuccess ? boardsSentence(list) : ' '} tool={!!list.length && make}>
      <ErrorNote error={error || copy.error} />
      {isLoading ? <Loading /> : isSuccess && !list.length ? (
        <EmptyPage icon={Presentation} title="No boards yet"
          text="A board fills one screen: your menu with its prices, an offer, opening times, a notice for staff, or the orders that are ready. New board gives you a starting point for each.">{make}</EmptyPage>
      ) : (
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}>
          {list.map(d => {
            return (
              <div key={d.id} className="rounded-xl border bg-background overflow-hidden flex flex-col" data-testid="board-card">
                <Link to={`/screens/boards/${d.id}`} className="block bg-black/90 p-3 touch-manipulation" aria-label={(mine(d) ? 'Design ' : 'Open ') + d.name}>
                  <div className="flex justify-center items-center min-h-[150px]">
                    {byId[d.id] ? <BoardPreview design={byId[d.id]} data={screenData} tech={tech} width={d.width >= d.height ? 270 : 120} />
                      : <Loader2 className="w-4 h-4 animate-spin text-white/50" />}
                  </div>
                </Link>
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-semibold break-words">{d.name}{d.venue_id && venues.length > 1 && <Chip tone="info" className="ml-2" testid="board-own">Only {venueOf(d)}</Chip>}</p>
                    <Quiet>{usedOn(d)} {d.width} x {d.height}{d.video_secs ? `, with a video of ${d.video_secs} seconds` : ''}.</Quiet>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 mt-auto">
                    <Link to={`/screens/boards/${d.id}`} className={btnCls('plain', 'mr-auto')}>{mine(d) ? 'Design it' : 'Open'}</Link>
                    {canManage && <IconBtn icon={Copy} label={'Copy ' + d.name} onClick={() => copy.mutate(d)} disabled={copy.isPending} />}
                    {mine(d) && <ConfirmDelete onConfirm={() => remove.mutate(d.id)} label={'Delete ' + d.name} confirmLabel="Yes, delete" message={goesFrom(d, 'stops showing it', 'stop showing it')} disabled={remove.isPending} />}
                  </div>
                  {remove.error && remove.variables === d.id && <ErrorNote error={remove.error} />}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {list.length > 0 && (seenAt || withTech) && (
        <Quiet data-testid="boards-as-at">
          {seenAt
            ? (venues.length < 2 || list.every(d => d.venue_id) ? '' : 'Every venue shares these boards' + (list.some(d => d.venue_id) ? ', but for the ones marked Only' : '') + '. ') + 'The pictures show them as at ' + seenAt.name + ', with its sold out dishes' + (withTech ? ' and, ' + previewTechWords(tech) + '.' : '.')
            : 'Store status parts show example kit here, marked as such. Open a board and pick a venue to see its own.'}
        </Quiet>
      )}
      {creating && <NewBoard venues={venues} venueId={venueId} onClose={() => setCreating(false)} onMade={d => { refresh(); navigate(`/screens/boards/${d.id}`) }} sizePick={SizePick} />}
    </Shell>
  )
}

// ── Playlists ───────────────────────────────────────────────────────

/** A list to pick from beside the one that is open: rows [{ id, name, says }]. */
function PickList({ rows, openId, onPick, testid, label }) {
  return (
    <div className="rounded-xl border divide-y overflow-hidden bg-background" role="group" aria-label={label}>
      {rows.map(r => {
        const on = r.id === openId
        return (
          // kit-ok: a whole row that opens one of the list
          <button key={r.id} type="button" onClick={() => onPick(r.id)} aria-pressed={on} data-testid={testid}
            className={cn('w-full text-left px-4 py-3 min-h-[56px] touch-manipulation', on ? 'bg-foreground text-background' : 'hover:bg-accent')}>
            <span className="text-base font-semibold block break-words">{r.name}</span>
            <span className={cn('text-sm block', !on && 'text-muted-foreground')}>{r.says}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * The one picked from the list, beside it from 1000 px. Narrower it is under
 * the list, so it is brought on screen as it opens: else a tap seems to do nothing.
 */
function Opened({ picked, children }) {
  const ref = useRef(null)
  useEffect(() => { if (picked && window.innerWidth < 1000) ref.current?.scrollIntoView({ block: 'start' }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} className="min-w-0">{children}</div>
}

let tmpId = 0
const newKey = () => 'n' + (++tmpId)

const SPEEDS = [[400, 'quickly'], [800, 'at the usual speed'], [1500, 'slowly'], [2500, 'very slowly']]
function speedOptions(current) {
  const list = SPEEDS.map(([value, label]) => ({ value: String(value), label }))
  if (current != null && !SPEEDS.some(([v]) => v === current)) list.push({ value: String(current), label: 'in ' + current / 1000 + ' seconds' })
  return list
}

function PlaylistsPage({ perm, canManage }) {
  const leave = useLeaveQuestion()
  const { data: all = [], isLoading, error, isSuccess } = usePlaylists()
  const { data: designs = [] } = useDesigns()
  const venues = useVenues()
  const limited = useLimited()
  const [venueId] = usePageVenue(venues, { storageKey: SCREENS_PLACE_KEY })
  const playlists = useMemo(() => forVenue(all, venueId), [all, venueId])
  const venueOf = p => venues.find(v => v.id === p.venue_id)?.name
  const [openId, setOpenId] = useState(null)
  const [naming, setNaming] = useState(false)
  const open = playlists.find(p => p.id === openId) || (playlists.length === 1 ? playlists[0] : null)
  const nameOf = id => designs.find(d => d.id === id)?.name || 'a deleted board'
  const make = canManage && <Btn kind={open ? 'plain' : 'main'} onClick={() => leave(() => setNaming(true))}><Plus className="w-4 h-4" /> New playlist</Btn>

  return (
    <Shell page="playlists" perm={perm} wide says={isSuccess ? playlistsSentence(playlists.map(p => withTurns(p, all))) : ' '} tool={!!playlists.length && make}>
      <ErrorNote error={error} />
      {isLoading ? <Loading /> : isSuccess && !playlists.length ? (
        <EmptyPage icon={ListVideo} title="No playlists yet"
          text="A playlist is a list of boards that take turns, or that change with the time of day, such as a lunch board until 15:00 and then a dinner board. It can hold pictures and videos too.">{make}</EmptyPage>
      ) : (
        <div className="grid gap-5 min-[1000px]:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)] items-start">
          <PickList label="Playlists" testid="playlist-pick" openId={open?.id} onPick={id => { if (id !== open?.id) leave(() => setOpenId(id)) }}
            rows={playlists.map(p => ({ id: p.id, name: p.name, says: (p.venue_id && venues.length > 1 ? 'Only ' + venueOf(p) + '. ' : '') + playlistSays(p.items, nameOf) }))} />
          {open ? <Opened key={open.id} picked={open.id === openId}><PlaylistEditor playlist={open} all={all} own={playlists.filter(p => p.in_turn)} venueName={venueOf(open)} venueId={venueId} designs={forVenue(designs, open.venue_id)} shared={limited && !open.venue_id} canManage={canManage && (!limited || !!open.venue_id)} onDeleted={() => setOpenId(null)} /></Opened>
            : <Quiet>Pick a playlist to see it.</Quiet>}
        </div>
      )}
      {naming && <NewPlaylist venues={venues} venueId={venueId} onClose={() => setNaming(false)} onMade={p => { setNaming(false); setOpenId(p.id) }} />}
    </Shell>
  )
}

function NewPlaylist({ venues, venueId, onClose, onMade }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const limited = useLimited()
  const [whose, setWhose] = useState(null)
  const make = useMutation({
    mutationFn: () => api.post('/screens/playlists', { name: name.trim(), venue_id: limited ? venueId : whose }),
    onSuccess: async p => { await qc.invalidateQueries({ queryKey: ['screen-playlists'] }); onMade(p) },
  })
  const go = () => { if (name.trim() && !make.isPending) make.mutate() }
  return (
    <Modal title="New playlist" onClose={onClose} footer={<WindowFoot label="Make the playlist" onSave={go} busy={make.isPending} disabled={!name.trim()} onCancel={onClose} error={make.error} />}>
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go() }} placeholder="e.g. Weekday menus" autoFocus maxLength={120} /></Field>
      <WhosePick venues={venues} venueId={venueId} value={whose} onChange={setWhose} what="playlist" />
    </Modal>
  )
}

const playlistForm = p => ({ name: p.name, in_turn: !!p.in_turn, fallback_design_id: p.fallback_design_id || null, items: p.items.map(i => ({ ...i, key: i.id })) })
// What PUT /screens/playlists/:id takes for a board of the list: the whole list is replaced.
const sentItem = ({ design_id, venue_turn, duration_secs, schedule, transition, transition_ms }) =>
  ({ design_id: design_id || null, venue_turn: !!venue_turn, duration_secs, schedule: isScheduled(schedule) ? schedule : null, transition: transition || 'fade', transition_ms: transition_ms ?? DEFAULT_TRANSITION_MS })
const playlistBody = f => ({ name: f.name.trim(), in_turn: f.in_turn, fallback_design_id: f.fallback_design_id, items: f.items.map(sentItem) })

function PlaylistEditor({ playlist, all, own, venueName, venueId, designs, shared, canManage, onDeleted }) {
  const api = useApi()
  const qc = useQueryClient()
  // Where this playlist is on, for its preview's sold out dishes and kit.
  const venues = useVenues()
  const { data: screenList } = useScreens()
  const { data: walls = [] } = useWalls()
  const shownAt = useMemo(() => venuesShowing({ playlistId: playlist.id }, { screens: screenList?.screens || [], walls, playlists: all, venues }),
    [playlist.id, screenList, walls, all, venues])
  const used = withTurns(playlist, all)
  const { form, set, dirty, others, kept, reset } = useForm(playlist, playlistForm, playlistBody)
  const { name, items } = form
  const setItems = fn => set(f => ({ items: fn(f.items) }))
  const refresh = () => { qc.invalidateQueries({ queryKey: ['screen-playlists'] }); qc.invalidateQueries({ queryKey: ['screens'] }) }
  const save = useMutation({ mutationFn: sent => api.put(`/screens/playlists/${playlist.id}`, playlistBody(sent)), onSuccess: (out, sent) => { kept(out, sent); return refresh() } })
  const remove = useMutation({ mutationFn: () => api.delete(`/screens/playlists/${playlist.id}`), onSuccess: () => { refresh(); onDeleted() } })
  const setItem = (key, patch) => setItems(list => list.map(i => (i.key === key ? { ...i, ...patch } : i)))
  const designName = id => (id ? designs.find(d => d.id === id)?.name || 'A deleted board' : 'the venue\'s own')
  const addLine = more => setItems(list => [...list, { key: newKey(), design_id: null, venue_turn: false, duration_secs: 15, schedule: null, transition: 'fade', transition_ms: DEFAULT_TRANSITION_MS, ...more }])
  // Pictures and videos picked here are made for the size the playlist's boards have.
  const size = designs.find(d => d.id === (items.find(i => i.design_id)?.design_id)) || { width: 1920, height: 1080 }
  const ownWords = playlist.venue_id ? '' : own.length ? 'Here that is ' + own.map(p => p.name).join(' and ') + '.' : 'This venue has none yet, so here it is left out. A venue\'s own playlist takes its turn when that is ticked on it.'
  const videoSecs = id => designs.find(d => d.id === id)?.video_secs || 0
  // The venue's turn is its own playlists' boards, as services/screenSvc.js playlistItems() has it.
  const shownItems = items.flatMap(i => (i.venue_turn ? own.flatMap(p => p.items.filter(o => o.design_id).map(o => ({ ...o, within: i.schedule }))) : [i]))
  const onNow = itemsOnAt(form.fallback_design_id ? [...shownItems, { design_id: form.fallback_design_id, fallback: true }] : shownItems, localParts(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone))
  // SortableRows keeps its own order from `items`: give it a stable array.
  const sortable = useMemo(() => items.map(i => ({ ...i, id: i.key })), [items])

  return (
    <Section title={playlist.name} hint={(venueName ? venueName + '\'s own. ' : '') + usedOn(used)}
      actions={canManage && <ConfirmDelete onConfirm={() => remove.mutate()} label="Delete the playlist" confirmLabel="Yes, delete" message={goesFrom(used, 'goes dark', 'go dark')} disabled={remove.isPending} />}>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        {shared && <Note tone="info" testid="playlist-shared">Every venue shares this playlist, so you can look but not change it.</Note>}
        <Field label="Name"><input className={inputCls} value={name} onChange={e => set({ name: e.target.value })} maxLength={120} /></Field>
        {playlist.venue_id && <Check label="Takes its turn in the group's playlists" hint="Where a playlist every venue shares has The venue's own in it, these show there." checked={form.in_turn} onChange={v => set({ in_turn: v })} testid="playlist-in-turn" />}
        <Field group label="What it shows, in order" hint={items.length > 1 ? 'With no times set they take turns. With times, one shows only then.' : null}>
          <div className="space-y-3">
            {!items.length && <Quiet>Nothing in it yet. A screen with this playlist shows nothing.</Quiet>}
            {items.length > 0 && (
              <SortableRows items={sortable} locked={!canManage}
                onReorder={keys => setItems(list => keys.map(k => list.find(i => i.key === k)))}
                renderItem={it => (
                  <div className="py-2 space-y-3" data-testid="playlist-item">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>Show</span>
                      {it.venue_turn ? <span className="flex-1 min-w-[160px] font-semibold" data-testid="venue-turn">The venue&apos;s own</span> : (
                        <Pick value={it.design_id} onChange={v => setItem(it.key, { design_id: v })} label="Board, picture or video" className="flex-1 min-w-[160px]">
                          {!designs.some(d => d.id === it.design_id) && <option value={it.design_id}>{designName(it.design_id)}</option>}
                          <BoardOptions designs={designs} />
                        </Pick>
                      )}
                      {!it.venue_turn && <span className="inline-flex items-center gap-2">for <PxBox value={it.duration_secs} min={3} max={3600} suffix="seconds" onChange={v => setItem(it.key, { duration_secs: v })} className="w-36" /></span>}
                      {canManage && <IconBtn icon={X} label={'Take ' + designName(it.design_id) + ' out'} onClick={() => setItems(list => list.filter(i => i.key !== it.key))} />}
                    </div>
                    {it.venue_turn && <Quiet>Each venue&apos;s own playlists show here, for the times set on them. {ownWords}</Quiet>}
                    {videoSecs(it.design_id) > 0 && videoSecs(it.design_id) !== it.duration_secs && (
                      <Btn onClick={() => setItem(it.key, { duration_secs: Math.max(3, videoSecs(it.design_id)) })}><Film className="w-4 h-4" /> As long as its video, {videoSecs(it.design_id)} seconds</Btn>
                    )}
                    <ScheduleEditor value={it.schedule} onChange={sc => setItem(it.key, { schedule: sc })} alwaysLabel="All the time" />
                    {!it.venue_turn && <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span>It comes on with</span>
                      <Pick value={it.transition || 'fade'} onChange={v => setItem(it.key, { transition: v })} label="Transition" options={TRANSITIONS.map(t => ({ value: t.key, label: t.label }))} />
                      {(it.transition || 'fade') !== 'none' && (
                        <Pick value={String(it.transition_ms ?? DEFAULT_TRANSITION_MS)} onChange={v => setItem(it.key, { transition_ms: Number(v) })} label="Transition speed" options={speedOptions(it.transition_ms)} />
                      )}
                    </div>}
                  </div>
                )} />
            )}
            {canManage && (
              <div className="flex flex-wrap gap-2">
                {designs.some(d => !isMedia(d)) && <Btn onClick={() => addLine({ design_id: designs.find(d => !isMedia(d)).id })}><Plus className="w-4 h-4" /> Add a board</Btn>}
                <MediaButtons size={size} venueId={playlist.venue_id} words={['Add a picture', 'Add a video']} onMade={d => addLine({ design_id: d.id, duration_secs: Math.max(3, d.video_secs || 15) })} />
                {!playlist.venue_id && venues.length > 1 && !items.some(i => i.venue_turn) && <Btn onClick={() => addLine({ venue_turn: true })} data-testid="add-turn"><Plus className="w-4 h-4" /> Add the venue&apos;s own</Btn>}
              </div>
            )}
          </div>
        </Field>
        <Field label="When nothing is on" hint="With times on every line there can be gaps between them.">
          <Pick className="w-full" label="When nothing is on" value={form.fallback_design_id || ''} onChange={v => set({ fallback_design_id: v || null })} data-testid="playlist-fallback">
            <option value="">Nothing, the screen is dark</option>
            {form.fallback_design_id && !designs.some(d => d.id === form.fallback_design_id) && <option value={form.fallback_design_id}>A deleted board</option>}
            <BoardOptions designs={designs} />
          </Pick>
        </Field>
      </ReadOnlyFieldset>
      {canManage && others && <Note testid="playlist-others">{othersSaved('this playlist')}</Note>}
      {canManage && (
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(form)} label="Save changes" disabled={!name.trim()} refused={!name.trim() && <span className="text-amber-800">Give the playlist a name.</span>}>
          {dirty && <ConfirmDelete text="Discard changes" label="Discard changes" confirmLabel="Yes, discard them" onConfirm={() => { save.reset(); reset() }} disabled={save.isPending} />}
        </SaveRow>
      )}
      <ErrorNote error={remove.error} />
      {/* Outside the locked form: someone who can only view can still play the preview. */}
      {items.some(i => i.design_id) && <PlaylistPreview items={items} shownAt={shownAt} onlyVenue={venues.length === 1 ? venues[0] : null} />}
      <Quiet data-testid="playlist-on-now">
        {onNow.length ? 'On now: ' + onNow.map(i => designName(i.design_id)).join(', ') + '.' : 'Nothing is on now, so the screen is dark.'}{' '}
        Times are the venue&apos;s own. A time ends just before its end, so 11:00 to 15:00 hands over to 15:00 to 22:00. One from 22:00 to 02:00 goes on past midnight.
      </Quiet>
    </Section>
  )
}

// ── Walls ───────────────────────────────────────────────────────────
// Several screens showing one board (or playlist) between them: each shows
// its own part (wallRegion() in shared/screenLayout.js), and they change
// boards and play videos together because each works it out from the clock.

function WallsPage({ perm, canManage }) {
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const venues = useVenues()
  const [venueId] = usePageVenue(venues, { storageKey: SCREENS_PLACE_KEY })
  const { data: allWalls = [], isLoading, error, isSuccess } = useWalls()
  const walls = useMemo(() => allWalls.filter(w => w.venue_id === venueId), [allWalls, venueId])
  const { data: designs = [] } = useDesigns()
  const { data: playlists = [] } = usePlaylists()
  const { data: screenList } = useScreens()
  const [openId, setOpenId] = useState(null)
  const [making, setMaking] = useState(false)
  useEffect(() => { setMaking(false) }, [venueId])
  const open = walls.find(w => w.id === openId) || (walls.length === 1 ? walls[0] : null)
  const make = canManage && venueId && <Btn kind={open ? 'plain' : 'main'} onClick={() => leave(() => setMaking(true))}><Plus className="w-4 h-4" /> New wall</Btn>

  return (
    <Shell page="walls" perm={perm} wide says={isSuccess ? wallsSentence(walls) : ' '} tool={!!walls.length && make}>
      <ErrorNote error={error} />
      {isLoading ? <Loading /> : isSuccess && !walls.length ? (
        <EmptyPage icon={Grid2x2} title="No walls here yet"
          text="A wall is several screens side by side that show one picture between them. They change boards and play videos together.">{make}</EmptyPage>
      ) : (
        <div className="grid gap-5 min-[1000px]:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)] items-start">
          <PickList label="Walls" testid="wall-pick" openId={open?.id} onPick={id => { if (id !== open?.id) leave(() => setOpenId(id)) }}
            rows={walls.map(w => ({ id: w.id, name: w.name, says: wallSays(w) }))} />
          {open ? (
            <Opened key={open.id} picked={open.id === openId}>
              <WallEditor wall={open} walls={allWalls} screens={screenList?.screens || []} designs={designs} playlists={playlists}
                venues={venues} canManage={canManage} onDeleted={() => setOpenId(null)} />
            </Opened>
          ) : <Quiet>Pick a wall to see it.</Quiet>}
        </div>
      )}
      {making && <NewWall venueId={venueId} venueName={venues.length > 1 ? venues.find(v => v.id === venueId)?.name : null} onClose={() => setMaking(false)}
        onMade={async w => { await qc.invalidateQueries({ queryKey: ['screen-walls'] }); setMaking(false); setOpenId(w.id) }} />}
    </Shell>
  )
}

function NewWall({ venueId, venueName, onClose, onMade }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [size, setSize] = useState({ cols: 2, rows: 1 })
  const make = useMutation({ mutationFn: () => api.post('/screens/walls', { name: name.trim(), venue_id: venueId, ...size, gap: 0 }), onSuccess: onMade })
  const go = () => { if (name.trim() && !make.isPending) make.mutate() }
  return (
    <Modal title={'New wall' + (venueName ? ' at ' + venueName : '')} onClose={onClose}
      footer={<WindowFoot label="Make the wall" onSave={go} busy={make.isPending} disabled={!name.trim()} onCancel={onClose} error={make.error} />}>
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go() }} autoFocus maxLength={80} placeholder="e.g. Counter wall" /></Field>
      <GridSize {...size} onChange={setSize} />
    </Modal>
  )
}

const ONE_TO_SIX = [1, 2, 3, 4, 5, 6].map(n => ({ value: String(n), label: String(n) }))
function GridSize({ cols, rows, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Pick value={String(cols)} onChange={v => onChange({ cols: Number(v), rows })} label="Screens across" options={ONE_TO_SIX} /> screens across and
      <Pick value={String(rows)} onChange={v => onChange({ cols, rows: Number(v) })} label="Screens down" options={ONE_TO_SIX} /> down
    </div>
  )
}

const wallForm = w => ({
  name: w.name, venue_id: w.venue_id, cols: w.cols, rows: w.rows, gap: w.gap, design_id: w.design_id, playlist_id: w.playlist_id,
  places: Object.fromEntries(w.places.map(p => [p.col + ':' + p.row, p.screen_id])),
})
// What PUT /screens/walls/:id takes: the places still on the grid, left to right, top to bottom.
const wallBody = ({ places, ...f }) => ({
  ...f, name: f.name.trim(),
  places: Object.entries(places)
    .map(([k, id]) => ({ col: Number(k.split(':')[0]), row: Number(k.split(':')[1]), screen_id: id }))
    .filter(p => p.screen_id && p.col < f.cols && p.row < f.rows)
    .sort((a, b) => a.row - b.row || a.col - b.col),
})

function WallEditor({ wall, walls, screens, designs, playlists, venues, canManage, onDeleted }) {
  const limited = useLimited()
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const navigate = useNavigate()
  const { form: f, set, dirty, others, kept, reset } = useForm(wall, wallForm, wallBody)
  const body = wallBody(f)
  const placeList = body.places
  const [made, setMade] = useState(null)
  const refresh = () => Promise.all(['screen-walls', 'screens', 'screen-designs', 'screen-playlists'].map(k => qc.invalidateQueries({ queryKey: [k] })))
  const save = useMutation({ mutationFn: sent => api.put(`/screens/walls/${wall.id}`, wallBody(sent)), onSuccess: (out, sent) => { kept(out, sent); return refresh() } })
  const remove = useMutation({ mutationFn: () => api.delete(`/screens/walls/${wall.id}`), onSuccess: () => { refresh(); onDeleted() } })

  const venueScreens = screens.filter(s => s.venue_id === f.venue_id)
  const byId = Object.fromEntries(screens.map(s => [s.id, s]))
  const wallName = id => walls.find(w => w.id === id)?.name
  // The board size that fits: the first screen's size times the grid.
  const firstScreen = byId[placeList[0]?.screen_id]
  const sw = firstScreen?.width || 1920, sh = firstScreen?.height || 1080
  const best = wallBoardSize(sw, sh, f.cols, f.rows, f.gap)
  const shown = f.design_id || firstBoard(playlists.find(p => p.id === f.playlist_id))
  const { data: full } = useQuery({
    queryKey: ['screen-design', shown], queryFn: () => api.get(`/screens/designs/${shown}`), enabled: !!shown,
  })
  const boardOf = designs.find(d => d.id === shown)
  const sizeOff = boardOf && (boardOf.width !== best.width || boardOf.height !== best.height)

  const makeBoard = useMutation({
    mutationFn: () => api.post('/screens/designs', {
      name: `${f.name.trim() || 'Wall'} board`, width: best.width, height: best.height,
      layout: { guide_cols: f.cols, guide_rows: f.rows, guide_gap: f.gap }, venue_id: limited ? f.venue_id : null,
    }),
    onSuccess: d => { set({ design_id: d.id, playlist_id: null }); setMade(d); qc.invalidateQueries({ queryKey: ['screen-designs'] }) },
  })

  // A screen is in one place: put in another, it leaves the one it had.
  const putScreen = (key, id) => set(x => {
    const next = {}
    for (const [k, v] of Object.entries(x.places)) if (v && v !== id && k !== key) next[k] = v
    if (id) next[key] = id
    return { places: next }
  })

  const labels = Object.fromEntries(placeList.map(p => [p.col + ':' + p.row, byId[p.screen_id]?.name || '']))

  return (
    <Section title={wall.name} hint={wallSays(wall)}
      actions={canManage && <ConfirmDelete onConfirm={() => remove.mutate()} label="Delete the wall" confirmLabel="Yes, delete" message={wall.places.length ? 'Its screens go back to their own boards.' : ''} disabled={remove.isPending} />}>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-5">
        <Field label="Name"><input className={inputCls} value={f.name} onChange={e => set({ name: e.target.value })} maxLength={80} /></Field>
        <Field group label="Its shape"><GridSize cols={f.cols} rows={f.rows} onChange={set} /></Field>
        <Field group label="Which screen goes where" hint="As you look at the wall. A screen can be in one place, so picking it again moves it.">
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${f.cols}, minmax(0, 1fr))` }} data-testid="wall-places">
            {Array.from({ length: f.rows }).flatMap((_, row) => Array.from({ length: f.cols }).map((__, col) => {
              const key = col + ':' + row
              const place = placeName({ cols: f.cols, rows: f.rows, col, row })
              return (
                <label key={key} className="rounded-lg border bg-background p-2 space-y-1 block">
                  <span className="block text-sm first-letter:uppercase">{place}</span>
                  <Pick value={f.places[key] || ''} onChange={v => putScreen(key, v || null)} label={'Screen ' + place} className="w-full px-2"
                    options={[{ value: '', label: 'No screen' }, ...venueScreens.map(s => ({ value: s.id, label: s.name + (s.wall && s.wall.id !== wall.id ? ` (in ${wallName(s.wall.id) || 'another wall'})` : '') }))]} />
                </label>
              )
            }))}
          </div>
          {!venueScreens.length && <span className="block text-sm text-muted-foreground mt-2">No screens at this venue yet. Add them on Screens.</span>}
        </Field>
        <Field group label="What it shows">
          <ContentPicker designs={designs} playlists={playlists} venueId={f.venue_id} size={best} value={f} onChange={set} />
          {sizeOff && <Note className="mt-3">{boardOf.name} is {boardOf.width} x {boardOf.height}. This wall is {best.width} x {best.height}, so each screen would show black bars.</Note>}
          {canManage && (!boardOf || sizeOff) && <Btn className="mt-3" onClick={() => makeBoard.mutate()} busy={makeBoard.isPending}><Plus className="w-4 h-4" /> Make a board {best.width} x {best.height}, the size of the wall</Btn>}
          {made && made.id === f.design_id && (
            <span className="flex flex-wrap items-center gap-3 mt-3 text-sm">
              <span className="flex-1 min-w-[14rem]">{made.name} is made and picked. Save the wall, then design it. Dashed lines show where the screens meet.</span>
              <Btn onClick={() => leave(() => navigate(`/screens/boards/${made.id}`))}>Design it</Btn>
            </span>
          )}
          <ErrorNote error={makeBoard.error} />
        </Field>
        <Fold id="wall-more" title="Frames and venue" says={(f.gap ? f.gap + ' px hidden behind the frames' : 'Nothing hidden behind the frames') + (venues.length > 1 ? ', at ' + (venues.find(v => v.id === f.venue_id)?.name || '') : '')}>
          <PxBox label="Hidden where two screens meet" value={f.gap} min={0} max={400} onChange={v => set({ gap: v })} className="max-w-[240px]" />
          <Quiet>So that lines and words run straight across the frames. 0 for screens with no frame.</Quiet>
          {venues.length > 1 && (
            <Field label="Venue" hint="Only this venue's screens can be in the wall. Another one empties its places.">
              <Pick className="w-full" label="Venue" value={f.venue_id} onChange={v => set({ venue_id: v, places: {}, ...(designs.some(d => d.id === f.design_id && d.venue_id) ? { design_id: null } : {}), ...(playlists.some(p => p.id === f.playlist_id && p.venue_id) ? { playlist_id: null } : {}) })} options={venues.map(v => ({ value: v.id, label: v.name }))} />
            </Field>
          )}
        </Fold>
      </ReadOnlyFieldset>
      {full && <div className="overflow-x-auto"><WallPreview design={full} venueId={f.venue_id} cols={f.cols} rows={f.rows} gap={f.gap} labels={labels} /></div>}
      {canManage && others && <Note testid="wall-others">{othersSaved('this wall')}</Note>}
      {canManage && (
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(f)} label="Save changes" disabled={!f.name.trim()} refused={!f.name.trim() && <span className="text-amber-800">Give the wall a name.</span>}>
          {dirty && <ConfirmDelete text="Discard changes" label="Discard changes" confirmLabel="Yes, discard them" onConfirm={() => { save.reset(); reset() }} disabled={save.isPending} />}
        </SaveRow>
      )}
      <ErrorNote error={remove.error} />
    </Section>
  )
}

export default inRole('screens', 'Digital signage', Screens)
