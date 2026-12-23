// src/pages/RotaSetup.jsx
//
// Rota setup (/rota/setup, `staff` module). Tenant-wide:
//   - How the rota is entered: by day parts (tick ON/OFF per shift) or by
//     hours (start and end times at 15 / 30 / 60 minute precision). These
//     settings apply to every week.
//   - Tip rounding, which applies from a week (migration 342).
//   - Day parts / shifts: name, start, end, tip points. A shift whose end is
//     at or before its start runs past midnight. Shifts are used in both
//     modes: in hourly mode they decide per-shift rates and tip points.
//     Points, times and On apply from a week; the name to every week.
//   - Tip pots (TipPotsSetup.jsx).
//   - Rule changes: every group-wide rule changed from a week, with Remove.

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  useRotaSetup, useScSources, PageHeader, SortableRows, Modal, Field, inputCls, ErrorNote,
  Segmented, TimeSelect, hhmm, rangeMinutes, fmtHours,
  wcText, RuleWeekField, useRuleSave, RuleSaveButtons, RuleSavedNote, DeleteButton, RuleDelete, datedQuery,
  RuleChangeList, ruleNames, ruleValue,
} from '@/components/staff/shared'
import { TipPotsSection } from '@/components/staff/TipPotsSetup'
import { Btn, Chip, SaveRow, Section, Check } from '@/components/kit'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { cn } from '@/lib/utils'
import { rateKeys } from '@shared/amounts.js'
import { inRole } from '@/components/InRole'

const MODES = [
  { value: 'day_parts', label: 'Shifts' },
  { value: 'hourly',    label: 'Hours' },
]
const ROUND_MODES = [
  { value: 'nearest', label: 'To the nearest' },
  { value: 'up',      label: 'Always up' },
  { value: 'down',    label: 'Always down' },
]
const ROUND_PRESETS = ['0.10', '0.50', '1', '5']

const SLOTS = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '1 hour' },
]

// What applies to every week: how the rota is entered and closed days.
function SettingsCard({ settings }) {
  const api = useApi()
  const qc = useQueryClient()
  const [mode, setMode] = useState(settings.mode)
  const [slot, setSlot] = useState(settings.slot_minutes)
  const [hideOnRota, setHideOnRota] = useState(!!settings.hide_closed_on_rota)
  const [hideOnPrint, setHideOnPrint] = useState(!!settings.hide_closed_on_print)
  useEffect(() => {
    setMode(settings.mode); setSlot(settings.slot_minutes)
    setHideOnRota(!!settings.hide_closed_on_rota); setHideOnPrint(!!settings.hide_closed_on_print)
  }, [settings.mode, settings.slot_minutes, settings.hide_closed_on_rota, settings.hide_closed_on_print])
  const dirty = mode !== settings.mode || slot !== settings.slot_minutes
    || hideOnRota !== !!settings.hide_closed_on_rota
    || hideOnPrint !== !!settings.hide_closed_on_print

  const save = useMutation({
    mutationFn: () => api.patch('/rota/settings', {
      mode, slot_minutes: slot, hide_closed_on_rota: hideOnRota, hide_closed_on_print: hideOnPrint,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rota-setup'] })
      qc.invalidateQueries({ queryKey: ['rota-week'] })
      qc.invalidateQueries({ queryKey: ['rota-pay'] })
    },
  })

  return (
    <section className="rounded-xl border overflow-hidden bg-background">
      <div className="px-4 py-3 section-head">
        <h2 className="text-sm font-semibold">How the rota is made</h2>
        <p className="text-xs text-muted-foreground mt-0.5">The same for every week.</p>
      </div>
      <div className="p-4 space-y-4">
        <Field group label="Put people on by"
          hint={mode === 'day_parts'
            ? 'Each day is split into your shifts, and a tap puts someone on one.'
            : 'Each person gets their own start and end times each day.'}>
          <Segmented value={mode} options={MODES} onChange={setMode} />
        </Field>
        {mode === 'hourly' && (
          <Field group label="Times go in steps of" hint="For the start and the end.">
            <Segmented value={slot} options={SLOTS} onChange={setSlot} />
          </Field>
        )}
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Closed days</p>
          <Check checked={hideOnRota} onChange={v => setHideOnRota(v)} label="Hide closed days on the rota" />
          <Check checked={hideOnPrint} onChange={v => setHideOnPrint(v)} label="Hide closed days on printouts and images" />
          <p className="text-[11px] text-muted-foreground">
            Closed days are the ones in each venue&apos;s Booking hours. One with someone on it always shows.
          </p>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Changing between shifts and hours deletes nothing by itself. Saving a week the new way replaces what that week had the old way.
        </p>
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} />
      </div>
    </section>
  )
}

