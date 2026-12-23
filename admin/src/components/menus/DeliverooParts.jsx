// src/components/menus/DeliverooParts.jsx
//
// Pieces of the Deliveroo menu page (pages/MenuDeliveroo.jsx): the dish
// picker, the item editor (menu / Deliveroo's / typed value per column),
// the allergen and dietary code map, and the bulk price change.

import { useMemo, useState } from 'react'
import { Search, X, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Chip, Drawer, Field, Modal, Note, NumberBox, Pick, Section, Segmented, inputCls } from '@/components/kit'
import {
  FILL_FIELDS, DELIVEROO_ALLERGENS, DELIVEROO_DIETARY, priceText, pricePence, priceRule, dishPrice,
} from '@shared/deliveroo.js'

export const FIELD_LABEL = Object.fromEntries(FILL_FIELDS.map(f => [f.key, f.label]))
export const money = p => (p == null ? '' : '£' + (Number(p) / 100).toFixed(2))
export const ROUND_OPTIONS = [
  { value: 1, label: '1p' }, { value: 5, label: '5p' }, { value: 10, label: '10p' },
  { value: 50, label: '50p' }, { value: 100, label: '£1' },
]

const STATES = {
  linked:    { label: 'Matched',          tone: 'done' },
  auto:      { label: 'Matched by name',  tone: 'info' },
  suggested: { label: 'To match',         tone: 'due' },
  none:      { label: 'No dish yet',      tone: 'due' },
  missing:   { label: 'Its dish is gone', tone: 'late' },
  skipped:   { label: 'Left as it is',    tone: 'plain' },
}

export function StateBadge({ state }) {
  const b = STATES[state] || STATES.none
  return <Chip tone={b.tone}>{b.label}</Chip>
}

export function dishLine(d) {
  if (!d) return ''
  const p = dishPrice(d)
  return [d.menu_name, d.section_title, p.pence != null ? money(p.pence) + (p.from ? ' (' + p.from + ')' : '') : 'no price'].filter(Boolean).join(', ')
}

/** Pick the dish a Deliveroo item is filled from, or leave the item as it is. */
export function DishPicker({ row, match, dishes, onPick, onSkip, onAuto, onClose, canAuto }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    const all = t ? dishes.filter(d => [d.name, d.native_name, d.kitchen_name, d.section_title].some(x => x && x.toLowerCase().includes(t))) : dishes
    return all.slice(0, 200)
  }, [q, dishes])
  const groups = useMemo(() => {
    const out = []
    for (const d of list) {
      const key = d.menu_name + ', ' + d.section_title
      let g = out.find(x => x.key === key)
      if (!g) out.push(g = { key, dishes: [] })
      g.dishes.push(d)
    }
    return out
  }, [list])
  const current = match?.dish?.id
  const dishBtn = d => (
    // kit-ok: a whole row that picks a dish
    <button key={d.id} type="button" onClick={() => onPick(d)} aria-pressed={current === d.id}
      className="w-full text-left min-h-[56px] px-4 py-2 bg-background hover:bg-accent touch-manipulation flex items-center gap-3">
      <span className="flex-1 min-w-0">
        <span className="block text-base font-semibold break-words">{d.name}</span>
        <span className="block text-sm text-muted-foreground">{dishLine(d)}</span>
      </span>
      {current === d.id && <Check className="w-5 h-5 shrink-0" />}
    </button>
  )
  const near = !q ? match?.suggestions || [] : []
  return (
    <Modal title={'Which dish is "' + row.item_name + '"?'} onClose={onClose} dirty={false}
      footer={<>
        <Btn onClick={onSkip}>None, leave it as it is</Btn>
        {canAuto && <Btn onClick={onAuto}>Match it by name</Btn>}
      </>}>
      {near.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium">The closest names</p>
          <div className="rounded-xl border divide-y overflow-hidden">{near.map(s => dishBtn(s.dish))}</div>
        </div>
      )}
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a dish" aria-label="Find a dish" className={cn(inputCls, 'pl-9')} />
      </label>
      {groups.map(g => (
        <div key={g.key} className="space-y-1">
          <p className="text-sm font-medium">{g.key}</p>
          <div className="rounded-xl border divide-y overflow-hidden">{g.dishes.map(dishBtn)}</div>
        </div>
      ))}
      {!groups.length && <p className="text-sm text-muted-foreground">{dishes.length ? 'No dish matches that.' : 'No dishes yet: publish a menu first.'}</p>}
    </Modal>
  )
}

/**
 * One item, column by column: Deliveroo's value, our menu's, and which is
 * used (or a typed value). Changes stay on the page until Save matches.
 */
