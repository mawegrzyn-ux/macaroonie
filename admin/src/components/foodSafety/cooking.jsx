// src/components/foodSafety/cooking.jsx
//
// Cooking and reheating checks: tap the dish, give its core temperature, no
// typing a dish's name each time. The dishes come from the venue's published
// menus, its own list, or both (H&S settings, Cooking; GET
// /food-safety/cooking/items). Sessions (set up there too) say how many times
// a day this happens and how many dishes each time. The session a reading
// belongs to is picked in its window; the list beside the dishes is the day so
// far, by session. Used by Food safety's Cooking tab, the dashboards' widget
// and the form sheet.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChefHat, Minus, Plus, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { venueTime, venueToday } from '@/components/bookings/venueTime'
import { useFormFill, PepperMark, FILLED_CLASS } from '@/components/forms/fill'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, Modal, Segmented, Tabs, inputCls } from '@/components/kit'
import { Spinner, StateWord, TempBox, useFoodSafetyReadOnly, useVenueZone } from './parts'
import { boxValue, degrees, readingState, sessionForNow } from './safetyWords'

const AUTOSAVE_DEBOUNCE_MS = 600

/**
 * One dish's reading. It saves by itself like the fridge readings: the first
 * change makes the check, each one after corrects that same check, and
 * closing saves what the box shows, so a dish at 75 is two taps. Until then
 * it says it isn't logged, and Don't log it leaves without a record.
 *   target   { itemId, itemName, kind } a dish | { custom } one not on the list
 *            | { itemName, existingCheck } one logged already | with `proposed`,
 *            Pepper's reading: marked, saved only on OK or a change
 *   row      the check as the server has it now, once there is one
 */
