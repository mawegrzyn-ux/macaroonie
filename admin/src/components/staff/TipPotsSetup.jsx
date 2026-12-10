// src/components/staff/TipPotsSetup.jsx
//
// Tip pots section of Rota setup (migration 108). Tenant-wide, like shifts.
// A pot has a name, a distribution method (kept by the house / by points /
// manual amounts per person), the Cash Recon service charge / tips sources
// allocated to it (each source feeds at most one pot; sources belong to a
// venue, so the list is grouped by venue), and manual lines whose values
// are entered each week on the Rota page: £ or % (migration 115), and
// either may be negative to take money out of the pot. How the pot is paid
// out (migration 143): in cash or by bank transfer, to each person's share
// or to people picked on the Rota page each week.
// Rules by week (migration 342): how a pot is shared and paid, its fees, On
// and which sources feed it apply from a week; earlier weeks keep theirs.
// One PATCH (or POST) saves the pot with its sources. source_ids is the
// whole list, as the API takes it: the pot's sources as they are now, with
// only the ticks changed here added or taken out, so a save writes no change
// for a source it didn't touch. Fees are compared as the API keeps them
// (cleanSurcharges() in shared/tipPots.js). The bin deletes a pot only from
// this week, and only one that has never held money and that no source fed
// before this week; any other pot, and any pot from an earlier week picked,
// is switched off from that week rather than deleted (RR2 fix 3), and a line
// with amounts too. Either way its sources come out of it from the week, and the delete box names each from the dry run's changes
// (potSourceWords()): a source never goes back into a pot that is off then
// (it feeds no pot), and one that goes back to a pot switched off from a
// later week feeds no pot from that week (none_from). A switch-off the API
// refuses from the week picked
// (shares typed by hand in a week it would take money out of) shows the
// API's words in place of Yes (RuleDelete, reply.blocked). The box keeps
// its week field with a delete (RuleDelete's deleteThisWeekOnly), so an
// earlier week can be picked to switch the pot off from then instead.

import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2, Coins, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  SortableRows, Modal, Field, inputCls, ConfirmDelete, ErrorNote, Segmented, useScSources,
  wcText, RuleWeekField, useRuleSave, RuleSaveButtons, DeleteButton, RuleDelete, datedQuery, listText, NO_POT_TEXT,
} from '@/components/staff/shared'
import { cleanSurcharges } from '@shared/tipPots.js'

export const POT_DISTRIBUTIONS = [
  { value: 'points', label: 'By points', hint: 'Shared by each person\'s tip points (shift points x role multiplier).' },
  { value: 'manual', label: 'Manual',    hint: 'Payroll types each person\'s amount every week on the Rota page.' },
  { value: 'house',  label: 'Kept by house', hint: 'Recorded as tips in, but not shared with staff.' },
]
export const POT_DIST_LABEL = Object.fromEntries(POT_DISTRIBUTIONS.map(d => [d.value, d.label]))

export const PAYOUT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank transfer' },
]
export const PAYOUT_TO = [
  { value: 'shares', label: 'Each person\'s share', hint: 'Everyone is paid their own share of this pot.' },
  { value: 'people', label: 'Specific people', hint: 'The whole pot is paid to the people you pick on the Rota page each week (split equally between them). Everyone else\'s tips are then adjusted (in cash, or by bank if no pot is paid in cash) so each person still gets their share overall.' },
]

const LINE_KINDS = [
  { value: 'amount',  label: '£ amount' },
  { value: 'percent', label: '% of pot' },
]

let feeSeq = 0
const newFeeId = () => `fee-${++feeSeq}`

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Where a pot's sources go when it is deleted or switched off, from the
 * dry run's source.pot changes (from: this pot; to: the pot the source
 * fed before, or null; none_from: the later week that pot is off from):
 * "Card tips (Ware) goes back to Floor tips until w/c 21 Sep 2026, then
 * feeds no pot (Floor tips is off from then) and Tab (Ware) feeds no pot".
 * to is null for a source that fed no pot before, one whose pot before is
 * off in the week picked (the API never puts a source back into an off
 * pot), one that fed this pot all along, and one moved into it for every
 * week (a group with nothing on the rota yet keeps no earlier pot). A
 * source whose pot before is on in the week picked but off from a later
 * week goes back to it only until then (none_from). { text, none }: text
 * empty when no source moves (then no source feeds it from the week
 * picked, and nothing is said of them); none when some source feeds no
 * pot in some week from the week picked.
 */