export function ItemEditor({ row, built, ours, link, columns, fill, problems, onChange, onClose, onMatch, match, canEdit = true }) {
  const keep = new Set(link.keep || [])
  const overrides = link.overrides || {}
  const fields = FILL_FIELDS.filter(f => columns.includes(f.key))
  function choose(field, mode) {
    const nextKeep = new Set(keep)
    const nextOv = { ...overrides }
    nextKeep.delete(field); delete nextOv[field]
    if (mode === 'keep') nextKeep.add(field)
    if (mode === 'edit') nextOv[field] = built.values[field] ?? ''
    onChange({ keep: [...nextKeep], overrides: nextOv })
  }
  function setText(field, text) {
    onChange({ keep: [...keep].filter(k => k !== field), overrides: { ...overrides, [field]: text } })
  }
  const own = keep.size > 0 || Object.keys(overrides).length > 0
  return (
    <Drawer wide title={row.item_name} subtitle={'Deliveroo number ' + row.item_id} onClose={onClose} dirty={false}
      footer={<>
        <Btn kind="main" onClick={onClose}>Done</Btn>
        {own && canEdit && <Btn onClick={() => onChange({ keep: [], overrides: {} })}>Fill it all from the menu</Btn>}
      </>}>
      <Section title={match.dish ? match.dish.name : match.state === 'skipped' ? 'Left as it is' : 'No dish yet'} hint={match.dish ? dishLine(match.dish) : null} bodyClass="p-0"
        actions={<><StateBadge state={match.state} />{canEdit && <Btn onClick={onMatch}>{match.dish ? 'Another dish' : 'Choose the dish'}</Btn>}</>} />
      {problems.map((p, i) => <Note key={i} tone={p.level === 'error' ? 'late' : 'due'}>{(FIELD_LABEL[p.field] || p.field) + ': ' + p.text}</Note>)}
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
        {fields.map(f => {
          const theirs = row[f.key] ?? ''
          const mine = ours?.values?.[f.key]
          const fromMenu = match.dish && fill[f.key] && mine != null
          const mode = f.key in overrides ? 'edit' : keep.has(f.key) || !fromMenu ? 'keep' : 'menu'
          return (
            <Section key={f.key} title={f.label}
              actions={<Segmented value={mode} label={f.label} onChange={m => choose(f.key, m === 'menu' ? null : m)}
                options={[...(fromMenu ? [{ value: 'menu', label: 'Our menu' }] : []), { value: 'keep', label: 'Deliveroo\'s' }, { value: 'edit', label: 'Type it' }]} />}>
              <div className="grid sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">On Deliveroo now</p>
                  <p className="whitespace-pre-wrap break-words">{theirs || 'Empty'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">On our menu</p>
                  <p className="whitespace-pre-wrap break-words">{!match.dish ? 'No dish' : !fill[f.key] ? 'Not filled in: it is off in How it is filled in' : mine ?? 'Nothing set'}</p>
                  {ours?.notes?.[f.key] && <p className="text-muted-foreground">{ours.notes[f.key]}</p>}
                </div>
              </div>
              {mode === 'edit' && (f.key === 'item_description'
                ? <textarea value={overrides[f.key] ?? ''} onChange={e => setText(f.key, e.target.value)} rows={4} aria-label={f.label} className={cn(inputCls, 'h-auto py-2')} />
                : <input value={overrides[f.key] ?? ''} onChange={e => setText(f.key, e.target.value)} aria-label={f.label}
                    inputMode={/price|calories|kcal|tax/.test(f.key) ? 'decimal' : undefined} className={inputCls} />)}
              {mode === 'edit' && f.key === 'allergens' && (
                <p className="text-sm text-muted-foreground">Deliveroo&apos;s codes with commas between: eggs,milk,gluten_wheat. If there are none, no_allergens on its own.</p>
              )}
            </Section>
          )
        })}
      </fieldset>
    </Drawer>
  )
}

/** Our allergen and dietary tags -> Deliveroo codes. */
export function CodesModal({ tags, settings, onChange, onClose, usedCodes, canEdit = true }) {
  const allergenTags = tags.filter(t => t.kind === 'allergen')
  const dietaryTags = tags.filter(t => t.kind !== 'allergen')
  const line = (tag, mapKey, choices) => {
    const chosen = settings[mapKey]?.[tag.code] || []
    const left = choices.filter(c => !chosen.includes(c))
    const needed = mapKey === 'allergen_map' && usedCodes.has(tag.code) && !chosen.length
    const set = list => onChange({ ...settings, [mapKey]: { ...settings[mapKey], [tag.code]: list } })
    return (
      <div key={tag.code} className="py-2 flex flex-wrap items-center gap-2" data-testid="deliveroo-code" data-tag={tag.label}>
        <span className="flex-1 basis-40">
          <span className="block text-sm font-semibold">{tag.label}</span>
          <span className={cn('block text-sm', needed ? 'text-red-700' : 'text-muted-foreground')}>{needed ? 'On your dishes, and needs a code' : chosen.length ? '' : 'Not sent'}</span>
        </span>
        {chosen.map(c => (
          <Btn key={c} disabled={!canEdit} onClick={() => set(chosen.filter(x => x !== c))} aria-label={'Remove ' + c}>{c} <X className="w-4 h-4" /></Btn>
        ))}
        {left.length > 0 && canEdit && (
          <Pick value="" label={'Add a code for ' + tag.label} onChange={v => v && set([...chosen, v])}
            options={[{ value: '', label: 'Add a code' }, ...left.map(c => ({ value: c, label: c }))]} />
        )}
      </div>
    )
  }
  return (
    <Modal wide title="Deliveroo's codes" onClose={onClose} dirty={false} footer={<Btn kind="main" onClick={onClose}>Done</Btn>}>
      <p className="text-sm text-muted-foreground">
        Deliveroo has its own code for each allergen and diet. It lists nuts one by one, so pick the nuts your dishes have. Save on the page afterwards.
      </p>
      {allergenTags.length > 0 && <Section title="Allergens" bodyClass="space-y-0 divide-y">{allergenTags.map(t => line(t, 'allergen_map', DELIVEROO_ALLERGENS.filter(c => c !== 'no_allergens')))}</Section>}
      {dietaryTags.length > 0 && <Section title="Diets" bodyClass="space-y-0 divide-y">{dietaryTags.map(t => line(t, 'dietary_map', DELIVEROO_DIETARY))}</Section>}
      {!tags.length && <p className="text-sm text-muted-foreground">No tags yet. Add them in Allergen and diet tags.</p>}
    </Modal>
  )
}

/** Raise / lower / set the delivery price of the items shown, as typed values. */
export function PriceModal({ rows, settings, onApply, onUndo, onClose }) {
  const [mode, setMode] = useState('pct')
  const [pct, setPct] = useState(10)
  const [amount, setAmount] = useState('')
  const [round, setRound] = useState(settings.price_round_pence || 1)
  const [roundMode, setRoundMode] = useState(settings.price_round_mode || 'up')
  const priced = rows.filter(r => pricePence(r.values.delivery_price) != null)
  const sample = priced[0]
  const preview = p => mode === 'pct' ? priceRule(p, pct, round, roundMode) : pricePence(amount)
  const ok = mode === 'pct' ? pct != null && pct !== 0 : (pricePence(amount) ?? 0) > 0
  const many = mode === 'pct' ? priced.length : rows.length
  return (
    <Modal title={'Change ' + rows.length + (rows.length === 1 ? ' price' : ' prices')} onClose={onClose} dirty={false}
      footer={<>
        <Btn kind="main" disabled={!ok} onClick={() => onApply(r => priceText(preview(pricePence(r.values.delivery_price) ?? 0)))}>
          Change {many} {many === 1 ? 'price' : 'prices'}
        </Btn>
        {rows.some(r => 'delivery_price' in (r.link.overrides || {})) && <Btn onClick={onUndo}>Undo the typed ones</Btn>}
      </>}>
      <p className="text-sm text-muted-foreground">Every item in the list as it is shown now, with any search or filter.</p>
      <Segmented value={mode} label="How" onChange={setMode} options={[{ value: 'pct', label: 'By a percentage' }, { value: 'set', label: 'To one price' }]} />
      {mode === 'pct' ? (
        <>
          <Field group label="From the price each has now">
            <div className="flex items-center gap-2 text-sm">
              <Segmented value={pct < 0 ? 'down' : 'up'} label="Up or down" onChange={v => setPct(p => Math.abs(p || 0) * (v === 'down' ? -1 : 1))}
                options={[{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }]} />
              <NumberBox value={Math.abs(pct ?? 0)} decimals={2} max={200} ariaLabel="Percent" className="w-20"
                onChange={v => setPct(p => (v == null ? null : (p < 0 ? -v : v)))} />%
            </div>
          </Field>
          <Field group label="Rounded">
            <div className="flex flex-wrap gap-2">
              <Segmented value={roundMode} label="Round" onChange={setRoundMode} options={[{ value: 'up', label: 'Up to' }, { value: 'nearest', label: 'To the nearest' }]} />
              <Segmented value={round} label="Rounded to" onChange={setRound} options={ROUND_OPTIONS} />
            </div>
          </Field>
          {sample && ok && <p className="text-sm">{sample.row.item_name}: {money(pricePence(sample.values.delivery_price))} becomes {money(preview(pricePence(sample.values.delivery_price)))}.</p>}
        </>
      ) : (
        <Field label="Delivery price, in pounds">
          <input value={amount} onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" className={cn(inputCls, 'w-32')} aria-label="Delivery price" />
        </Field>
      )}
      <p className="text-sm text-muted-foreground">These count as typed prices: they stay when the menu&apos;s price changes, until you undo them.</p>
    </Modal>
  )
}