function CookingEntryModal({ target, row, venueId, date, sessions, defaultSessionId, onSessionPicked, onClose, onCreate, onUpdate, onDelete, isDeleting, isSaving, unsaved, error }) {
  const proposed = target.proposed ?? null
  const [pepperPending, setPepperPending] = useState(!!proposed)
  const pendingRef = useRef(!!proposed)
  const touch = () => { pendingRef.current = false; setPepperPending(false) }
  const [temp, setTemp] = useState(() =>
    target.existingCheck ? boxValue(target.existingCheck.core_temp_c) : proposed ? String(proposed.temp) : '75')
  const [note, setNote] = useState(() => target.existingCheck?.corrective_action ?? proposed?.action ?? '')
  const [customName, setCustomName] = useState(() => (target.custom && proposed ? proposed.name : ''))
  const [checkId, setCheckId] = useState(() => target.existingCheck?.id ?? null)
  const [made, setMade] = useState(null)   // the check just created, until the list has it
  const [sessionId, setSessionId] = useState(() =>
    target.existingCheck ? (target.existingCheck.session_id ?? '') : (proposed?.session_id || defaultSessionId || ''))
  // The debounced save reads the session from here, so a session picked
  // while a save is pending is the one it uses.
  const sessionRef = useRef(sessionId)
  const timerRef = useRef(null)
  useEffect(() => () => clearTimeout(timerRef.current), [])

  // A new reading being created: a second persist() before it comes back
  // (OK, then the close button) would create it twice. Nothing is saved once
  // the person chose not to log it, whatever box they were in.
  const creatingRef = useRef(false)
  const leaving = useRef(false)
  function persist(rawTemp, rawNote) {
    if (pendingRef.current || creatingRef.current || leaving.current) return
    if (rawTemp === '') return
    const coreTemp = Number(rawTemp)
    if (Number.isNaN(coreTemp)) return
    if (checkId) {
      onUpdate(checkId, { core_temp_c: coreTemp, corrective_action: rawNote.trim() || null })
      return
    }
    if (target.custom && !customName.trim()) return
    creatingRef.current = true
    onCreate({
      venue_id: venueId,
      check_date: date,
      session_id: sessionRef.current || null,
      menu_item_id: !target.custom && target.kind !== 'own' ? target.itemId : null,
      cooking_item_id: !target.custom && target.kind === 'own' ? target.itemId : null,
      dish_name: target.custom ? customName.trim() : null,
      core_temp_c: coreTemp,
      corrective_action: rawNote.trim() || null,
    }, row => { creatingRef.current = false; if (row) { setMade(row); setCheckId(row.id) } })
  }
  function stopTimer() { clearTimeout(timerRef.current); timerRef.current = null }
  function scheduleSave(rawTemp, rawNote) {
    stopTimer()
    timerRef.current = setTimeout(() => persist(rawTemp, rawNote), AUTOSAVE_DEBOUNCE_MS)
  }
  function flushSave() { stopTimer(); persist(temp, note) }
  function close() { flushSave(); onClose() }
  // Log it, or Done: Pepper's reading too, as its own OK does.
  function finish() { touch(); close() }
  function leave() { leaving.current = true; stopTimer(); onClose() }

  // Picking a session: a reading already saved moves to it straight away;
  // otherwise it is used when the reading is first saved.
  function pickSession(id) {
    setSessionId(id)
    sessionRef.current = id
    onSessionPicked?.(id)
    if (checkId) onUpdate(checkId, { session_id: id || null })
  }
  function bump(delta) {
    touch()
    const next = String(Math.round(((temp === '' ? 75 : Number(temp)) + delta) * 10) / 10)
    setTemp(next)
    scheduleSave(next, note)
  }

  const kept = row ?? made ?? target.existingCheck
  const state = readingState({
    log: checkId && kept ? { ...kept, temperature_c: kept.core_temp_c } : null, value: temp, saving: isSaving, failed: unsaved,
  })
  const unnamed = !!target.custom && !checkId && !customName.trim()
  // Closing saves the reading, as Done does, so until it is logged a stray tap
  // beside the window or Escape does nothing: only its own buttons close it.
  const stay = !checkId
  useEffect(() => {
    if (!stay) return
    const hold = e => { if (e.key === 'Escape' && !document.querySelector('[data-testid="temp-keypad"]')) e.preventDefault() }
    document.addEventListener('keydown', hold, true)
    return () => document.removeEventListener('keydown', hold, true)
  }, [stay])
  return (
    <div onClickCapture={e => { if (stay && e.target.dataset?.testid === 'cooking-entry') e.stopPropagation() }}>
      <Modal title={target.custom ? 'A dish not on the list' : target.itemName} onClose={close} dirty={false} testid="cooking-entry"
        footer={<>
          <Btn kind="main" disabled={isSaving || unnamed} onClick={finish}>{isSaving ? 'Saving' : checkId ? 'Done' : 'Log it'}</Btn>
          {!checkId && !isSaving && <Btn onMouseDown={e => e.preventDefault()} onClick={leave}>Don&apos;t log it</Btn>}
          {checkId && onDelete && <span className="ml-auto"><ConfirmDelete big label="Delete this reading" text="Delete this reading" onConfirm={() => onDelete(checkId)} disabled={isDeleting} /></span>}
        </>}>
        {sessions.length > 0 && (
          <Field group label="Session">
            <div className="overflow-x-auto">
              <Segmented label="Session" value={sessionId} onChange={pickSession} options={sessions.map(s => ({ value: s.id, label: s.label }))} />
            </div>
            {target.existingCheck && !target.existingCheck.session_id && !sessionId && <span className="block text-[13px] text-muted-foreground mt-1">No session yet</span>}
          </Field>
        )}
        {target.custom && (
          <Field label="Dish">
            <input value={customName} onChange={e => setCustomName(e.target.value)} onBlur={() => { if (!checkId) persist(temp, note) }}
              autoFocus maxLength={200} placeholder="e.g. Fish of the day" className={inputCls} />
          </Field>
        )}
        <Field group label="Temperature in the middle" hint="75°C or hotter for 30 seconds, or a time and temperature the FSA counts as the same.">
          <div className="flex flex-col items-center gap-1 py-1">
            <div className="flex items-center gap-2">
              <IconBtn icon={Minus} label="Decrease temperature" className="border text-foreground h-14 w-14" onClick={() => bump(-1)} />
              <TempBox value={temp} state={state} label="Temperature" testid="cooking-temp" className={cn('w-28 h-14 text-lg', pepperPending && FILLED_CLASS)}
                onType={v => { touch(); setTemp(v); scheduleSave(v, note) }} onBlur={flushSave}
                onSet={v => { touch(); setTemp(v); stopTimer(); persist(v, note) }} />
              <IconBtn icon={Plus} label="Increase temperature" className="border text-foreground h-14 w-14" onClick={() => bump(1)} />
            </div>
            {pepperPending ? <PepperMark k="checks" onAccept={() => { touch(); persist(temp, note) }} /> : <StateWord state={state}>{state.key === 'out' ? 'Too cold' : undefined}</StateWord>}
          </div>
        </Field>
        <Field label="What did you do about it?" hint="Only if it was too cold.">
          <textarea value={note} rows={2} maxLength={2000} placeholder="e.g. Back on the heat for 5 minutes, then 78°C"
            onChange={e => { touch(); setNote(e.target.value); scheduleSave(temp, e.target.value) }} onBlur={flushSave}
            className={cn(inputCls, 'h-auto py-2 resize-y')} />
        </Field>
        <ErrorNote error={error} />
      </Modal>
    </div>
  )
}

