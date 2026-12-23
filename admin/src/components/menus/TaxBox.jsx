// The Tax box on a menu, a section and a dish (migration 170; the rule is
// shared/tax.js). A setting is a rate (blank = what it sits under) plus
// exceptions: a rate for some order types, locations or revenue streams.
// The dish's setting wins over its section's, the section's over its menu's;
// within one setting the exception matching a sale most closely wins.

import { useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { normTax, taxProblems, taxFor } from '@shared/tax.js'
import { Btn, Check, Field, IconBtn, Note, Pick } from '@/components/kit'

/** The tenant's rates, order types, locations and revenue streams. */
export function useTaxLookups() {
  const api = useApi()
  const q = useQuery({ queryKey: ['tax-rates'], queryFn: () => api.get('/tax-rates'), staleTime: 60_000 })
  const d = q.data || {}
  return {
    loaded: !!q.data,
    rates: d.rates || [],
    activeRates: (d.rates || []).filter(r => r.is_active),
    types: (d.order_types || []).filter(t => t.is_active),
    allTypes: d.order_types || [],
    venues: d.venues || [],
    streams: (d.streams || []).filter(s => s.is_active),
    allStreams: d.streams || [],
  }
}

export const rateLabel = r => (r ? r.name + ' (' + Number(r.rate) + '%)' : '')

/** Problems with a setting, as sentences (shared/tax.js), against the tenant's lists. */
export function taxSettingProblems(tax, lk) {
  if (!lk.loaded) return []
  return taxProblems(tax, { rates: lk.rates, types: lk.allTypes, streams: lk.allStreams, venues: lk.venues })
}

/** "Standard 20%" for what a setting (with what it sits under) gives each order type, anywhere. */
export function taxSummary(levels, lk) {
  return lk.types.map(t => {
    const r = taxFor(levels, { venue_id: null, order_type_id: t.id, revenue_stream_id: null }, lk.rates)
    return { type: t, name: r.name, vat_rate: r.vat_rate, from: r.from }
  })
}

const rateOptions = (lk, own, none) => [{ value: '', label: none },
  ...lk.rates.filter(r => r.is_active || r.id === own).map(r => ({ value: r.id, label: rateLabel(r) + (r.is_active ? '' : ', removed') }))]

function Rule({ rule, lk, onChange, onRemove, readOnly }) {
  const venueOfStream = id => lk.allStreams.find(s => s.id === id)?.venue_id || ''
  const loc = rule.streams.length ? venueOfStream(rule.streams[0]) : (rule.venues[0] || '')
  const toggle = (key, id) => {
    const list = rule[key].includes(id) ? rule[key].filter(x => x !== id) : [...rule[key], id]
    if (key === 'streams') onChange({ ...rule, streams: list, venues: list.length ? [] : (loc ? [loc] : []) })
    else onChange({ ...rule, [key]: list })
  }
  const streamsHere = lk.streams.filter(s => s.venue_id === loc)
  return (
    <div className="rounded-xl bg-background p-3 space-y-3" data-testid="tax-rule">
      <div className="flex items-start gap-2">
        <Field label="Charge" className="flex-1 min-w-0">
          <Pick disabled={readOnly} value={rule.rate || ''} label="Exception rate" className="w-full" onChange={v => onChange({ ...rule, rate: v || null })}
            options={rateOptions(lk, rule.rate, 'Pick a rate')} />
        </Field>
        {!readOnly && <IconBtn icon={X} label="Remove this exception" danger onClick={onRemove} className="mt-6" />}
      </div>
      <Field group label="When it is" hint={rule.types.length ? null : 'None ticked: any order type.'}>
        <div className="grid grid-cols-2 gap-x-3">
          {lk.types.map(t => <Check key={t.id} disabled={readOnly} checked={rule.types.includes(t.id)} onChange={() => toggle('types', t.id)} label={t.name} />)}
        </div>
      </Field>
      {(lk.venues.length > 1 || lk.streams.length > 0) && (
        <Field label="At">
          <Pick disabled={readOnly} value={loc} label="Exception venue" className="w-full" onChange={v => onChange({ ...rule, venues: v ? [v] : [], streams: [] })}
            options={[{ value: '', label: 'Any venue' }, ...lk.venues.map(v => ({ value: v.id, label: v.name }))]} />
        </Field>
      )}
      {loc && streamsHere.length > 0 && (
        <Field group label="Sold through" hint={rule.streams.length ? null : 'None ticked: the whole venue.'}>
          <div className="grid grid-cols-2 gap-x-3">
            {streamsHere.map(s => <Check key={s.id} disabled={readOnly} checked={rule.streams.includes(s.id)} onChange={() => toggle('streams', s.id)} label={s.name} />)}
          </div>
        </Field>
      )}
    </div>
  )
}

/**
 * value: the setting. under(value) -> [dish, section, menu] settings with
 * this one in its place (for the summary). inheritLabel: what blank means.
 */
export function TaxBox({ value, onChange, under, inheritLabel, readOnly = false, title = 'Tax' }) {
  const lk = useTaxLookups()
  const t = normTax(value)
  const set = next => onChange({ rate: next.rate ?? null, rules: next.rules })
  const problems = taxSettingProblems(t, lk)
  const summary = lk.loaded ? taxSummary(under(t), lk) : []
  const hasPlaceRules = t.rules.some(r => r.venues.length || r.streams.length)
  return (
    <div className="space-y-3" data-testid="tax-box">
      <Field label={title}>
        <Pick disabled={readOnly} value={t.rate || ''} label="Tax rate" className="w-full" onChange={v => set({ ...t, rate: v || null })} options={rateOptions(lk, t.rate, inheritLabel)} />
      </Field>
      {t.rules.length > 0 && <p className="text-sm text-muted-foreground">Except{t.rules.length > 1 ? '. If two fit, the one for a revenue stream wins, then an order type, then a venue' : ''}:</p>}
      {t.rules.map((r, i) => (
        <Rule key={i} rule={r} lk={lk} readOnly={readOnly}
          onChange={nr => set({ ...t, rules: t.rules.map((x, j) => (j === i ? nr : x)) })}
          onRemove={() => set({ ...t, rules: t.rules.filter((_, j) => j !== i) })} />
      ))}
      {!readOnly && (
        <Btn onClick={() => set({ ...t, rules: [...t.rules, { venues: [], streams: [], types: [], rate: null }] })}>
          <Plus className="w-4 h-4" /> {t.rules.length ? 'Another exception' : 'An exception, like Take out at 0%'}
        </Btn>
      )}
      {problems.length > 0 && <Note tone="late" testid="tax-problems">{problems.map(p => <span key={p} className="block">{p}</span>)}</Note>}
      {summary.length > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="tax-summary">
          {'Charged now: ' + summary.map(x => x.type.name + ' ' + Number(x.vat_rate) + '%').join(', ') + '.'}
          {hasPlaceRules && ' Tax rates shows it venue by venue.'}
        </p>
      )}
    </div>
  )
}
