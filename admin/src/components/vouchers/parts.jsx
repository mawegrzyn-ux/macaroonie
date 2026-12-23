// The Gift vouchers page's own small parts; everything else is the office
// kit's (components/kit), and the page's words are voucherWords.js.

import { useState } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, Segmented, inputCls } from '@/components/kit'
import { PriceInput } from '@/components/menus/shared'
import { STATUS_WORDS } from '@shared/vouchers.js'
import { STATE_TONE, pounds } from './voucherWords'

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
/** A list whose rows open something. */
export const listCls = 'rounded-xl border bg-background divide-y overflow-hidden'
/** A row of one: the whole of it is one tap target. */
export const rowCls = 'w-full min-h-[64px] flex items-center gap-4 text-left px-4 py-3 hover:bg-muted touch-manipulation'
export const RowArrow = () => <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />

/** How a voucher stands: Active, On hold, Used... */
export const StateChip = ({ v, testid }) => <Chip tone={STATE_TONE[v.state]} testid={testid}>{STATUS_WORDS[v.state]}</Chip>

/** A whole number between min and max: said as it is typed while it is one, and settled when the box is left. */
export function IntInput({ value, onChange, min = 0, max, className, placeholder, ...rest }) {
  const [text, setText] = useState(null)
  const shown = text ?? (value == null ? '' : String(value))
  return (
    <input {...rest} type="text" inputMode="numeric" value={shown} placeholder={placeholder}
      onFocus={() => setText(value == null ? '' : String(value))}
      onChange={e => {
        const t = e.target.value.replace(/[^\d]/g, '')
        setText(t)
        if (t !== '' && Number(t) >= min && (max == null || Number(t) <= max)) onChange(Number(t))
      }}
      onBlur={() => {
        const n = text === '' || text == null ? min : Number(text)
        setText(null)
        onChange(Math.max(min, max != null ? Math.min(max, n) : n))
      }}
      className={cn(inputCls, 'w-28 tabular-nums', className)} />
  )
}

/** One of a design's amounts, or, where it allows it, one typed in. testid: the start of each choice's. */
export function AmountPick({ product, value, onChange, testid, otherTestid, otherLabel }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {product.amounts.length > 0 && (
        <Segmented value={value} onChange={onChange} label="Amount" options={product.amounts.map(a => ({ value: a, label: pounds(a), testid: testid + a }))} />
      )}
      {product.open && (
        <PriceInput pence={product.amounts.includes(value) ? null : value} onChange={onChange}
          placeholder={(product.amounts.length ? 'Or ' : '') + pounds(product.open.min) + ' to ' + pounds(product.open.max)}
          className={cn(inputCls, 'w-48')} aria-label={otherLabel} data-testid={otherTestid} />
      )}
    </div>
  )
}

/**
 * A button that asks before it does it: what will happen, then "Yes, ...".
 * The question takes no answer in its first moments, so a double tap on the
 * button never says yes.
 */
export function AskFirst({ asking, onAsk, onYes, onBack, ready = true, busy, label, icon: Icon, question, yes, danger = false, testId }) {
  if (!asking) {
    return <Btn kind={danger ? 'danger' : 'main'} onClick={onAsk} disabled={!ready || busy} data-testid={testId}>{Icon && <Icon className="w-4 h-4" />} {label}</Btn>
  }
  return <div data-testid={testId + '-ask'}><Ask title={question} yes={yes} no="Back" onYes={onYes} onNo={onBack} busy={busy} danger={danger} testid={testId} /></div>
}