/** The newest change of a group rule, as "Since w/c 7 Dec 2026: no rounding (before: £0.10)". */
function sinceText(changes, rule, prefix = 'Since') {
  const c = (changes ?? []).find(x => x.rule === rule && x.from_week !== '-infinity')
  if (!c) return null
  return `${prefix} ${wcText(c.from_week)}: ${ruleValue(rule, c.value)} (before: ${ruleValue(rule, c.before)})`
}

// Tip rounding applies from a week (migration 342): weeks before it keep
// the rounding they had. Only the field changed is sent. thisWeek is the
// API's (GET /setup); the week picked goes back to it once nothing is
// changed (after a save, or an edit undone).
function TipRoundingCard({ settings, changes, thisWeek }) {
  const api = useApi()
  const qc = useQueryClient()
  const savedRound = settings.tip_round_to == null ? '' : String(settings.tip_round_to)
  const savedMode = settings.tip_round_mode ?? 'nearest'
  const [roundTo, setRoundTo] = useState(savedRound)
  const [roundMode, setRoundMode] = useState(savedMode)
  const [week, setWeek] = useState(null) // null = this week
  useEffect(() => { setRoundTo(savedRound); setRoundMode(savedMode) }, [savedRound, savedMode])
  const roundNum = roundTo === '' ? null : Number(roundTo)
  const roundInvalid = roundTo !== '' && !(roundNum > 0)
  const body = {
    ...((roundNum ?? null) !== (settings.tip_round_to ?? null) ? { tip_round_to: roundNum } : {}),
    ...(roundMode !== savedMode ? { tip_round_mode: roundMode } : {}),
  }
  const dirty = Object.keys(body).length > 0
  useUnsavedWork(dirty)
  useEffect(() => { if (!dirty) setWeek(null) }, [dirty])
  const rs = useRuleSave(dated => api.patch('/rota/settings', { ...body, ...dated }), {
    thisWeek,
    onSaved: () => {
      qc.invalidateQueries({ queryKey: ['rota-setup'] })
      qc.invalidateQueries({ queryKey: ['rota-week'] })
      qc.invalidateQueries({ queryKey: ['rota-pay'] })
    },
  })
  const editRound = v => { setRoundTo(v); rs.cancel() }
  const editMode = v => { setRoundMode(v); rs.cancel() }
  const since = [sinceText(changes, 'tip_round_to'), sinceText(changes, 'tip_round_mode', 'Direction since')].filter(Boolean)

  return (
    <section className="rounded-xl border overflow-hidden bg-background" data-testid="tip-rounding">
      <div className="px-4 py-3 section-head">
        <h2 className="text-sm font-semibold">Tip rounding</h2>
        {since.map(t => <p key={t} className="text-[11px] text-muted-foreground">{t}</p>)}
      </div>
      <div className="p-4 space-y-4">
        <Field group label="Round tip shares to (£)"
          hint={roundTo === ''
            ? 'Applies to tip pots shared by points. Blank = to the penny. e.g. 0.50 rounds each share to the nearest 50p, 5 to the nearest £5.'
            : 'Each person\'s share is rounded to a multiple of this. The Tips table shows how far the rounded total is from the pot.'}>
          <div className="flex flex-wrap items-center gap-2">
            <input className={cn(inputCls, 'w-28')} inputMode="decimal" placeholder="0.01" value={roundTo}
              aria-label="Round tip shares to"
              onChange={e => editRound(rateKeys(e.target.value))} />
            {ROUND_PRESETS.map(v => (
              <button key={v} type="button" onClick={() => editRound(v)} aria-pressed={roundTo !== '' && Number(roundTo) === Number(v)}
                className={`h-12 min-w-[48px] px-3 rounded-lg border text-sm touch-manipulation ${roundTo !== '' && Number(roundTo) === Number(v) ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'}`}>
                £{v}
              </button>
            ))}
            {roundTo !== '' && (
              <Btn onClick={() => editRound('')}>No rounding</Btn>
            )}
          </div>
        </Field>
        {roundTo !== '' && (
          <Field group label="Round"
            hint={roundMode === 'down' ? 'Never pays out more than the pot; any remainder is left over.'
              : roundMode === 'up' ? 'Can pay out a little more than the pot.' : 'Closest multiple; the total can be a little over or under the pot.'}>
            <Segmented value={roundMode} options={ROUND_MODES} onChange={editMode} />
          </Field>
        )}
        {roundInvalid && <p className="text-xs text-red-700">Enter an amount above 0, or leave blank for no rounding.</p>}
        <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dirty} />
        <div className="flex flex-wrap items-center gap-2">
          <RuleSaveButtons rs={rs} week={week} dated={dirty} disabled={!dirty || roundInvalid} grow={false} />
          {!dirty && !rs.asking && <RuleSavedNote rs={rs} />}
        </div>
        <ErrorNote error={rs.error} />
      </div>
    </section>
  )
}

