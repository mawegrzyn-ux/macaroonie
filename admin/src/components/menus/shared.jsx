// Shared primitives for the menu manager (list/edit page + the
// standalone variant-groups / dietary-tags pages under it).

import { isValidElement, useEffect, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PICK_SCALE_MIN, PICK_SCALE_MAX } from '@shared/combos.js'
import { Btn as KitBtn, Field as KitField, Section, Segmented, inputCls, IconBtn } from '@/components/kit'
import { parsePrice } from './menuWords'

// The plain parts are the office kit's (components/kit): new code imports them from there.
export const Card = ({ description, action, ...props }) => <Section hint={description} actions={action} {...props} />
// A label round one plain box, so tapping its words goes into it; a group round
// anything else (a rich text editor has its own toolbar <select>).
export const Field = ({ children, ...props }) => (
  <KitField group={!(isValidElement(children) && [Input, TextArea, PriceInput].includes(children.type))} {...props}>{children}</KitField>
)
export const Input = ({ className, ...props }) => <input {...props} className={cn(inputCls, className)} />
export const TextArea = ({ className, ...props }) => <textarea {...props} className={cn(inputCls, 'h-auto py-2', className)} />
const KIND = { primary: 'main', secondary: 'plain', destructive: 'danger' }
export const Btn = ({ variant = 'primary', ...props }) => <KitBtn kind={KIND[variant] || 'plain'} {...props} />


export function formatPrice(pence) {
  if (pence == null || pence === '') return ''
  const n = Number(pence) / 100
  return `£${n.toFixed(2)}`
}

export { parsePrice } from './menuWords'

// Money input that doesn't fight the caret. Re-deriving a formatted
// string (e.g. `.toFixed(2)`) as the controlled `value` on every keystroke
// resets the DOM input's content mid-edit, which snaps the caret to the
// end — you can't backspace or type in the middle without it jumping.
// Instead this keeps its own raw text buffer while focused (no reformatting
// as you type) and reformats on blur; the pence go up as they are typed.
export function PriceInput({ pence, onChange, className, ...props }) {
  const [text, setText] = useState(pence == null ? '' : (pence / 100).toFixed(2))
  const focused = useRef(false)

  useEffect(() => {
    if (focused.current) return
    setText(pence == null ? '' : (pence / 100).toFixed(2))
  }, [pence])

  return (
    <Input
      {...props}
      inputMode="decimal"
      value={text}
      onFocus={(e) => { focused.current = true; props.onFocus?.(e) }}
      // It counts as it is typed, so Save and Publish never miss the last price (outstanding 757).
      onChange={(e) => { setText(e.target.value); const n = parsePrice(e.target.value); if (n !== pence) onChange(n) }}
      onBlur={(e) => {
        focused.current = false
        const parsed = parsePrice(e.target.value)
        setText(parsed == null ? '' : (parsed / 100).toFixed(2))
        if (parsed !== pence) onChange(parsed)
        props.onBlur?.(e)
      }}
      className={className}
    />
  )
}

/**
 * How big the picks' pictures are small in the corner of the dish's photo on
 * kiosks (an option group's kiosk_pick_scale, a combo step's pick_scale,
 * migration 205): a share of the photo's width, or Automatic (null). The
 * sketch beside it is the photo with one corner picture at that size.
 */
export function PickScale({ value, onChange, testid = 'pick-scale' }) {
  const auto = value == null
  const step = d => onChange(Math.min(PICK_SCALE_MAX, Math.max(PICK_SCALE_MIN, (value ?? 25) + d)))
  // Automatic is about a quarter of the photo's width for one picture.
  const shown = auto ? 24 : value
  return (
    <div className="space-y-1.5" data-testid={testid}>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Size in the corner">
        <span className="text-sm font-medium">Size in the corner</span>
        <Segmented value={auto} label="Size in the corner" onChange={a => onChange(a ? null : (value ?? 25))} options={[{ value: true, label: 'Automatic' }, { value: false, label: 'Set a size' }]} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-28 aspect-[4/3] rounded-md bg-muted border overflow-hidden shrink-0" aria-hidden="true" data-testid={testid + '-sketch'}>
          <span className="absolute bottom-[4%] right-[4%] rounded-full bg-primary/70 border-2 border-background" style={{ width: shown + '%', aspectRatio: '1 / 1' }} />
        </div>
        {auto
          ? <p className="flex-1 min-w-[10rem] text-sm text-muted-foreground">About a quarter of the photo, smaller when several share the corner.</p>
          : (
            <div className="flex-1 min-w-[12rem] flex items-center gap-1.5">
              <IconBtn icon={Minus} label="Smaller" onClick={() => step(-5)} disabled={value <= PICK_SCALE_MIN} />
              <input type="range" min={PICK_SCALE_MIN} max={PICK_SCALE_MAX} step={1} value={value}
                onChange={e => onChange(Number(e.target.value))} aria-label="Corner picture size, % of the photo's width"
                className="flex-1 min-w-0 h-11 touch-manipulation" data-testid={testid + '-range'} />
              <IconBtn icon={Plus} label="Bigger" onClick={() => step(5)} disabled={value >= PICK_SCALE_MAX} />
              <span className="text-sm tabular-nums w-[6.5rem] shrink-0" data-testid={testid + '-value'}>{value}% of the photo</span>
            </div>
          )}
      </div>
    </div>
  )
}
