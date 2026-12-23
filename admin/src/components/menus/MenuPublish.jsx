// src/components/menus/MenuPublish.jsx
//
// Menu publishing (migration 165). The menu tables are the draft the Menus
// page edits; guests, the till, Deliveroo, cooking checks and the allergen
// lookup see the live version, which only changes when a menu is published
// (now or at a set time).
//
//   PublishButton    the menu editor's Publish button, next to Save: a small
//                    badge with the number of saved changes not live yet (New
//                    when never published, a clock when one is set to go
//                    live); it opens the Publish window: what is live, what
//                    changes for guests, Publish now or later, what is set to
//                    go live, earlier versions (back into the editor), Undo.
//                    With changes not saved it saves first.
//   useOpenPreview() opens the print page for the saved draft or a given
//                    publish through an hour-long preview link.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { CalendarClock, ChevronDown, ChevronRight, Loader2, Printer, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useStepGuard } from '@/hooks/useStepGuard'
import { liveWords } from './menuWords'
import { Ask, Btn, Chip, DateButton, ErrorNote, Field, Modal, Note, Pick, inputCls } from '@/components/kit'

const when = iso => (iso ? format(typeof iso === 'string' ? parseISO(iso) : iso, 'EEE d MMM yyyy, HH:mm') : '')
const KIND_TONE = { price: 'due', options: 'due', added: 'done', removed: 'late' }
const KIND_LABEL = { price: 'Price', options: 'Options', added: 'Added', removed: 'Removed', section: 'Section', menu: 'Menu', dish: 'Dish', notes: 'Notes' }
const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's')