// A shift's points, times and On apply from a week (migration 342); a new
// shift is on the rota from its week. The name applies to every week. Only
// the dated fields changed are sent. The confirm and the delete panel are
// in the scrolling body; the footer holds only the buttons. While the delete
// panel is open, its week field is the only one and Save is drawn plain.
function ShiftEditor({ initial, names, thisWeek, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const editing = !!initial?.id
  const [form, setForm] = useState({
    name:       initial?.name ?? '',
    start_time: hhmm(initial?.start_time) || '11:30',
    end_time:   hhmm(initial?.end_time) || '15:00',
    points:     String(initial?.points ?? '1'),
    is_active:  initial?.is_active ?? true,
  })
  const [opened] = useState(() => JSON.stringify(form)) // as the window opened: what differs is not saved
  const [week, setWeek] = useState(null) // null = this week
  const [deleting, setDeleting] = useState(false)
  const zeroLength = form.start_time === form.end_time
  const overnight = !zeroLength && form.end_time < form.start_time
  const done = () => {
    qc.invalidateQueries({ queryKey: ['rota-setup'] })
    qc.invalidateQueries({ queryKey: ['rota-week'] })
    qc.invalidateQueries({ queryKey: ['rota-pay'] })
    onClose()
  }

  const want = { points: Number(form.points) || 0, start_time: form.start_time, end_time: form.end_time, is_active: form.is_active }
  const was = editing && {
    points: Number(initial.points), start_time: hhmm(initial.start_time), end_time: hhmm(initial.end_time), is_active: initial.is_active,
  }
  const changed = editing ? Object.fromEntries(Object.entries(want).filter(([k, v]) => v !== was[k])) : {}
  const dated = !editing || Object.keys(changed).length > 0
  const rs = useRuleSave(d => (editing
    ? api.patch(`/rota/shifts/${initial.id}`, { name: form.name.trim(), ...changed, ...d })
    : api.post('/rota/shifts', { name: form.name.trim(), start_time: want.start_time, end_time: want.end_time, points: want.points, ...d })
  ), { onSaved: done, thisWeek })
  const set = patch => { setForm(f => ({ ...f, ...patch })); rs.cancel() }

  return (
    <Modal title={editing ? initial.name : 'Add a shift'} onClose={onClose} dirty={!deleting && JSON.stringify(form) !== opened}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} label={editing ? 'Save' : 'Add'}
          disabled={!form.name.trim() || zeroLength || deleting} quiet={deleting} />
        {editing && <DeleteButton label="Delete shift" disabled={deleting} onClick={() => { rs.cancel(); setDeleting(true) }} />}
      </>}>
      <Field label="Name" hint={editing ? 'The name applies to every week.' : undefined}>
        <input className={inputCls} value={form.name} onChange={e => set({ name: e.target.value })} maxLength={100} placeholder="e.g. Lunch" />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Starts"><TimeSelect value={form.start_time} step={15} onChange={v => set({ start_time: v })} label="Starts" className="h-12" /></Field>
        <Field label="Ends"><TimeSelect value={form.end_time} step={15} onChange={v => set({ end_time: v })} label="Ends" className="h-12" /></Field>
        <span className="text-xs text-muted-foreground pb-3">
          {zeroLength ? 'Start and end must differ' : `${fmtHours(rangeMinutes(form.start_time, form.end_time) / 60)}${overnight ? ', ends next day' : ''}`}
        </span>
      </div>
      <Field label="Tip points" hint="What a person earns for the whole shift, before their job role counts. Lunch 0.5 and Dinner 1, say.">
        <input className={inputCls} inputMode="decimal" value={form.points}
          onChange={e => set({ points: rateKeys(e.target.value) })} />
      </Field>
      {editing && (
        <div>
          <Check checked={form.is_active} onChange={v => set({ is_active: v })} label="On the rota" />
          <p className="text-[11px] text-muted-foreground">
            When off, it isn't offered on the rota, and hours worked in its times earn none of its tip points or shift rate (they are paid at the default rate).
          </p>
        </div>
      )}
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated && !deleting} names={names}
        label={editing ? 'Points, times and On apply from' : 'On the rota from'}
        hint={editing ? undefined : w => `Weeks before ${wcText(w)} don't have this shift.`} />
      {editing && !deleting && (
        <p className="text-[11px] text-muted-foreground">
          A shift already used on a rota (ticked, or on in a week with hours on the rota) is switched off from the week you pick, so earlier weeks keep their pay.
        </p>
      )}
      <ErrorNote error={rs.error} />
      {deleting && (
        <RuleDelete thisWeek={thisWeek} names={names} onDone={done} onCancel={() => setDeleting(false)}
          send={d => api.delete(`/rota/shifts/${initial.id}${datedQuery(d)}`)}
          words={r => ({
            // Used: ticked on any week, or on in a week with hours on the
            // rota (each period is split by the shifts on that week). A shift
            // just added (unless its week has hours already), or one off in
            // every week with hours, is neither. For every week (nothing on
            // the rota before the week picked) no earlier week keeps it.
            delete: `${initial.name} has never been on a rota: nobody has been ticked on it, and no week it was on has hours on the rota. So it is deleted.`,
            switchOff: `${initial.name} has been on a rota (ticked, or on in a week with hours on the rota), so it can't be deleted. `
              + (r.every_week ? 'It goes off the rota in every week.' : 'It goes off the rota from the week you pick; earlier weeks keep it and their pay.'),
            already: `${initial.name} is already off the rota this week, and a shift that has been on a rota can't be deleted.`,
          })} />
      )}
    </Modal>
  )
}

