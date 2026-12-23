// editors/parts.jsx
//
// What the block settings are drawn with: the kit's fields, each with its
// label, in the shapes the editors use again and again. Every editor keeps
// the contract { data, onChange }: a part only says how a setting looks.
//
//   Line, Words, List, Choice, Tick, Num, Slide   one setting, its label above
//   ColourRow, PictureRow, FontRow, LinkRow       one setting with a picker of its own
//   Group                   settings that belong together, under a heading
//   Fold                    the same, closed until tapped: what is rarely needed
//   Rows                    a list to add to, drag into order and take from
//   ButtonRows              the buttons of a block (words, where they go, their look)
//   Off, Hint, Elsewhere    a note that the block isn't shown; a quiet line; a link to another page

import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Check, Field, IconBtn, Note, NumberBox, Pick, Segmented, SortableRows, inputCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { plainClick } from '@/components/layout/leaveRule'
import { ImageField } from '../pages/formParts'
import { FontChoice } from '../FontChoice'
import { LinkPicker } from '../LinkPicker'
import { ThemeColourPicker } from '../ThemeColourPicker'

/** A one-line box. Any other prop goes to the box (placeholder, maxLength). */
export function Line({ label, hint, error, value, onChange, testid, className, ...rest }) {
  return (
    <Field label={label} hint={hint} error={error}>
      <input {...rest} value={value ?? ''} onChange={e => onChange(e.target.value)} data-testid={testid} className={cn(inputCls, className)} />
    </Field>
  )
}

/** A box for a few lines of words. */
export function Words({ label, hint, value, onChange, rows = 3, testid, className, ...rest }) {
  return (
    <Field label={label} hint={hint}>
      <textarea {...rest} rows={rows} value={value ?? ''} onChange={e => onChange(e.target.value)} data-testid={testid}
        className={cn(inputCls, 'h-auto py-2.5 leading-snug', className)} />
    </Field>
  )
}

/** One of many, from the device's own list. options: [[value, words]]; the value comes back as text. */
export function List({ label, hint, error, value, onChange, options, testid, after }) {
  return (
    <div>
      <Field label={label} hint={hint} error={error}>
        <Pick value={value ?? ''} onChange={onChange} className="w-full" data-testid={testid}
          options={options.map(([v, words]) => ({ value: v, label: words }))} />
      </Field>
      {after}
    </div>
  )
}

/** One of a few, side by side. options: [[value, words]] or [[value, words, testid]]. */
export function Choice({ label, hint, value, onChange, options, testid }) {
  return (
    <Field group label={label} hint={hint}>
      <Segmented label={label} value={value} onChange={onChange} testid={testid}
        options={options.map(([v, words, id]) => ({ value: v, label: words, testid: id }))} />
    </Field>
  )
}

export const Tick = Check

/** A whole number, or nothing. */
export function Num({ label, hint, value, onChange, min = 0, max, placeholder, unit }) {
  return (
    <Field label={label} hint={hint}>
      <span className="flex items-center gap-2">
        <NumberBox value={value} onChange={onChange} min={min} max={max} placeholder={placeholder} ariaLabel={label} className="w-28" />
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </span>
    </Field>
  )
}

/** A size on a slider, with the size in figures beside it. */
export function Slide({ label, hint, value, onChange, min, max, step = 1, says }) {
  return (
    <Field label={label} hint={hint}>
      <span className="flex items-center gap-3">
        <input type="range" min={min} max={max} step={step} value={value} aria-label={label}
          onChange={e => onChange(Number(e.target.value))}
          className="flex-1 min-w-0 h-12 touch-manipulation accent-[hsl(var(--primary-ink,var(--primary)))]" />
        <span className="text-sm tabular-nums w-14 text-right">{says ?? value + ' px'}</span>
      </span>
    </Field>
  )
}

export function ColourRow({ label, hint, value, onChange, none = 'As usual', required = false, testid }) {
  return (
    <Field group label={label} hint={hint}>
      <div data-testid={testid}><ThemeColourPicker value={value} onChange={onChange} noneLabel={none} allowNone={!required} /></div>
    </Field>
  )
}

export function PictureRow({ label, hint, url, onChange, scope }) {
  return <Field group label={label} hint={hint}><ImageField url={url} onChange={onChange} scope={scope} /></Field>
}

export function FontRow({ label, hint, value, onChange, part, inherit }) {
  return <Field group label={label} hint={hint}><FontChoice label={label} value={value} onChange={onChange} part={part} inheritLabel={inherit} /></Field>
}

export function LinkRow({ label, hint, value, onChange, placeholder }) {
  return <Field group label={label} hint={hint}><LinkPicker label={label} value={value || ''} onChange={onChange} placeholder={placeholder} /></Field>
}

/** Settings that belong together. The first group of an editor needs no title. */
export function Group({ title, hint, children, testid }) {
  return (
    <section className="space-y-4 pt-5 first:pt-0" data-testid={testid}>
      {title && (
        <div>
          <h3 className="text-base font-extrabold">{title}</h3>
          {hint && <p className="text-sm text-muted-foreground mt-0.5">{hint}</p>}
        </div>
      )}
      {children}
    </section>
  )
}

const opened = new Set()

/**
 * What is rarely needed: its name and, closed, what it is set to. What was
 * opened stays open on the next block, so several can be set one after
 * another. `id` is the fold's own, the same on every block that has it.
 */