function potSourceWords(changes, names) {
  const moves = (changes ?? []).filter(c => c.rule === 'source.pot')
  return {
    text: listText(moves.map(c => {
      const source = names.source(c.subj.source_id)
      if (c.to == null) return `${source} feeds no pot`
      const pot = names.pot(c.to)
      // The pot that is off then: off_pot where the reply names it, else the
      // pot it goes back to.
      const off = c.off_pot != null ? names.pot(c.off_pot) : pot
      return c.none_from
        ? `${source} goes back to ${pot} until ${wcText(c.none_from)}, then feeds no pot (${off} is off from then)`
        : `${source} goes back to ${pot}`
    })),
    none: moves.some(c => c.to == null || !!c.none_from),
  }
}

// Said when a source is left feeding no pot: its money is shared by nobody.
const NO_POT = ' ' + NO_POT_TEXT

function invalidateAll(qc) {
  qc.invalidateQueries({ queryKey: ['rota-setup'] })
  qc.invalidateQueries({ queryKey: ['rota-sc-sources'] })
  qc.invalidateQueries({ queryKey: ['rota-pay'] })
}

function PotLines({ pot }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [kind, setKind] = useState('amount')
  const add = useMutation({
    mutationFn: () => api.post(`/rota/pots/${pot.id}/lines`, { name: name.trim(), kind }),
    onSuccess: () => { setName(''); setKind('amount'); invalidateAll(qc) },
  })
  const remove = useMutation({ mutationFn: id => api.delete(`/rota/pot-lines/${id}`), onSuccess: () => invalidateAll(qc) })
  const switchOn = useMutation({
    mutationFn: id => api.patch(`/rota/pot-lines/${id}`, { is_active: true }),
    onSuccess: () => invalidateAll(qc),
  })
  const reorder = useMutation({
    mutationFn: ids => api.put(`/rota/pots/${pot.id}/lines/reorder`, { ids }),
    onSettled: () => invalidateAll(qc),
  })

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Manual lines</p>
      <p className="text-[11px] text-muted-foreground">
        Adjustments to what Cash Recon brings in, e.g. a cash tips jar (£) or a card fee deduction (%).
        Name the line here; its value is entered each week on the Rota page, and can be negative to take money out.
        A % line is a percentage of the pot's Cash Recon sources plus its £ lines.
      </p>
      {pot.lines.length > 0 && (
        <SortableRows items={pot.lines} onReorder={ids => reorder.mutate(ids)} renderItem={l => (
          <div className={cn('flex flex-wrap items-center gap-2 min-h-[48px]', !l.is_active && 'opacity-70')}>
            <span className="flex-1 min-w-[6rem] truncate text-sm">{l.name}</span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">
              {l.kind === 'percent' ? '%' : '£'}
            </span>
            {!l.is_active ? (
              <>
                <span className="text-[11px] text-muted-foreground shrink-0">Off</span>
                <button type="button" onClick={() => switchOn.mutate(l.id)} disabled={switchOn.isPending}
                  className="h-12 px-3 shrink-0 rounded-lg border text-xs font-medium touch-manipulation hover:bg-muted disabled:opacity-50">Switch on</button>
              </>
            ) : l.has_amounts ? (
              <ConfirmDelete big text="Switch off" onConfirm={() => remove.mutate(l.id)} disabled={remove.isPending}
                label={`Switch off ${l.name}`} confirmLabel="Yes, switch off"
                message="Weeks that have amounts on it keep them; new weeks don't show it." />
            ) : (
              <ConfirmDelete big onConfirm={() => remove.mutate(l.id)} disabled={remove.isPending} label={`Delete ${l.name}`} />
            )}
          </div>
        )} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={kind} options={LINE_KINDS} onChange={setKind} />
        <input className={cn(inputCls, 'flex-1 min-w-[160px]')} placeholder={kind === 'percent' ? 'e.g. Card fees' : 'e.g. Cash tips jar'} value={name} maxLength={100}
          aria-label="New manual line name" onChange={e => setName(e.target.value)} />
        <button type="button" onClick={() => add.mutate()} disabled={!name.trim() || add.isPending}
          className="h-11 px-4 shrink-0 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted disabled:opacity-50 flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> Add line
        </button>
      </div>
      {pot.lines.some(l => l.has_amounts) && (
        <p className="text-[11px] text-muted-foreground">
          A line with amounts entered can't be deleted or change between £ and %: switch it off, and add a new line instead.
        </p>
      )}
      <ErrorNote error={add.error || remove.error || switchOn.error} />
    </div>
  )
}

// Waits for a just-created pot to appear in the refetched setup, then
// mounts the form keyed by pot id so its state starts from that pot.
function PotEditor({ potId, pots, names, thisWeek, onClose, onCreated }) {
  const pot = potId ? pots.find(p => p.id === potId) : null
  if (potId && !pot) {
    return (
      <Modal title="Tip pot" onClose={onClose}>
        <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      </Modal>
    )
  }
  return <PotForm key={potId ?? 'new'} pot={pot} pots={pots} names={names} thisWeek={thisWeek} onClose={onClose} onCreated={onCreated} />
}

// How the pot is shared and paid, its fees, On and its sources apply from a
// week. Only what changed is sent (source_ids when a tick changed: the
// sources feeding it now, with the ticks added and taken out here), with
// from_week; the name applies to every week. The confirm and the delete
// panel are in the scrolling body; the footer holds only the buttons.
function PotForm({ pot, pots, names, thisWeek, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: sources = [], isLoading: loadingSources } = useScSources()
  const [name, setName] = useState(pot?.name ?? '')
  const [distribution, setDistribution] = useState(pot?.distribution ?? 'points')
  const [payoutMethod, setPayoutMethod] = useState(pot?.payout_method ?? 'cash')
  const [payoutTo, setPayoutTo] = useState(pot?.payout_to ?? 'shares')
  const [active, setActive] = useState(pot?.is_active ?? true)
  const [fees, setFees] = useState(() => (pot?.surcharges ?? []).map(s => ({ id: newFeeId(), name: s.name ?? '', pct: String(s.pct) })))
  const feesValid = fees.every(f => {
    const n = f.pct === '' ? 0 : Number(f.pct)
    return Number.isFinite(n) && n >= 0 && n <= 100
  })
  const setFee = (id, patch) => { setFees(list => list.map(f => (f.id === id ? { ...f, ...patch } : f))); rs.cancel() }
  const feeExample = useMemo(() => {
    let left = 100
    const steps = fees.filter(f => Number(f.pct) > 0).map(f => {
      const off = Math.round(left * Number(f.pct)) / 100
      left = Math.round((left - off) * 100) / 100
      return { name: f.name.trim() || 'Fee', off }
    })
    return steps.length > 1 ? { steps, left } : null
  }, [fees])
  const [picked, setPicked] = useState(() => new Set(pot?.source_ids ?? []))
  // The ticks as the form opened: what was ticked or unticked here is the
  // difference from them.
  const [startTicks] = useState(() => new Set(pot?.source_ids ?? []))

  const potName = useMemo(() => Object.fromEntries(pots.map(p => [p.id, p.name])), [pots])
  const byVenue = useMemo(() => {
    const m = new Map()
    for (const s of sources) {
      if (!m.has(s.venue_id)) m.set(s.venue_id, { name: s.venue_name, items: [] })
      m.get(s.venue_id).items.push(s)
    }
    return [...m.values()]
  }, [sources])

  const [week, setWeek] = useState(null) // null = this week
  const [deleting, setDeleting] = useState(false)

  const want = {
    distribution, payout_method: payoutMethod, payout_to: payoutTo,
    surcharges: cleanSurcharges(fees), is_active: active,
  }
  const was = pot && {
    distribution: pot.distribution, payout_method: pot.payout_method, payout_to: pot.payout_to,
    surcharges: cleanSurcharges(pot.surcharges), is_active: pot.is_active,
  }
  const changed = pot ? Object.fromEntries(Object.entries(want).filter(([k, v]) => !sameJson(v, was[k]))) : {}
  const added = [...picked].filter(id => !startTicks.has(id))
  const taken = [...startTicks].filter(id => !picked.has(id))
  const sourcesChanged = added.length > 0 || taken.length > 0
  // The whole list the API takes: the pot's sources now (as last loaded),
  // with only this form's ticks added and taken out.
  const sourceIds = pot
    ? [...new Set([...(pot.source_ids ?? []).filter(id => !taken.includes(id)), ...added])].sort()
    : [...picked].sort()
  const dated = !pot || Object.keys(changed).length > 0 || sourcesChanged
  const rs = useRuleSave(d => (pot
    ? api.patch(`/rota/pots/${pot.id}`, {
        name: name.trim(), ...changed, ...(sourcesChanged ? { source_ids: sourceIds } : {}), ...d,
      })
    : api.post('/rota/pots', {
        name: name.trim(), distribution, payout_method: payoutMethod, payout_to: payoutTo,
        surcharges: want.surcharges, source_ids: sourceIds, ...d,
      })
  ), {
    thisWeek,
    onSaved: reply => {
      invalidateAll(qc)
      if (!pot) onCreated(reply.id)
      else onClose()
    },
  })
  // A change made while the confirm is open is checked again.
  const edit = fn => (...a) => { fn(...a); rs.cancel() }

  function toggle(id) {
    setPicked(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
    rs.cancel()
  }

  const dist = POT_DISTRIBUTIONS.find(d => d.value === distribution)

  return (
    <Modal title={pot ? `Edit ${pot.name}` : 'Add tip pot'} onClose={onClose}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} label={pot ? 'Save' : 'Create'}
          disabled={!name.trim() || !feesValid || deleting} quiet={deleting} />
        {pot && <DeleteButton label="Delete tip pot" disabled={deleting} onClick={() => { rs.cancel(); setDeleting(true) }} />}
      </>}>
      <Field label="Name" hint={pot ? 'The name applies to every week.' : undefined}>
        <input className={inputCls} value={name} onChange={e => { setName(e.target.value); rs.cancel() }} maxLength={100} placeholder="e.g. Front of house tips" />
      </Field>
      <Field group label="How the pot is shared" hint={dist?.hint}>
        <Segmented value={distribution} options={POT_DISTRIBUTIONS} onChange={edit(setDistribution)} />
      </Field>
      {distribution !== 'house' && <>
        <Field group label="Paid in">
          <Segmented value={payoutMethod} options={PAYOUT_METHODS} onChange={edit(setPayoutMethod)} />
        </Field>
        <Field group label="Paid to" hint={PAYOUT_TO.find(o => o.value === payoutTo)?.hint}>
          <Segmented value={payoutTo} options={PAYOUT_TO} onChange={edit(setPayoutTo)} />
        </Field>
      </>}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Fees and surcharges (optional)</p>
        <p className="text-[11px] text-muted-foreground">
          Percentages taken off the pot before it is shared, e.g. card fees or tax. They stack: each one is taken
          from what is left after the ones above it, so 2% then 20% takes 21.6% in total, not 22%. The order only
          changes how much each fee shows as; drag to reorder.
        </p>
        {fees.length > 0 && (
          <SortableRows items={fees} onReorder={ids => { setFees(list => ids.map(id => list.find(f => f.id === id))); rs.cancel() }}
            renderItem={f => {
              const n = f.pct === '' ? 0 : Number(f.pct)
              const bad = !(Number.isFinite(n) && n >= 0 && n <= 100)
              return (
                <div className="flex items-center gap-2 py-1">
                  <input className={cn(inputCls, 'flex-1 min-w-0')} value={f.name} maxLength={60}
                    aria-label="Fee name" placeholder="Name, e.g. Card fees" onChange={e => setFee(f.id, { name: e.target.value })} />
                  <div className="relative w-24 shrink-0">
                    <input className={cn(inputCls, 'pr-7 text-right', bad && 'border-red-400')} type="text" inputMode="decimal"
                      aria-label="Fee percentage" value={f.pct} placeholder="0"
                      onChange={e => setFee(f.id, { pct: e.target.value.replace(/[^0-9.]/g, '') })} />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">%</span>
                  </div>
                  <button type="button" onClick={() => { setFees(list => list.filter(x => x.id !== f.id)); rs.cancel() }}
                    aria-label={`Remove ${f.name || 'fee'}`}
                    className="h-12 w-12 shrink-0 rounded-lg border flex items-center justify-center touch-manipulation hover:bg-muted">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )
            }} />
        )}
        {!feesValid && <p className="text-xs text-red-700">Each percentage must be between 0 and 100.</p>}
        {feeExample && feesValid && (
          <p className="text-[11px] text-muted-foreground">
            Example on £100: {feeExample.steps.map(s => `${s.name} −£${s.off.toFixed(2)}`).join(', then ')}, leaving £{feeExample.left.toFixed(2)} to share.
          </p>
        )}
        {fees.length < 10 && (
          <button type="button" onClick={() => setFees(list => [...list, { id: newFeeId(), name: '', pct: '' }])}
            className="h-11 px-4 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Add fee
          </button>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">Service charges and tips from Cash Recon</p>
        <p className="text-[11px] text-muted-foreground">
          Tick the sources whose week total goes into this pot. A source can only be in one pot; ticking one that is in another pot moves it here.
          A tick changed applies from the week you pick: earlier weeks keep the pot each source fed then.
        </p>
        {loadingSources ? (
          <div className="flex justify-center py-3"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
        ) : byVenue.length === 0 ? (
          <p className="text-sm text-muted-foreground">No service charge sources yet. Add them in Cash Recon settings.</p>
        ) : byVenue.map(v => (
          <div key={v.name} className="rounded-lg border">
            <p className="px-3 py-1.5 text-xs font-semibold bg-muted/40 border-b">{v.name}</p>
            {v.items.map(s => {
              const elsewhere = s.tip_pot_id && s.tip_pot_id !== pot?.id && picked.has(s.id) === false
              return (
                <label key={s.id} className="flex items-center gap-3 px-3 min-h-[48px] touch-manipulation cursor-pointer border-b last:border-b-0">
                  <input type="checkbox" className="w-5 h-5" checked={picked.has(s.id)} onChange={() => toggle(s.id)} />
                  <span className={cn('flex-1 min-w-0 truncate text-sm', !s.is_active && 'text-muted-foreground')}>
                    {s.name}{!s.is_active && ' (inactive)'}
                  </span>
                  {elsewhere && <span className="text-[11px] text-muted-foreground shrink-0">in {potName[s.tip_pot_id] ?? 'another pot'}</span>}
                </label>
              )
            })}
          </div>
        ))}
      </div>

      {pot ? <PotLines pot={pot} /> : (
        <p className="text-[11px] text-muted-foreground">Create the pot first, then add manual lines.</p>
      )}

      {pot && (
        <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
          <input type="checkbox" className="w-5 h-5" checked={active} onChange={e => { setActive(e.target.checked); rs.cancel() }} />
          <span className="text-sm">On (shown on the Rota page)</span>
        </label>
      )}
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated && !deleting} names={names}
        label={pot ? 'Sharing, payout, fees, On and sources apply from' : 'Pot starts from'}
        hint={pot ? undefined : w => `Weeks before ${wcText(w)} don't have this pot.`} />
      {pot && !deleting && (
        <p className="text-[11px] text-muted-foreground">
          A pot is deleted only from this week, and only one that has never held money and that no source fed before
          this week. Any other pot, and any pot from an earlier week you pick, is switched off from that week rather
          than deleted; earlier weeks keep it and their amounts. Either way its sources come out of it from then: one
          ticked into it from that week on goes back to the pot it fed before if that pot is on, the others feed no pot.
        </p>
      )}
      <ErrorNote error={rs.error} />
      {deleting && (
        <RuleDelete thisWeek={thisWeek} names={names} onDone={() => { invalidateAll(qc); onClose() }} onCancel={() => setDeleting(false)}
          send={d => api.delete(`/rota/pots/${pot.id}${datedQuery(d)}`)} deleteThisWeekOnly
          words={r => {
            // What the API found (money on it, a source that fed it before
            // this week, or neither: 'none', from an earlier week, as the
            // bin deletes only from this week), and what the dry run
            // changes: its On, and where each source naming it goes from
            // the week picked (for every week, when nothing is on the rota
            // before it, there are no earlier weeks to keep it).
            const changes = r.changes ?? []
            const used = r.used === 'source' ? 'has been fed by a source before this week' : r.used === 'money' ? 'has held money' : null
            const why = used ? `${pot.name} ${used}, so it can't be deleted.` : `${pot.name} can be deleted only from this week.`
            const goes = potSourceWords(changes, names)
            const noPot = goes.none ? NO_POT : ''
            const every = !!r.every_week
            // Off from the week picked already, with a source that still
            // feeds it in some week from then: only its sources change.
            const sourcesOnly = !changes.some(c => c.rule === 'pot.active') && changes.some(c => c.rule === 'source.pot')
            const switchOff = r.blocked
              // Refused from the week picked: RuleDelete shows why in place of Yes.
              ? (used ? `${pot.name} ${used}, so it can't be deleted, only switched off from a week.` : `${why} From an earlier week it is switched off from that week.`)
              : sourcesOnly
                ? every
                  ? `${pot.name} is off in every week already, but a source still feeds it. ${goes.text}.${noPot}`
                  : `${pot.name} is already off from the week you pick, but a source still feeds it in some of those weeks. `
                    + `From then ${goes.text}; earlier weeks keep it and their amounts.${noPot}`
                : `${why} `
                  + (every ? 'It is switched off in every week.' : 'It is switched off from the week you pick; earlier weeks keep it and their amounts.')
                  + (goes.text ? ` ${every ? '' : 'From then '}${goes.text}.${noPot}` : '')
            return {
              delete: `${pot.name} has never held money and no source fed it before this week, so `
                + (r.every_week ? 'it is deleted.' : 'from this week it is deleted. From an earlier week it is switched off from that week instead: pick the week to do that.')
                + (goes.text ? ` Its sources come out of it: ${goes.text}.${noPot}` : ''),
              switchOff,
              already: used ? `${pot.name} is already off this week, no source feeds it, and a pot that ${used} can't be deleted.`
                : `${pot.name} is already off this week and no source feeds it. It can be deleted only from this week: pick This week.`,
              ...(sourcesOnly ? { yesFrom: 'Yes, stop its sources from', yesEvery: 'Yes, stop its sources in every week' } : {}),
            }
          }} />
      )}
    </Modal>
  )
}

export function TipPotsSection({ pots, names, thisWeek }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null) // null | 'new' | pot id
  const reorder = useMutation({
    mutationFn: ids => api.put('/rota/pots/reorder', { ids }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['rota-setup'] }),
  })

  // The editor's Modal is drawn after the section, not in it: in a
  // space-y-3 box it would take a top margin, and its overlay would start
  // 12px down the page.
  return (
    <div>
      <section className="space-y-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold flex-1">Tip pots</h2>
          <button type="button" onClick={() => setEditing('new')}
            className="h-12 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Add tip pot
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          A pot collects service charges and tips from Cash Recon plus any manual lines, and is shared by points, shared by hand, or kept by the house.
        </p>
        {pots.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">No tip pots yet. Add one, e.g. "Staff tips" shared by points.</p>
        ) : (
          <SortableRows items={pots} onReorder={ids => reorder.mutate(ids)} renderItem={p => (
            <button type="button" onClick={() => setEditing(p.id)}
              className={cn('w-full min-h-[48px] flex flex-wrap items-center gap-x-3 gap-y-1 text-left rounded-lg px-2 py-1 hover:bg-muted touch-manipulation', !p.is_active && 'opacity-60')}>
              <Coins className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="flex-1 basis-24 min-w-0 truncate text-sm font-medium">{p.name}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">{POT_DIST_LABEL[p.distribution]}</span>
              {p.distribution !== 'house' && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                  {p.payout_method === 'bank' ? 'Bank transfer' : 'Cash'}{p.payout_to === 'people' ? ' to specific people' : ''}
                </span>
              )}
              {(p.surcharges ?? []).map((s, i) => (
                <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  {s.name || 'Fee'} {s.pct}%
                </span>
              ))}
              <span className="text-xs text-muted-foreground">
                {p.source_ids.length} source{p.source_ids.length === 1 ? '' : 's'} · {p.lines.length} manual line{p.lines.length === 1 ? '' : 's'}
              </span>
              {!p.is_active && <span className="text-[11px] text-muted-foreground">Off</span>}
            </button>
          )} />
        )}
      </section>
      {editing && (
        <PotEditor potId={editing === 'new' ? null : editing} pots={pots} names={names} thisWeek={thisWeek}
          onClose={() => setEditing(null)} onCreated={id => setEditing(id)} />
      )}
    </div>
  )
}