// Every group-wide rule changed from a week (GET /setup changes), with
// Remove and the lines saying how to switch a tip pot back for Manage only
// (RuleChangeList's canRemove), so the words above the list say only what
// the reader can see. A person's role and pay changes are on the Staff page.
function RuleChangesCard({ changes, names, canManage }) {
  const qc = useQueryClient()
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['rota-setup'] })
    qc.invalidateQueries({ queryKey: ['rota-sc-sources'] })
    qc.invalidateQueries({ queryKey: ['rota-week'] })
    qc.invalidateQueries({ queryKey: ['rota-pay'] })
  }
  return (
    <section className="rounded-xl border overflow-hidden bg-background" data-testid="rule-changes-card">
      <div className="px-4 py-3 section-head">
        <h2 className="text-sm font-semibold">What changed, and from which week</h2>
      </div>
      <div className="p-4 space-y-3">
        {canManage ? (
          <p className="text-xs text-muted-foreground">
            Tip rounding, shifts, role multipliers and tip pots changed from a week, latest week first. Weeks before a change keep
            the rule they had. Remove a change to put its weeks back as they were before it; it shows what that changes
            first, and Yes removes it. A tip pot switched on or off has no Remove: switch it back in Tip pots (the line
            under it says how). A person's role and pay changes are in their record on the Staff page.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="rule-changes-view">
            Tip rounding, shifts, role multipliers and tip pots changed from a week, latest week first. Weeks before a change keep
            the rule they had. Someone with Manage on Staff can undo a change here, and sees a person's role and pay changes in
            their record on the Staff page.
          </p>
        )}
        <RuleChangeList changes={changes} names={names} canRemove={canManage} onRemoved={refresh} />
      </div>
    </section>
  )
}

