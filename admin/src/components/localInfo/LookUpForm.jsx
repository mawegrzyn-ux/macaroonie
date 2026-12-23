// src/components/localInfo/LookUpForm.jsx
//
// The fields of one thing Pepper looks up: what, where, how often, and for a
// web search the words, the one website, the icon and whether it learns from
// the flags. The drawer around it (LookUps.jsx) saves.

import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Btn, Check, Field, Pick, Segmented, inputCls } from '@/components/kit'
import { KINDS, KIND_LABELS, FREQUENCIES, iconLabel, iconsForKind, KIND_DEFAULT_ICON } from '@shared/localInfo.js'
import { IconByKey, LocalInfoIcon } from './icons'

const FREQ_LABELS = { daily: 'Every day', hours: 'Every few hours', weekly: 'Every week' }
const FREQ_HINTS = { daily: "Early each morning, before the day's trade.", hours: 'Through the day. The most often keeps today the freshest.', weekly: 'Early on Monday mornings.' }
const HOUR_CHOICES = [1, 2, 3, 4, 6, 8, 12, 24]

/** What the form starts with to change one. */
export const draftOf = s => ({
  id: s.id, kind: s.kind, icon: s.icon || null, place: s.place, site: s.site || '', query: s.query || '',
  frequency: s.frequency, every_hours: s.every_hours || 4, enabled: s.enabled, learn_auto: s.learn_auto !== false,
})
/** And for a new one: the first kind the venue has none of, the weather before the rest. */
export const newDraft = sources => ({
  kind: KINDS.find(k => !sources.some(s => s.kind === k)) || 'events',
  icon: null, place: '', site: '', query: '', frequency: 'daily', every_hours: 4, enabled: true, learn_auto: true,
})

export function LookUpForm({ draft, onChange, newKind }) {
  return (
    <>
      <Field label="What to look up" group>
        <Segmented value={draft.kind} onChange={kind => onChange({ kind })} label="What to look up" options={KINDS.map(k => ({ value: k, label: KIND_LABELS[k] }))} />
      </Field>
      <Field label={draft.kind === 'weather' ? 'Where' : 'Around where'} hint="A town with its county, or a postcode.">
        <input value={draft.place} onChange={e => onChange({ place: e.target.value })} maxLength={200} data-testid="li-cap-place"
          placeholder="Ware, Hertfordshire" className={inputCls} />
      </Field>
      <Field label="How often" group hint={FREQ_HINTS[draft.frequency]}>
        <span className="flex flex-wrap items-center gap-2">
          <Segmented value={draft.frequency} onChange={frequency => onChange({ frequency })} label="How often" options={FREQUENCIES.map(f => ({ value: f, label: FREQ_LABELS[f] }))} />
          {draft.frequency === 'hours' && (
            <Pick value={draft.every_hours} onChange={v => onChange({ every_hours: Number(v) })} label="Every how many hours" data-testid="li-cap-hours"
              options={HOUR_CHOICES.map(h => ({ value: h, label: h === 1 ? 'Every hour' : 'Every ' + h + ' hours' }))} />
          )}
        </span>
      </Field>
      {draft.kind !== 'weather' && (
        <>
          <Field label="Also look for (optional)">
            <input value={draft.query} onChange={e => onChange({ query: e.target.value })} maxLength={300} data-testid="li-cap-query"
              placeholder="markets, football matches" className={inputCls} />
          </Field>
          <Field label="Only on this website (optional)">
            <input value={draft.site} onChange={e => onChange({ site: e.target.value })} maxLength={100} data-testid="li-cap-site"
              placeholder="hertfordshiremercury.co.uk" className={inputCls} />
          </Field>
          <Field label="Icon on the calendar" group>
            <IconPicker kind={draft.kind} value={draft.icon} onChange={icon => onChange({ icon })} />
          </Field>
          <div data-testid="li-cap-learn-auto" data-value={draft.learn_auto !== false ? 'on' : 'off'}>
            <Check checked={draft.learn_auto !== false} onChange={on => onChange({ learn_auto: on })} label="Learn from your team's flags"
              hint={(draft.learn_auto !== false
                ? 'When people flag what it finds as relevant or not, Pepper reads the flags before it looks again and tunes the search. Your own words always stay.'
                : 'It searches with your own words only. The flags still show.')
                + (newKind ? ' Another kind starts afresh: what Pepper learned is forgotten.' : '')} />
          </div>
        </>
      )}
    </>
  )
}

/**
 * The icon everything it finds shows (migration 350): the kind's own, or one
 * of the list, the kind's first. The list opens when asked for. Weather has
 * none: each day shows its own weather.
 */
function IconPicker({ kind, value, onChange }) {
  const [open, setOpen] = useState(false)
  const picked = value || null
  const list = useMemo(() => iconsForKind(kind), [kind])
  const own = iconLabel(KIND_DEFAULT_ICON[kind])
  const cell = on => cn('inline-flex items-center justify-center gap-2 h-12 min-w-[48px] rounded-lg border text-sm font-medium touch-manipulation',
    on ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-accent')
  return (
    <div data-testid="li-cap-icon" data-value={picked || ''} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-background border shrink-0">
          <LocalInfoIcon kind={kind} iconKey={picked} className="w-6 h-6" />
        </span>
        <span className="flex-1 min-w-[8rem] text-sm font-medium" data-testid="li-cap-icon-name">{picked ? iconLabel(picked) : own + ', the usual one'}</span>
        <Btn onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="li-cap-icon-open">{open ? 'Hide the icons' : 'Pick another'}</Btn>
      </div>
      {open && (
        <div className="flex flex-wrap gap-2">
          {/* kit-ok: an icon to pick, in a grid of them */}
          <button type="button" onClick={() => onChange(null)} aria-pressed={!picked} data-testid="li-cap-icon-default" className={cn(cell(!picked), 'px-3')}>
            <LocalInfoIcon kind={kind} className="w-5 h-5" /> The usual one
          </button>
          {list.map(i => (
            // kit-ok: an icon to pick, in a grid of them
            <button key={i.key} type="button" onClick={() => onChange(i.key)} aria-pressed={picked === i.key}
              aria-label={i.label} title={i.label} data-testid="li-cap-icon-option" data-key={i.key} className={cell(picked === i.key)}>
              <IconByKey iconKey={i.key} className="w-5 h-5" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
