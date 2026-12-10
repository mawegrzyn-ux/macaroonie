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
import { Settings2, Plus, Loader2 } from 'lucide-react'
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

const MODES = [
  { value: 'day_parts', label: 'Day parts' },
  { value: 'hourly',    label: 'Hours' },
]
const ROUND_MODES = [
  { value: 'nearest', label: 'Nearest' },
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
        <h2 className="text-sm font-semibold">Rota settings</h2>
        <p className="text-[11px] text-muted-foreground">These apply to every week.</p>
      </div>
      <div className="p-4 space-y-4">
        <Field group label="Schedule by"
          hint={mode === 'day_parts'
            ? 'Each day is split into your shifts; each person is simply ON or OFF for a shift.'
            : 'Each person gets start and end times per day, as many periods as fit without overlapping.'}>
          <Segmented value={mode} options={MODES} onChange={setMode} />
        </Field>
        {mode === 'hourly' && (
          <Field group label="Time precision" hint="The smallest step start and end times can be set in.">
            <Segmented value={slot} options={SLOTS} onChange={setSlot} />
          </Field>
        )}
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Closed days</p>
          <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
            <input type="checkbox" className="w-5 h-5" checked={hideOnRota} onChange={e => setHideOnRota(e.target.checked)} />
            <span className="text-sm">Hide closed days on the rota</span>
          </label>
          <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
            <input type="checkbox" className="w-5 h-5" checked={hideOnPrint} onChange={e => setHideOnPrint(e.target.checked)} />
            <span className="text-sm">Hide closed days on printouts and images</span>
          </label>
          <p className="text-[11px] text-muted-foreground">
            Closed days come from each venue's booking schedule (weekly schedule, date overrides and exceptions). A closed day with someone rostered is always shown.
          </p>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Switching mode does not delete anything, but saving a week in the new mode replaces that week's entries from the other mode.
        </p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending}
            className="h-12 px-5 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
            {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save
          </button>
          {save.isSuccess && !dirty && <span className="text-xs text-green-700">Saved</span>}
        </div>
        <ErrorNote error={save.error} />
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
            <input className="h-12 w-28 rounded-lg border bg-background px-3 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40" inputMode="decimal" placeholder="0.01" value={roundTo}
              aria-label="Round tip shares to"
              onChange={e => editRound(e.target.value.replace(/[^0-9.]/g, ''))} />
            {ROUND_PRESETS.map(v => (
              <button key={v} type="button" onClick={() => editRound(v)} aria-pressed={roundTo !== '' && Number(roundTo) === Number(v)}
                className={`h-12 min-w-[48px] px-3 rounded-lg border text-sm touch-manipulation ${roundTo !== '' && Number(roundTo) === Number(v) ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'}`}>
                £{v}
              </button>
            ))}
            {roundTo !== '' && (
              <button type="button" onClick={() => editRound('')}
                className="h-12 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">No rounding</button>
            )}
          </div>
        </Field>
        {roundTo !== '' && (
          <Field group label="Rounding direction"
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
    <Modal title={editing ? `Edit ${initial.name}` : 'Add shift'} onClose={onClose}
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
      <Field label="Tip points" hint="Points a person earns for working the whole shift, before their role multiplier. e.g. Lunch 0.5, Dinner 1.">
        <input className={inputCls} inputMode="decimal" value={form.points}
          onChange={e => set({ points: e.target.value.replace(/[^0-9.]/g, '') })} />
      </Field>
      {editing && (
        <div>
          <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
            <input type="checkbox" className="w-5 h-5" checked={form.is_active} onChange={e => set({ is_active: e.target.checked })} />
            <span className="text-sm">On the rota</span>
          </label>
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
        <h2 className="text-sm font-semibold">Rule changes</h2>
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

export default function RotaSetup() {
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
      <PageHeader icon={Settings2} title="Rota setup" />
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto p-4 space-y-5">
          {isLoading || !setup ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <ReadOnlyFieldset disabled={!canManage} className="space-y-5">
              {!canManage && <ReadOnlyNotice what="rota setup" />}
              <SettingsCard settings={setup.settings} />
              <TipRoundingCard settings={setup.settings} changes={setup.changes} thisWeek={setup.this_week} />
              <section className="space-y-3">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-semibold flex-1">Day parts / shifts</h2>
                  {canManage && (
                    <button type="button" onClick={() => setEditing('new')}
                      className="h-12 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation flex items-center gap-1.5">
                      <Plus className="w-4 h-4" /> Add shift
                    </button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Shared by every venue. Drag to set the order the shifts appear on the rota.
                  A change to points, times or On applies from the week you pick; earlier weeks keep what they had.
                </p>
                {shifts.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">No shifts yet. Add e.g. Lunch 11:30–15:00 and Dinner 18:00–23:00.</p>
                ) : (
                  <SortableRows items={shifts} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={s => (
                    <button type="button" onClick={() => setEditing(s)}
                      className={`w-full min-h-[48px] flex flex-wrap items-center gap-x-3 gap-y-1 text-left rounded-lg px-2 py-1 hover:bg-muted touch-manipulation ${s.is_active ? '' : 'opacity-60'}`}>
                      <span className="flex-1 basis-24 min-w-0 truncate text-sm font-medium">{s.name}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{hhmm(s.start_time)}–{hhmm(s.end_time)}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-muted tabular-nums">{Number(s.points)} pt{Number(s.points) === 1 ? '' : 's'}</span>
                      {!s.is_active && <span className="text-[11px] text-muted-foreground">Off the rota</span>}
                    </button>
                  )} />
                )}
              </section>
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