function RotaSetup() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: setup, isLoading } = useRotaSetup()
  const { data: sources } = useScSources()
  const shifts = setup?.shifts ?? []
  const [editing, setEditing] = useState(null)
  const { canManage } = usePermission('staff')
  const names = useMemo(() => ruleNames({
    shifts: setup?.shifts, roles: setup?.roles, pots: setup?.pots, sources: sources ?? [],
  }), [setup, sources])

  const reorder = useMutation({
    mutationFn: ids => api.put('/rota/shifts/reorder', { ids }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['rota-setup'] }),
  })

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Rota setup" says="The shifts, how tips are shared and how the rota is made, for every venue. A change counts from the week you pick; earlier weeks keep what they had." />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl px-4 sm:px-6 pt-1 pb-10 space-y-5">
          {isLoading || !setup ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <ReadOnlyFieldset disabled={!canManage} className="space-y-5">
              {!canManage && <ReadOnlyNotice what="rota setup" />}
              <SettingsCard settings={setup.settings} />
              <TipRoundingCard settings={setup.settings} changes={setup.changes} thisWeek={setup.this_week} />
              <Section title="Shifts" hint="Drag them into the order the rota shows." testid="rota-shifts"
                actions={canManage && <Btn onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> Add a shift</Btn>}>
                {shifts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None yet. Add Lunch 11:30 to 15:00 and Dinner 18:00 to 23:00, for example.</p>
                ) : (
                  <SortableRows items={shifts} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={s => (
                    // kit-ok: the whole row is one tap target
                    <button type="button" onClick={() => setEditing(s)}
                      className="w-full min-h-[56px] flex flex-wrap items-center gap-x-4 gap-y-1 text-left rounded-lg px-2 py-1 hover:bg-muted touch-manipulation">
                      <span className="flex-1 basis-32 min-w-0 flex items-center gap-2 text-base font-semibold">{s.name}{!s.is_active && <Chip>Off the rota</Chip>}</span>
                      <span className="text-sm tabular-nums">{hhmm(s.start_time)} to {hhmm(s.end_time)}</span>
                      <span className="text-sm text-muted-foreground tabular-nums">{Number(s.points)} tip {Number(s.points) === 1 ? 'point' : 'points'}</span>
                    </button>
                  )} />
                )}
              </Section>
              <TipPotsSection pots={setup.pots ?? []} names={names} thisWeek={setup.this_week} />
              <RuleChangesCard changes={setup.changes} names={names} canManage={canManage} />
            </ReadOnlyFieldset>
          )}
        </div>
      </div>
      {editing && <ShiftEditor initial={editing === 'new' ? null : editing} names={names} thisWeek={setup?.this_week} onClose={() => setEditing(null)} />}
    </div>
  )
}

export default inRole('staff', 'Rota setup', RotaSetup)