function CheckedLine({ check: c, tz }) {
  const out = c.is_within_range === false
  return (
    <>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold break-words">{c.dish_name}</span>
        <span className="block text-[13px] text-muted-foreground break-words">
          {venueTime(c.recorded_at, tz)}{out && (c.corrective_action ? ', what was done: ' + c.corrective_action : ', too cold')}
        </span>
      </span>
      <Chip tone={!out ? 'done' : c.corrective_action ? 'due' : 'late'}>{degrees(c.core_temp_c)}</Chip>
    </>
  )
}

const NO_DISHES = {
  menus: 'The dishes come from the published menus, and there is none yet. Publish one on the Menus page, or make your own list in H&S settings, Cooking.',
  own: 'Your own list is empty. Add dishes to it in H&S settings, Cooking.',
  both: 'Publish a menu, or add your own dishes in H&S settings, Cooking.',
}

/** A day's cooking checks at a venue: the dishes to tap and what has been checked. */
export function CookingChecksPanel({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const tz = useVenueZone(venueId)
  const readOnly = useFoodSafetyReadOnly()
  // Deleting a reading needs Manage; Use can correct one but not remove it.
  const canDelete = usePermission('food_safety').canManage
  // The last session picked in the window, reused for the next reading.
  const [lastSessionId, setLastSessionId] = useState('')
  const [section, setSection] = useState('')
  const [target, setTarget] = useState(null)
  const [openId, setOpenId] = useState(null)   // the check the window is on, once there is one

  const enabled = !!venueId
  const { data: sessions = [] } = useQuery({
    queryKey: ['fs-cooking-sessions', venueId],
    queryFn: () => api.get(`/food-safety/cooking-sessions?venue_id=${venueId}`),
    enabled,
  })
  const picker = useQuery({
    queryKey: ['fs-cooking-items', venueId],
    queryFn: () => api.get(`/food-safety/cooking/items?venue_id=${venueId}`),
    enabled,
  })
  const sections = useMemo(() => picker.data?.sections ?? [], [picker.data])
  const { data: checks = [], error } = useQuery({
    queryKey: ['fs-cooking', venueId, date],
    queryFn: () => api.get(`/food-safety/cooking?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  // In a form sheet: what was saved, for the chat's summary (components/forms/fill.jsx).
  const fill = useFormFill()
  const cookedLine = body => (body.dish_name || 'Dish') + (body.core_temp_c != null ? ' ' + body.core_temp_c + '°C' : '')
  const changed = () => qc.invalidateQueries({ queryKey: ['fs-cooking', venueId, date] })
  // `done` tells the window that asked, with the check, or null so that it can try again.
  const createCheck = useMutation({
    mutationFn: ({ body }) => api.post('/food-safety/cooking', body),
    onSuccess: (row, { body, done }) => { changed(); fill?.saved(cookedLine({ ...body, ...(row || {}) })); done(row) },
    onError: (_, { done }) => done(null),
  })
  const updateCheck = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`/food-safety/cooking/${id}`, body),
    onSuccess: (row, body) => { changed(); fill?.saved(cookedLine({ ...body, ...(row || {}) }), 'cooking:' + body.id) },
  })
  const deleteCheck = useMutation({
    mutationFn: id => api.delete(`/food-safety/cooking/${id}`),
    onSuccess: () => { changed(); setTarget(null) },
  })
  const failed = createCheck.error || updateCheck.error || deleteCheck.error

  if (!enabled) return null

  function open(t) {
    for (const m of [createCheck, updateCheck, deleteCheck]) if (!m.isPending) m.reset()
    setOpenId(t.existingCheck?.id ?? null)
    setTarget(t)
  }
  const active = sections.find(s => s.id === section) ?? sections[0] ?? null
  // Pepper's readings in a form sheet it filled (open_form's cooking values):
  // each opens the window with its reading, marked until saved.
  const proposals = (fill?.values?.checks ?? []).filter(c => fill.filled('checks:' + c.key))
  const openProposal = c => open(c.item_id
    ? { itemId: c.item_id, itemName: c.name, kind: c.kind, proposed: c }
    : { custom: true, proposed: c })

  // The day's checks by session, in the sessions' order; readings with no
  // session (or one since removed) come last.
  const groups = sessions.map(s => ({
    key: s.id, label: s.label, required: s.required_items_count,
    checks: checks.filter(c => c.session_id === s.id),
  }))
  const known = new Set(sessions.map(s => s.id))
  for (const c of checks.filter(x => !x.session_id || !known.has(x.session_id))) {
    const key = c.session_id || 'none'
    let g = groups.find(x => x.key === key)
    if (!g) groups.push(g = { key, label: c.session_label || 'No session', required: null, checks: [] })
    g.checks.push(c)
  }
  const rowCls = 'w-full flex items-center gap-2 px-3 py-2 min-h-[56px] text-left'

  return (
    <div className="flex flex-wrap items-start gap-4">
      {!readOnly && (
        <div className="flex-[3_1_20rem] min-w-0 space-y-3">
          {proposals.length > 0 && (
            <div className="rounded-xl border border-violet-300 bg-violet-50 p-3 space-y-2" data-testid="pepper-cooking">
              <p className="text-sm font-medium text-violet-800 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 shrink-0" /> Filled by Pepper: open each to check it, then press OK to save it
              </p>
              <div className="flex flex-wrap gap-2">
                {proposals.map(c => (
                  <Btn key={c.key} onClick={() => openProposal(c)} data-testid="pepper-cooking-check" className="h-auto min-h-[48px] py-2 whitespace-normal text-left border-violet-300">
                    <span>{c.name} <span className="tabular-nums">{c.temp}°C</span>{c.session && <span className="text-muted-foreground">, {c.session}</span>}</span>
                  </Btn>
                ))}
              </div>
            </div>
          )}
          {picker.isLoading ? <Spinner /> : picker.error ? <ErrorNote error={picker.error} /> : !sections.length ? (
            <EmptyPage icon={ChefHat} title="No dishes to tap yet" text={(NO_DISHES[picker.data?.item_source] ?? NO_DISHES.menus) + ' You can still log any dish.'} />
          ) : (
            <>
              {sections.length > 1 && (
                <div className="overflow-x-auto pb-1">
                  <Tabs label="Kinds of dish" value={active?.id} onChange={setSection} tabs={sections.map(s => ({ key: s.id, label: s.title }))} />
                </div>
              )}
              <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]" data-testid="cooking-dishes">
                {(active?.items ?? []).map(item => {
                  const n = checks.filter(c => (item.kind === 'own' ? c.cooking_item_id : c.menu_item_id) === item.id).length
                  return (
                    <Btn key={item.id} onClick={() => open({ itemId: item.id, itemName: item.name, kind: item.kind })}
                      className="h-auto min-h-[72px] px-3 py-2 flex-col gap-0.5 whitespace-normal text-center">
                      <span className="break-words max-w-full">{item.name}</span>
                      {n > 0 && <span className="text-[13px] font-normal text-emerald-700">{n === 1 ? 'Checked' : 'Checked ' + n + ' times'}</span>}
                    </Btn>
                  )
                })}
              </div>
            </>
          )}
          <Btn onClick={() => open({ custom: true })}><Plus className="w-4 h-4" /> A dish not on the list</Btn>
          {failed && !target && <ErrorNote error={"The last reading wasn't saved. " + (failed.body?.error || failed.message)} />}
        </div>
      )}

      <div className="flex-[1_1_16rem] min-w-0 rounded-xl border bg-background" data-testid="cooking-done">
        <h3 className="px-3 py-2.5 text-sm font-semibold border-b">Checked so far</h3>
        {error ? <div className="p-3"><ErrorNote error={error} /></div>
          : !groups.length ? <p className="text-sm text-muted-foreground px-3 py-3">Nothing yet.{!readOnly && ' How many dishes to check each day is set up in H&S settings, Cooking.'}</p>
            : groups.map(g => (
              <section key={g.key} className="border-b last:border-b-0 pb-1">
                <div className="flex items-center gap-2 px-3 pt-2.5">
                  <h4 className="flex-1 min-w-0 text-sm font-semibold break-words">{g.label}</h4>
                  {g.required != null && <Chip tone={g.checks.length >= g.required ? 'done' : 'plain'}>{g.checks.length} of {g.required}</Chip>}
                </div>
                {!g.checks.length ? <p className="text-[13px] text-muted-foreground px-3 pb-2">None yet</p> : g.checks.map(c => (readOnly
                  ? <div key={c.id} className={rowCls}><CheckedLine check={c} tz={tz} /></div>
                  // kit-ok: a whole row that opens a reading
                  : <button key={c.id} type="button" onClick={() => open({ itemName: c.dish_name, existingCheck: c })} data-testid="cooking-check"
                      className={cn(rowCls, 'hover:bg-muted touch-manipulation')}><CheckedLine check={c} tz={tz} /></button>
                ))}
              </section>
            ))}
      </div>

      {target && !readOnly && (
        <CookingEntryModal
          target={target} row={checks.find(c => c.id === openId)} venueId={venueId} date={date} sessions={sessions}
          defaultSessionId={lastSessionId && known.has(lastSessionId) ? lastSessionId
            : sessionForNow(sessions, { date, today: venueToday(tz), now: venueTime(new Date(), tz) })}
          onSessionPicked={setLastSessionId}
          onClose={() => setTarget(null)}
          onCreate={(body, cb) => createCheck.mutate({
            body,
            done: row => {
              cb(row)
              if (!row) return
              setOpenId(row.id)
              // Pepper's reading is saved: its line in the list goes.
              if (target.proposed) fill?.clear('checks:' + target.proposed.key)
            },
          })}
          onUpdate={(id, body) => updateCheck.mutate({ id, ...body })}
          onDelete={canDelete ? id => deleteCheck.mutate(id) : null}
          isDeleting={deleteCheck.isPending}
          isSaving={createCheck.isPending || updateCheck.isPending}
          unsaved={!!(createCheck.error || updateCheck.error)}
          error={failed}
        />
      )}
    </div>
  )
}
