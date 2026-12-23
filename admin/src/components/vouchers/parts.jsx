// src/components/vouchers/parts.jsx
//
// Small building blocks of the Gift vouchers page (pages/Vouchers.jsx):
// a card with an accent header, a switch, a tick box, a whole-number box,
// the button styles and money in words. Touch first: 44 to 48 px targets.

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { moneyShort } from '@shared/vouchers.js'
import { Check as KitCheck, Chip, Note as KitNote, Section, Switch as KitSwitch, btnCls, inputCls } from '@/components/kit'

// The plain parts are the office kit's (components/kit): new code imports them from there.
export { Segmented } from '@/components/kit'
export const btn = btnCls('plain')
export const primaryBtn = btnCls('main')
export const textareaCls = cn(inputCls, 'h-auto py-2')
export const Card = ({ testId, ...props }) => <Section testid={testId} {...props} />
export const Switch = ({ testId, ...props }) => <KitSwitch testid={testId} {...props} />
export const Check = ({ testId, children, ...props }) => <KitCheck testid={testId} label={<span className="font-normal">{children}</span>} {...props} />
const TONE = { green: 'done', amber: 'due', muted: 'plain', blue: 'info' }
export const StatusChip = ({ tone = 'muted', testId, ...props }) => <Chip tone={TONE[tone]} testid={testId} {...props} />
export const Note = ({ tone = 'amber', testId, ...props }) => <KitNote tone={TONE[tone]} testid={testId} {...props} />

// The vouchers' one way to write an amount (shared/vouchers.js moneyShort()): £50, £1,500, £12.50.
export const pounds = moneyShort

/** A whole number between min and max, written in freely and settled when the box is left. */
export function IntInput({ value, onChange, min = 0, max, className, placeholder, ...rest }) {
  const [text, setText] = useState(null)
  const shown = text ?? (value == null ? '' : String(value))
  return (
    <input {...rest} type="text" inputMode="numeric" value={shown} placeholder={placeholder}
      onFocus={() => setText(value == null ? '' : String(value))}
      onChange={e => setText(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={() => {
        const n = text === '' || text == null ? min : Number(text)
        setText(null)
        onChange(Math.max(min, max != null ? Math.min(max, n) : n))
      }}
      className={cn(inputCls, 'w-auto tabular-nums', className)} />
  )
}
