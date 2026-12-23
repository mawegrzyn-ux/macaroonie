// src/pages/MenuTimes.jsx
//
// Menus > Menu times (/menus/times, migration 230): when each menu is on at
// a venue, for the website (online ordering), the self-order kiosks and the
// tills. Each menu has its own times (days, times of day and dates; none =
// any time); each place follows them, is on at any time, has its own times,
// or is off. The rules are shared/menuTimes.js, the same the API, the tills
// and the kiosks use; what is on now in words is components/menus/
// menuTimesWords.js. Menus view reads, Menus manage saves (one Save).

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock, Loader2, Globe, Monitor, ShoppingCart, UtensilsCrossed } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useNow } from '@/hooks/useNow'
import { useSavedDraft } from '@/hooks/useSavedDraft'
import { inRole } from '@/components/InRole'
import { menuTimesSentence } from '@/components/menus/menuTimesWords'
import { ScheduleEditor, scheduleWords } from '@/components/orders/ScheduleEditor'
import { Btn, EmptyPage, ErrorNote, Modal, Note, PageHeader, Pick, SaveRow, Section, ViewOnly, btnCls } from '@/components/kit'
import { venueNow } from '@shared/promotions.js'
import {
  CHANNELS, CHANNEL_LABELS, USES, USE_LABELS, channelTimes, cleanRow, menuTimesProblems, menuTimesWarnings, venuePlaces,
} from '@shared/menuTimes.js'
import { usePageVenue } from '@/components/layout/venue'

const ICONS = { web: Globe, kiosk: Monitor, till: ShoppingCart }

// What a row sends: the menu, its times and the three channels.
const bodyOf = r => ({ menu_id: r.menu_id, times: r.times, web: r.web, kiosk: r.kiosk, till: r.till })