/** Opens the print page (or the dietary list) for the saved draft or a publish. */
export function useOpenPreview() {
  const api = useApi()
  return async (menuId, { releaseId = null, view = null, design = null } = {}) => {
    // Open the tab now: a tab opened after the request returns is a pop-up
    // most browsers block.
    const tab = window.open('', '_blank')
    try {
      const r = await api.post(`/menus/${menuId}/preview-link`, { release_id: releaseId })
      const url = r.path + (view ? '&view=' + view : '') + (design ? '&design=' + design : '')
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (e) {
      tab?.close()
      console.error('Preview link failed', e)
    }
  }
}

const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`)

/** The publishing status of a menu (shared by the button and its window). */
function usePublishStatus(menuId) {
  const api = useApi()
  return useQuery({
    queryKey: ['menu-publish', menuId],
    queryFn: () => api.get(`/menus/${menuId}/publish`),
  })
}

/** What the status says in a few words. */
function statusLine(st) {
  if (!st.live) return 'Not live yet'
  return st.in_sync ? 'Live, nothing waiting' : count((st.changes || []).length, 'change') + ' not live'
}

/**
 * The editor's Publish button, beside Save, and its window. It is the filled
 * button once everything is saved and something waits to go live. dirty = the
 * editor holds changes that aren't saved: publishing uses the saved menu, so
 * the window saves first (onSave). hidden = the saved menu isn't shown to
 * guests.
 */
export function PublishButton({ menuId, dirty, canManage, onSave = null, canSave = true, hidden = false, empty = false }) {
  const { data: st } = usePublishStatus(menuId)
  const [open, setOpen] = useState(false)
  const changes = (st?.changes || []).length
  const waiting = !!st && !st.in_sync
  const scheduled = (st?.scheduled || [])[0]
  const title = !st ? 'Publish' : [statusLine(st), scheduled && 'goes live ' + when(scheduled.goes_live_at)].filter(Boolean).join(', ')
  return (
    <>
      <Btn kind={canManage && waiting && !dirty && !empty ? 'main' : 'plain'} onClick={() => setOpen(true)} title={title} aria-label={(canManage ? 'Publish' : 'Publishing') + ': ' + title} data-testid="publish-button">
        {canManage ? 'Publish' : 'Publishing'}
        {scheduled && <CalendarClock className="w-4 h-4" aria-hidden="true" />}
        {waiting && (st.live ? changes > 0 : true) && (
          <span data-testid="publish-indicator" className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-amber-100 text-amber-900 text-xs font-bold leading-[22px] text-center">{st.live ? (changes > 99 ? '99+' : changes) : 'New'}</span>
        )}
      </Btn>
      {open && <PublishWindow menuId={menuId} dirty={dirty} canManage={canManage} onSave={onSave} canSave={canSave} hidden={hidden} onClose={() => setOpen(false)} />}
    </>
  )
}

/** The window: what is live, what waits, Publish now or at a time, what is planned, and earlier versions. */
function PublishWindow({ menuId, dirty, canManage, onSave, canSave, hidden, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const openPreview = useOpenPreview()
  const { data: st, isLoading, isFetching, error } = usePublishStatus(menuId)
  // Read each time the window opens: Menu times may have just been changed.
  const { data: where } = useQuery({ queryKey: ['menu-times', 'menu', menuId], queryFn: () => api.get(`/menu-times/menus/${menuId}`), staleTime: 0 })
  const [mode, setMode] = useState(null)      // null | 'schedule' | 'discard' | { cancel: id } | { restore: id }
  const [note, setNote] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('09:00')
  const [showAll, setShowAll] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [done, setDone] = useState(null)      // what was just done, in words

  const refresh = (restored = false) => {
    qc.invalidateQueries({ queryKey: ['menu-publish', menuId] })
    qc.invalidateQueries({ queryKey: ['menus'] })
    qc.invalidateQueries({ queryKey: ['allergen-matrix', menuId] })
    if (restored) qc.invalidateQueries({ queryKey: ['menu', menuId] })
  }
  const save = useMutation({ mutationFn: () => onSave() })
  const publish = useMutation({
    mutationFn: body => api.post(`/menus/${menuId}/publish`, body),
    onSuccess: (_, body) => { setMode(null); setNote(''); refresh(); setDone(body.at ? 'It goes live ' + when(body.at) + '.' : liveWords(where?.venues ?? [], { hidden })) },
  })
  const cancel = useMutation({
    mutationFn: releaseId => api.delete(`/menus/${menuId}/releases/${releaseId}`),
    onSuccess: () => { setMode(null); refresh(); setDone('It won\'t go live by itself any more.') },
  })
  const restore = useMutation({
    mutationFn: releaseId => api.post(`/menus/${menuId}/releases/${releaseId}/restore`),
    onSuccess: m => { setMode(null); qc.setQueryData(['menu', menuId], m); refresh(true); setDone('That version is in the editor. Guests see it once you publish.') },
  })
  const busy = publish.isPending || cancel.isPending || restore.isPending
  const failed = publish.error || cancel.error || restore.error || save.error

  const live = st?.live
  const changes = st?.changes || []
  const waiting = !!st && !st.in_sync
  const scheduled = st?.scheduled || []
  const history = (st?.history || []).filter(h => h.state !== 'scheduled')
  const shown = showAll ? changes : changes.slice(0, 8)
  const priceChanges = changes.filter(c => c.kind === 'price' || c.kind === 'options').length
  const scheduleAt = date && time ? new Date(`${date}T${time}:00`) : null
  const past = scheduleAt && scheduleAt <= new Date()
  const ready = canManage && waiting && !dirty
  // Nothing goes live from a list of changes that is being read again.
  const reading = isFetching || !!error
  // Save, Publish now and Go live take each other's place: a double tap on one doesn't do the next.
  const guard = useStepGuard(dirty ? 'save' : mode === 'schedule' ? 'later' : 'now')

  const footer = !canManage || !st || typeof mode === 'object' && mode || mode === 'discard' ? <Btn onClick={onClose}>Close</Btn>
    : dirty ? <><Btn kind="main" busy={save.isPending} disabled={!onSave || !canSave} onClick={guard(() => save.mutate())} data-testid="publish-save-first">Save changes first</Btn><Btn onClick={onClose}>Cancel</Btn></>
    : mode === 'schedule' ? <>
        <Btn kind="main" busy={publish.isPending} disabled={busy || reading || !scheduleAt || past} onClick={guard(() => publish.mutate({ at: scheduleAt.toISOString(), note: note.trim() || null }))}>{scheduleAt && !past ? 'Go live ' + when(scheduleAt) : 'Pick a time'}</Btn>
        <Btn onClick={() => setMode(null)} disabled={busy}>Back</Btn>
      </>
    : waiting ? <>
        <Btn kind="main" busy={publish.isPending} disabled={busy || reading} onClick={guard(() => publish.mutate({ note: note.trim() || null }))} data-testid="publish-now">Publish now</Btn>
        <Btn onClick={() => { setMode('schedule'); setDone(null); if (!date) setDate(format(new Date(Date.now() + 86_400_000), 'yyyy-MM-dd')) }}><CalendarClock className="w-4 h-4" /> Publish later</Btn>
        <Btn kind="quiet" onClick={() => openPreview(menuId)}><Printer className="w-4 h-4" /> See it printed</Btn>
      </>
    : <Btn kind="main" onClick={onClose}>Done</Btn>

  return (
    <Modal wide title="Publish" onClose={onClose} dirty={!!note.trim()} testid="publish-panel" footer={footer}>
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {(error || failed) && <ErrorNote error={error || failed} />}
      {done && !failed && <Note tone="done" testid="publish-done">{done}</Note>}
      {st && <>
        <p className="text-sm">
          {!live ? 'Guests can\'t see this menu yet. ' + liveWords(where?.venues ?? [], { hidden, published: false })
            : live.is_published ? 'Guests see the version from ' + when(live.goes_live_at) + '.'
            : 'The version from ' + when(live.goes_live_at) + ' is live, but guests don\'t see it: it is hidden.'}
        </p>
        {canManage && dirty && <Note>{canSave ? 'You have changes you haven\'t saved. Save them first, then publish: only saved changes go live.' : 'Something on this menu has to be put right before it can be saved. Close this window: it says what above the dishes.'}</Note>}

        {waiting && changes.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">{live ? 'What changes for guests' : 'What goes live'}</h3>
            <ul className="space-y-2" data-testid="publish-changes">
              {shown.map((c, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <Chip tone={KIND_TONE[c.kind] || 'plain'}>{KIND_LABEL[c.kind] || c.kind}</Chip>
                  <span className="min-w-0 break-words pt-0.5">{c.text}</span>
                </li>
              ))}
            </ul>
            {changes.length > 8 && <Btn kind="quiet" onClick={() => setShowAll(x => !x)}>{showAll ? 'Show fewer' : 'Show all ' + changes.length}</Btn>}
          </section>
        )}
        {ready && live && mode !== 'discard' && mode !== 'schedule' && (
          <Btn kind="quiet" onClick={() => setMode('discard')}><Undo2 className="w-4 h-4" /> Undo these changes</Btn>
        )}
        {mode === 'discard' && (
          <Ask title="Put the live menu back in the editor?" text="The changes above are lost." yes="Yes, undo them" busy={restore.isPending} onYes={() => restore.mutate(live.release_id)} onNo={() => setMode(null)} />
        )}

        {ready && mode === 'schedule' && (
          <section className="space-y-3">
            <h3 className="text-sm font-extrabold">When does it go live?</h3>
            <div className="flex flex-wrap items-center gap-2">
              <DateButton value={date} onChange={setDate} min={format(new Date(), 'yyyy-MM-dd')} label="Publish date" />
              <Pick label="Publish time" value={time} onChange={setTime} options={TIMES.map(t => ({ value: t, label: t }))} />
            </div>
            <p className="text-sm text-muted-foreground">The live menu stays as it is until then. What you save after this isn&apos;t in it, unless you publish again.</p>
            {past && <Note tone="late">That time has gone. Pick a later one.</Note>}
          </section>
        )}
        {ready && mode !== 'discard' && (
          <>
            {(priceChanges > 0 || scheduled[0]) && mode !== 'schedule' && (
              <Note>
                {priceChanges > 0 && count(priceChanges, 'price change') + ' on the till, straight away. '}
                {scheduled[0] && 'Another version is set to go live ' + when(scheduled[0].goes_live_at) + ' and will take this one\'s place then.'}
              </Note>
            )}
            <Field label="A note for your team" hint="Kept in the history, for example New prices from April.">
              <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} className={inputCls} />
            </Field>
          </>
        )}

        {scheduled.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-extrabold">Set to go live</h3>
            {scheduled.map(s => (
              <div key={s.id} className="rounded-lg border px-3 py-2 space-y-2" data-testid="publish-scheduled">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[12rem] text-sm">
                    <p className="font-semibold">{when(s.goes_live_at)}</p>
                    <p className="text-muted-foreground">{[s.note, s.published_by && 'by ' + s.published_by].filter(Boolean).join(', ')}</p>
                  </div>
                  <Btn kind="quiet" onClick={() => openPreview(menuId, { releaseId: s.id })}><Printer className="w-4 h-4" /> See it</Btn>
                  {canManage && <Btn onClick={() => setMode({ cancel: s.id })}>Cancel it</Btn>}
                </div>
                {mode?.cancel === s.id && (
                  <Ask title={'Don\'t go live ' + when(s.goes_live_at) + '?'} text="The live menu and the one in the editor stay as they are." yes="Yes, cancel it" no="Keep it" busy={busy} onYes={() => cancel.mutate(s.id)} onNo={() => setMode(null)} />
                )}
              </div>
            ))}
          </section>
        )}

        {history.length > 0 && (
          <section className="space-y-2">
            <Btn kind="quiet" aria-expanded={showHistory} onClick={() => setShowHistory(x => !x)}>
              {showHistory ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />} Earlier versions ({history.length})
            </Btn>
            {showHistory && (
              <ul className="divide-y border rounded-lg" data-testid="publish-history">
                {history.map(h => (
                  <li key={h.id} className="px-3 py-2 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex-1 min-w-[12rem] text-sm">
                        <p className="flex flex-wrap items-center gap-2">{when(h.goes_live_at)} {h.state === 'live' ? <Chip tone="done">Live</Chip> : h.state === 'cancelled' && <Chip>Cancelled</Chip>}</p>
                        <p className="text-muted-foreground">{[h.note, h.published_by && 'by ' + h.published_by].filter(Boolean).join(', ')}</p>
                      </div>
                      {h.state !== 'cancelled' && <Btn kind="quiet" onClick={() => openPreview(menuId, { releaseId: h.id })}><Printer className="w-4 h-4" /> See it</Btn>}
                      {canManage && h.state !== 'cancelled' && h.state !== 'live' ? (
                        <Btn disabled={dirty} onClick={() => setMode({ restore: h.id })} title={dirty ? 'Save or undo your changes first' : 'Put this version in the editor'}><Undo2 className="w-4 h-4" /> Go back to this</Btn>
                      ) : null}
                    </div>
                    {mode?.restore === h.id && (
                      <Ask title={'Put the version from ' + when(h.goes_live_at) + ' in the editor?'} text="It replaces what is there now. Guests see it once you publish." yes="Yes, put it back" danger={false} busy={busy} onYes={() => restore.mutate(h.id)} onNo={() => setMode(null)} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </>}
    </Modal>
  )
}
