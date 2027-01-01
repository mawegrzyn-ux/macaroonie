// A dish of a phone order with its options (docs/TEXT_MESSAGES.md 5). The dish is
// the online menu's, priced by the website's rules (shared/orderPricing.js), not
// the till's: its options have no No or Extra, and no seat, course or typed price.

import { useMemo, useState } from 'react'
import { AlertTriangle, Minus, Plus } from 'lucide-react'
import { optionPriceText, partOptions, priceLine } from '@shared/orderPricing.js'
import { askedChoices, resolveSteps, stepRule } from '@shared/combos.js'
import { choiceHint, stepLess, tapStep } from './ItemModal.jsx'
import { Modal, cx } from './ui.jsx'
import { money } from '../lib/phoneOrders.js'

/** The picks of a group after a tap on an option. */
function tapped(choice, picked, id) {
  if (choice.repeat) return picked.length >= choice.max ? picked : [...picked, id]
  if (picked.includes(id)) return picked.filter(x => x !== id)
  if (choice.max === 1) return [id]
  return picked.length >= choice.max ? picked : [...picked, id]
}
const less = (picked, id) => { const i = picked.lastIndexOf(id); return i < 0 ? picked : picked.filter((_, j) => j !== i) }

function Cell({ label, price, n, repeat, soldOut, onTap, onLess }) {
  return (
    <div className="relative">
      <button onClick={onTap} disabled={soldOut} aria-pressed={n > 0} data-testid="phone-option"
        className={cx('btn w-full justify-between text-left h-auto min-h-[56px] py-2', n > 0 && 'bg-brand text-white border-brand', soldOut && 'line-through text-muted')}>
        <span className="leading-tight">{repeat && n > 1 ? n + ' x ' : ''}{label}</span>
        {soldOut ? <span className="text-xs font-bold">Sold out</span> : price ? <span className="text-sm">{price}</span> : null}
      </button>
      {repeat && n > 0 && (
        <button onClick={onLess} aria-label={'One less ' + label} className="absolute -top-3 -right-3 w-12 h-12 flex items-center justify-center">
          <span className="w-9 h-9 rounded-full bg-white border-2 border-brand text-brand flex items-center justify-center shadow"><Minus size={16} /></span>
        </button>
      )}
    </div>
  )
}
const Cells = ({ children }) => <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>{children}</div>
const Title = ({ name, hint, short }) => <div className="flex items-baseline gap-2"><div className="font-bold">{name}</div><div className={cx('text-sm font-semibold', short ? 'text-bad' : 'text-muted')}>{hint}</div></div>

function Groups({ choices, value, onChange }) {
  return choices.map(c => {
    const picked = value?.[c.key] || []
    const set = next => next !== picked && onChange({ ...(value || {}), [c.key]: next })
    return (
      <div key={c.key} className="space-y-2">
        <Title name={c.name} hint={choiceHint(c) + (c.repeat ? ', tap again for more' : '')} short={picked.length < c.min} />
        <Cells>
          {c.options.map(o => (
            <Cell key={o.id} label={o.label} price={optionPriceText(c, o, money)} n={picked.filter(x => x === o.id).length} repeat={c.repeat}
              onTap={() => set(tapped(c, picked, o.id))} onLess={() => set(less(picked, o.id))} />
          ))}
        </Cells>
      </div>
    )
  })
}

function Steps({ item, picks, ctx, onChange }) {
  const { steps, picks: got } = resolveSteps(item, picks, ctx)
  return steps.filter(s => s.shown).map(({ step, choices, auto }) => {
    const mine = got[step.id] || []
    const set = next => next !== mine && onChange({ ...picks, [step.id]: next })
    const count = c => mine.filter(e => e.option_id === c.option_id && (e.item_id || null) === c.item_id).length
    return (
      <div key={step.id} className="space-y-2">
        <Title name={step.name} hint={auto ? 'Included' : stepRule(step)} short={mine.length < step.min} />
        {!auto && (
          <Cells>
            {choices.map(c => <Cell key={c.key} label={c.label} price={c.price_pence ? '+' + money(c.price_pence) : ''} n={count(c)} repeat={step.repeat} soldOut={c.sold_out} onTap={() => set(tapStep(step, mine, c))} onLess={() => set(stepLess(mine, c))} />)}
          </Cells>
        )}
        {mine.map((e, i) => {
          const c = choices.find(x => x.option_id === e.option_id && (x.item_id || null) === (e.item_id || null))
          const part = e.item_id && ctx.itemsById[e.item_id]
          const asked = part ? askedChoices(partOptions(item, part, c?.groups)) : []
          if (!asked.length) return auto && c ? <div key={i} className="text-sm text-muted">{c.label}</div> : null
          return (
            <div key={i} className="ml-4 pl-3 border-l-4 border-brand-soft space-y-3">
              <div className="text-sm font-semibold text-muted">{c?.label}</div>
              <Groups choices={asked} value={e.choices} onChange={v => set(mine.map((x, j) => (j === i ? { ...x, choices: v } : x)))} />
            </div>
          )
        })}
      </div>
    )
  })
}

/** Whether a tap can add the dish at once: nothing to choose. */
export const addsAtOnce = item => item.kind !== 'combo' && !(item.choices || []).length && !(item.min_qty > 1)

/** onAdd({ item_id, qty, choices, combo?, note }). line: the one being changed. */
export default function PhoneDish({ item, line = null, ctx, onAdd, onClose }) {
  const [sel, setSel] = useState({ choices: line?.choices || {}, combo: line?.combo || {} })
  const [qty, setQty] = useState(line?.qty || item.min_qty || 1)
  const [note, setNote] = useState(line?.note || '')
  const combo = item.kind === 'combo'
  const priced = useMemo(() => priceLine(item, sel, item.choices, ctx), [item, sel, ctx])
  return (
    <Modal title={item.name} onClose={onClose} wide footer={<>
      {!priced.ok && <div className="flex items-center gap-2 text-bad font-semibold mr-auto"><AlertTriangle size={18} />{priced.error}</div>}
      <div className="flex items-center gap-2 mr-auto">
        <button className="btn w-12 px-0" aria-label="One less" onClick={() => setQty(q => Math.max(1, q - 1))}><Minus size={18} /></button>
        <div className="w-10 text-center text-xl font-bold tabular-nums">{qty}</div>
        <button className="btn w-12 px-0" aria-label="One more" onClick={() => setQty(q => Math.min(99, q + 1))}><Plus size={18} /></button>
      </div>
      <button className="btn btn-primary min-w-[180px] h-14 text-lg" disabled={!priced.ok} data-testid="phone-dish-add"
        onClick={() => onAdd({ item_id: item.id, qty, choices: sel.choices, ...(combo ? { combo: resolveSteps(item, sel.combo, ctx).picks } : {}), note: note.trim() || null })}>
        {line ? 'Update' : 'Add'} {priced.ok ? money(priced.unit_pence * qty) : ''}
      </button>
    </>}>
      <div className="space-y-6">
        {item.description && <div className="text-sm text-muted">{item.description}</div>}
        <Groups choices={item.choices || []} value={sel.choices} onChange={choices => setSel(s => ({ ...s, choices }))} />
        {combo && <Steps item={item} picks={sel.combo} ctx={ctx} onChange={c => setSel(s => ({ ...s, combo: c }))} />}
        <label className="block"><span className="label">Note for the kitchen</span>
          <input className="input mt-1" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="e.g. sauce on the side" /></label>
      </div>
    </Modal>
  )
}