export function Fold({ id, title, says, children, testid }) {
  const [open, setOpen] = useState(() => opened.has(id))
  function toggle() {
    if (open) opened.delete(id); else opened.add(id)
    setOpen(!open)
  }
  return (
    <section className="rounded-xl bg-accent/60 mt-3" data-testid={testid || 'fold-' + id}>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" aria-expanded={open} onClick={toggle}
        className="w-full flex items-center gap-2 px-3 py-2 min-h-[56px] text-left rounded-xl touch-manipulation hover:bg-accent">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {says && !open && <span className="block text-sm text-muted-foreground">{says}</span>}
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </button>
      {open && <div className="px-3 pb-4 pt-1 space-y-4">{children}</div>}
    </section>
  )
}

/**
 * A list of things: each in a box of its own, dragged into order by its grip,
 * taken off with its bin, one more added underneath. They carry no ids, so a
 * row is known by its place. onChange(next) gets the whole list. `slim`: one
 * box a row, its bin beside it; else the bin is under what the row holds.
 */
export function Rows({ items, onChange, render, name, add, fresh, max = Infinity, empty, slim = false }) {
  const at = useRef(0)
  // The next row's bin slides under the finger: the second tap of a double tap takes nothing.
  function remove(i) {
    if (!answersNow(at.current, Date.now())) return
    at.current = Date.now()
    onChange(items.filter((_, j) => j !== i))
  }
  const patch = (i, next) => onChange(items.map((x, j) => (j === i ? next : x)))
  return (
    <div className="space-y-2">
      {items.length === 0 && empty && <Hint>{empty}</Hint>}
      {items.length > 0 && (
        <SortableRows items={items.map((x, i) => ({ id: 'row-' + i, x, i }))}
          onReorder={ids => onChange(ids.map(id => items[Number(id.slice(4))]))}
          renderItem={({ x, i }) => (i < items.length ? (
            <div className={slim ? 'flex items-center gap-1' : 'py-1 pr-1'}>
              <div className="flex-1 min-w-0 space-y-2">{render(items[i] ?? x, next => patch(i, next), i)}</div>
              {slim
                ? <IconBtn icon={Trash2} danger label={'Take off ' + name + ' ' + (i + 1)} onClick={() => remove(i)} />
                : <Btn kind="quiet" className="-ml-2 text-muted-foreground" aria-label={'Take off ' + name + ' ' + (i + 1)} onClick={() => remove(i)}><Trash2 className="w-4 h-4" /> Take it off</Btn>}
            </div>
          ) : null)} />
      )}
      {items.length < max
        ? <Btn busy={false} onClick={() => onChange([...items, typeof fresh === 'function' ? fresh() : fresh])}><Plus className="w-4 h-4" />{add}</Btn>
        : <Hint>{'That is as many as fit: ' + max + '.'}</Hint>}
    </div>
  )
}

/** A box in a row, where the label would only repeat the row: its words are its placeholder and its name. */
export function Box({ value, onChange, name, lines = 0, className, ...rest }) {
  const props = { ...rest, value: value ?? '', placeholder: rest.placeholder ?? name, 'aria-label': name, onChange: e => onChange(e.target.value) }
  return lines
    ? <textarea {...props} rows={lines} className={cn(inputCls, 'h-auto py-2.5 leading-snug', className)} />
    : <input {...props} className={cn(inputCls, className)} />
}

/** A block's buttons: [{ text, link, style }]. */
export function ButtonRows({ items, onChange, fresh, max }) {
  return (
    <Rows items={items} onChange={onChange} name="button" add="Add a button" fresh={fresh} max={max} empty="No buttons yet."
      render={(b, put) => (
        <>
          <Box name="Words on the button" value={b.text} onChange={v => put({ ...b, text: v })} />
          <LinkPicker value={b.link || ''} onChange={v => put({ ...b, link: v })} />
          <Pick label="How the button looks" value={b.style || 'primary'} onChange={v => put({ ...b, style: v })} className="w-full"
            options={[{ value: 'primary', label: 'Filled, stands out' }, { value: 'secondary', label: 'Outlined, quieter' }]} />
        </>
      )} />
  )
}

/** Guests don't see this block, and what to do about it. */
export function Off({ children, testid }) {
  return <Note tone="due" testid={testid}>{children}</Note>
}

export function Hint({ children, testid, className }) {
  return <p className={cn('text-sm text-muted-foreground', className)} data-testid={testid}>{children}</p>
}

/** The page that holds what this block shows. With changes not saved, it asks before it goes. */
export function Elsewhere({ to, children }) {
  const leave = useLeaveQuestion()
  const navigate = useNavigate()
  function go(e) {
    if (!plainClick(e)) return
    e.preventDefault()
    leave(() => navigate(to))
  }
  return (
    <Link to={to} onClick={go} className="inline-flex items-center gap-1.5 min-h-[48px] text-sm font-medium underline underline-offset-2 touch-manipulation">
      {children} <ArrowRight className="w-4 h-4" />
    </Link>
  )
}

const WEIGHTS = [['', 'As usual'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semi-bold'], ['700', 'Bold'], ['800', 'Extra bold']]
/** How heavy a heading's letters are; '' is the website's own. */
export function WeightRow({ label = 'How bold', value, onChange, only }) {
  return <List label={label} value={String(value || '')} onChange={onChange} options={only ? WEIGHTS.filter(([v]) => only.includes(v)) : WEIGHTS} />
}