/** The window for a schedule: the menu's own times, or a place's own times. */
function TimesWindow({ title, hint, value, today, onDone, onClose }) {
  const [sched, setSched] = useState(value || null)
  return (
    <Modal title={title} onClose={onClose} dirty={JSON.stringify(sched) !== JSON.stringify(value || null)}
      footer={<>
        <Btn kind="main" onClick={() => onDone(sched)} data-testid="mt-times-done">Use these times</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-lg font-semibold" data-testid="mt-times-label">{scheduleWords(sched, today)}</p>
      <p className="text-sm text-muted-foreground">{hint}</p>
      <ScheduleEditor alwaysOpen value={sched} onChange={setSched} alwaysLabel="Any time" resetLabel="Clear them: on at any time" />
    </Modal>
  )
}

/** One place for a menu: Off, Menu's times, Any time or Own times, and what that comes to. */
function PlaceCell({ row, ch, name, today, onChange, onEditOwn, problem, canManage }) {
  const cell = row[ch]
  const Icon = ICONS[ch]
  const times = channelTimes(row, ch)
  return (
    <div className="rounded-xl bg-background border p-3 space-y-2" data-testid="mt-cell" data-channel={ch} data-use={cell.use}>
      <p className="text-sm font-semibold flex items-center gap-2"><Icon className="w-4 h-4 text-muted-foreground" /> {CHANNEL_LABELS[ch]}</p>
      <Pick value={cell.use} label={name + ' on ' + CHANNEL_LABELS[ch].toLowerCase()} disabled={!canManage} className="w-full"
        onChange={use => {
          if (use === 'own') return onEditOwn(cell.times || row.times || null)
          onChange({ use, times: null })
        }}
        options={USES.map(u => ({ value: u, label: USE_LABELS[u] }))} />
      <p className={cn('text-sm', times === false && 'text-muted-foreground')} data-testid="mt-cell-label">{times === false ? 'Not shown there.' : scheduleWords(times, today, 'All day, every day')}</p>
      {cell.use === 'own' && canManage && <Btn onClick={() => onEditOwn(cell.times)} data-testid="mt-cell-edit">Change times</Btn>}
      {problem && <p className="text-sm text-red-700" role="alert" data-testid="mt-cell-problem">{problem}</p>}
    </div>
  )
}

function MenuTimes() {
  const api = useApi()
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  // Everything below is one venue's: another starts afresh, and a save still on its way answers the one it was for.
  return <VenueTimes key={venueId} venueId={venueId} noVenues={isSuccess && !venues.length} />
}

function VenueTimes({ venueId, noVenues }) {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('menus')
  const canManage = perm.canManage

  const key = ['menu-times', venueId]
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/menu-times/venues/${venueId}`), enabled: !!venueId })
  const saved = useMemo(() => (q.data?.rows || []).map(r => cleanRow(r)), [q.data])
  const [draft, setDraft, savedAs] = useSavedDraft(saved, rows => rows.map(r => structuredClone(r)))
  const [editing, setEditing] = useState(null)   // { menuId, ch (null = the menu's times), value }

  const save = useMutation({
    mutationFn: rows => api.put(`/menu-times/venues/${venueId}`, { rows: rows.map(bodyOf) }),
    onSuccess: (view, sent) => {
      savedAs(sent)
      qc.setQueryData(key, view)
      qc.invalidateQueries({ queryKey: ['ordering-settings', venueId] })
    },
  })

  const data = q.data
  const menus = data?.menus || []
  const byId = Object.fromEntries(menus.map(m => [m.id, m]))
  const names = Object.fromEntries(menus.map(m => [m.id, m.name]))
  const now = useNow()
  const at = data ? venueNow(data.venue.timezone, new Date(now)) : null
  const today = at?.date ?? null
  const rows = draft || []
  const problems = menuTimesProblems(rows, names)
  const warnings = menuTimesWarnings(rows, names, today)
  const problemOf = (menuId, ch) => problems.find(p => p.menu_id === menuId && p.channel === ch)?.message || null
  const dirty = !!draft && JSON.stringify(draft.map(bodyOf)) !== JSON.stringify(saved.map(bodyOf))

  const setRow = (menuId, patch) => setDraft(d => d.map(r => (r.menu_id === menuId ? cleanRow({ ...r, ...patch }) : r)))
  const setCell = (menuId, ch, cell) => setRow(menuId, { [ch]: cell })
  const openTimes = (menuId, ch, value) => setEditing({ menuId, ch, value })
  const doneTimes = sched => {
    const { menuId, ch } = editing
    if (ch) setCell(menuId, ch, { use: 'own', times: sched })
    else setRow(menuId, { times: sched })
    setEditing(null)
  }

  const streams = (data?.streams || []).filter(s => s.menu_ids.length)
  const tills = data?.devices?.till || 0
  const kiosks = data?.devices?.kiosk || 0
  const orderingOff = !!data?.ordering && !data.ordering.is_enabled
  const places = venuePlaces({ online: !orderingOff, kiosks, tills, byStream: streams.length > 0 })
  const says = data ? menuTimesSentence({ rows: saved, menus, places, at }) : ' '

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Menu times" says={says}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-4">
          {noVenues && <EmptyPage icon={Clock} title="Add a venue first" text="Each venue has its own menu times." />}
          {venueId && (q.isLoading || (data && !draft)) && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          <ErrorNote error={q.error} />

          {data && !menus.length && (
            <EmptyPage icon={UtensilsCrossed} title="No menus yet" text="Build a menu first, then say here when it is on.">
              <Link to="/menus" className={btnCls('main')}>Go to Menus</Link>
            </EmptyPage>
          )}

          {data && draft && menus.length > 0 && (
            <>
              <p className="text-sm text-muted-foreground max-w-3xl">
                Give a menu its times, and the website, the kiosks and the tills follow them. Any of them can be set apart: on at any time, at times of its own, or off.
              </p>
              {orderingOff && (
                <Note testid="mt-note-ordering">
                  Online ordering is switched off here. What you set for the website counts once it is on in <Link to="/orders/settings" className="underline">Online ordering setup</Link>.
                </Note>
              )}
              <div className="space-y-4" data-testid="mt-table">
                {rows.map(r => {
                  const menu = byId[r.menu_id]
                  if (!menu) return null
                  const problem = problemOf(r.menu_id, null)
                  return (
                    <div key={r.menu_id} data-testid="mt-row" data-menu={r.menu_id}>
                      <Section title={menu.name} hint={menu.own ? 'This venue only' : 'Shared by every venue'}
                        actions={canManage && <Btn onClick={() => openTimes(r.menu_id, null, r.times)} data-testid="mt-times-edit"><Clock className="w-4 h-4" /> {r.times ? 'Change its times' : 'Set its times'}</Btn>}>
                        {!menu.live ? <Note testid="mt-not-live">Not published yet: nobody sees it until it is.</Note>
                          : !menu.shown && <Note testid="mt-hidden">Hidden from guests. Tick Show it to guests in its settings, then publish it.</Note>}
                        <div data-testid="mt-times">
                          <p className="text-lg font-semibold" data-testid="mt-times-text">{scheduleWords(r.times, today)}</p>
                          {problem && <p className="text-sm text-red-700" role="alert" data-testid="mt-times-problem">{problem}</p>}
                        </div>
                        <div className="grid gap-3 md:grid-cols-3">
                          {CHANNELS.map(ch => (
                            <PlaceCell key={ch} row={r} ch={ch} name={menu.name} today={today} canManage={canManage} problem={problemOf(r.menu_id, ch)}
                              onChange={cell => setCell(r.menu_id, ch, cell)} onEditOwn={v => openTimes(r.menu_id, ch, v)} />
                          ))}
                        </div>
                      </Section>
                    </div>
                  )
                })}
              </div>

              {warnings.length > 0 && (
                <div className="space-y-2" data-testid="mt-warnings">
                  {warnings.map((w, i) => <Note key={i} tone="info" testid="mt-warning">{w.message}</Note>)}
                </div>
              )}

              <div className="text-sm text-muted-foreground max-w-3xl space-y-2" data-testid="mt-notes">
                <p data-testid="mt-note-devices">
                  {'This venue has ' + tills + ' till' + (tills === 1 ? '' : 's') + ' and ' + kiosks + ' kiosk' + (kiosks === 1 ? '' : 's') + '. '}
                  {streams.length
                    ? 'They show the menus their revenue stream offers: ' + streams.map(s => s.name + ' (' + s.menu_ids.map(id => names[id]).filter(Boolean).join(', ') + ')').join('; ') + '.'
                    : 'They show every menu here, at its times.'}
                </p>
                <p>
                  Several menus can be on at once: each place shows them all. With no menu on, a till shows every menu (staff can pick in More, Menus) and a kiosk doesn&apos;t take orders.
                  Changes reach the website at once, and the tills and kiosks within a minute.
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {data && draft && menus.length > 0 && canManage && (
        <div className="shrink-0 border-t bg-background px-4 sm:px-6 py-3">
          <SaveRow testid="mt-save-bar" label="Save menu times" dirty={dirty} mutation={save} onSave={() => save.mutate(draft)} disabled={problems.length > 0}
            refused={problems.length ? <span className="text-red-700" data-testid="mt-problem">{problems[0].message}</span> : undefined}>
            <Btn onClick={() => { setDraft(saved.map(r => structuredClone(r))); save.reset() }} disabled={!dirty || save.isPending} data-testid="mt-discard">Undo changes</Btn>
          </SaveRow>
        </div>
      )}

      {editing && (
        <TimesWindow
          title={editing.ch ? `${names[editing.menuId]} on ${CHANNEL_LABELS[editing.ch].toLowerCase()}: own times` : `${names[editing.menuId]}: when it is on`}
          hint={editing.ch
            ? `Only ${CHANNEL_LABELS[editing.ch].toLowerCase()} use these. The other places keep their own setting. Clear them to have it on at any time there.`
            : 'Every place set to Menu\'s times follows these. With none set it is on at any time.'}
          value={editing.value} today={today} onDone={doneTimes} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

export default inRole('menus', 'Menu times', MenuTimes)
