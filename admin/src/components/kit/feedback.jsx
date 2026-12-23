// The kit's answers: did it work, are you sure, what went wrong.

import { useEffect, useRef, useState } from 'react'
import { Check as Tick, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn } from './button'
import { answersNow, errorText, FRESH_COPY_MS, saveState } from './rules'

export { errorText }

export function ErrorNote({ error }) {
  if (!error) return null
  return <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" role="alert">{errorText(error)}</p>
}

/** A line that needs reading. tone: due (amber), late (red), done (green), info (blue). */
export function Note({ tone = 'due', children, testid, className }) {
  const tones = {
    due: 'border-amber-200 bg-amber-50 text-amber-900',
    late: 'border-red-200 bg-red-50 text-red-800',
    done: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    info: 'border-sky-200 bg-sky-50 text-sky-900',
  }
  return <div className={cn('rounded-lg border px-3 py-2 text-sm', tones[tone] || tones.due, className)} data-testid={testid}>{children}</div>
}

/** A status: its colour and always its word. */
export function Chip({ tone = 'plain', children, testid, className }) {
  const tones = {
    done: 'bg-emerald-100 text-emerald-800',
    due: 'bg-amber-100 text-amber-900',
    late: 'bg-red-100 text-red-800',
    info: 'bg-sky-100 text-sky-900',
    plain: 'bg-muted text-muted-foreground',
  }
  return <span className={cn('inline-flex items-center text-xs font-medium rounded-full px-2.5 py-0.5 whitespace-nowrap', tones[tone] || tones.plain, className)} data-testid={testid}>{children}</span>
}

/** On a page's bar for someone who can look and not change: `perm` is usePermission()'s answer. The banner with the words is ReadOnlyNotice. */
export function ViewOnly({ perm, level = 'canManage' }) {
  if (!perm.loaded || perm[level]) return null
  return <Chip tone="info" testid="view-only">View only</Chip>
}

/**
 * A section's Save, and whether it worked, said where the person is looking.
 *
 *   mutation   the TanStack mutation it runs (isPending, isSuccess, error)
 *   dirty      whether this section holds something not saved. Given, leaving
 *              the page while it is true asks first (layout/leaveGuard.jsx)
 *   onSave     what the button does; with none it submits the form it is in
 *   mine       false when another section's Save ran the shared mutation last
 *   refused    why Save sent nothing (a box that needs putting right), said in
 *              place of Not saved yet
 *
 * "Saved" shows after a save until the next change.
 */
export function SaveRow({ dirty: holds, mutation, mine = true, onSave, label = 'Save', children, disabled, refused, testid }) {
  const dirty = holds ?? true
  useUnsavedWork(holds === true)
  const { isPending, isSuccess, error } = mutation
  // A change made after the save: "Saved" no longer says the truth.
  const [changedSince, setChangedSince] = useState(false)
  const was = useRef(dirty)
  useEffect(() => {
    if (dirty && !was.current) setChangedSince(true)
    was.current = dirty
  }, [dirty])
  useEffect(() => { if (isPending) setChangedSince(false) }, [isPending])
  // Still not the saved copy a while after it came back: something was typed while it was saving.
  useEffect(() => {
    if (!isSuccess || !dirty) return
    const t = setTimeout(() => setChangedSince(true), FRESH_COPY_MS)
    return () => clearTimeout(t)
  }, [isSuccess, dirty, isPending])
  const state = saveState({ dirty, isPending: isPending && mine, isSuccess: isSuccess && mine, failed: !!error && mine, changedSince })
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid={testid}>
      <Btn kind="main" type={onSave ? 'button' : 'submit'} busy={isPending && mine} disabled={disabled || !dirty || isPending} onClick={onSave}>{label}</Btn>
      {children}
      <span role="status" className="text-sm" data-state={state}>
        {state === 'failed' && <span className="text-red-700">Not saved. {errorText(error)}</span>}
        {state === 'unsaved' && (refused || <span className="text-amber-800">Not saved yet</span>)}
        {state === 'saved' && <span className="inline-flex items-center gap-1 text-emerald-700 font-medium"><Tick className="w-4 h-4" />Saved</span>}
      </span>
    </div>
  )
}

/**
 * A question in the page before something that can't be undone (design rule
 * 6): what will happen, then "Yes, ..." naming the act, then the way out.
 */
export function Ask({ title, text, yes, no = 'Cancel', onYes, onNo, busy, danger = true, error, className, testid }) {
  const box = useRef(null)
  const openedAt = useRef(Date.now())
  // It opens under the finger that asked: the second tap of a double tap doesn't answer it.
  const answer = fn => () => { if (answersNow(openedAt.current, Date.now())) fn() }
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return (
    <div ref={box} role="group" aria-label={title} data-testid={testid}
      className={cn('rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 space-y-2', className)}>
      <p className="text-sm font-semibold">{title}</p>
      {text && <p className="text-sm">{text}</p>}
      {error && <ErrorNote error={error} />}
      <div className="flex flex-wrap gap-2">
        <Btn kind={danger ? 'danger' : 'main'} className="h-12" busy={busy} onClick={answer(onYes)} data-testid={testid && testid + '-yes'}>{yes}</Btn>
        <Btn className="h-12 text-foreground" disabled={busy} onClick={answer(onNo)} data-testid={testid && testid + '-no'}>{no}</Btn>
      </div>
    </div>
  )
}

/**
 * Delete with an inline "Are you sure?" (design rule 6). `message` is said
 * beside the two buttons while asking; `text` puts a word on the button in
 * place of the bin (e.g. Remove, Switch off).
 */
export function ConfirmDelete({ onConfirm, label = 'Delete', confirmLabel = 'Yes, delete', disabled, big = false, message, text }) {
  const [asking, setAsking] = useState(false)
  const askedAt = useRef(0)
  // The second tap of a double tap on the bin answers nothing, as in Ask.
  const answer = fn => () => { if (answersNow(askedAt.current, Date.now())) fn() }
  // `big`: 48 px targets, for a page's own header (rows of a list keep 44 outside the office).
  const h = big ? 'h-12' : 'h-11 office:h-12'
  if (asking) {
    return (
      <span className={cn('inline-flex items-center gap-1', message && 'flex-wrap justify-end')}>
        {message && <span className="basis-full text-xs text-muted-foreground text-right pb-1">{message}</span>}
        <button type="button" onClick={answer(() => { setAsking(false); onConfirm() })} disabled={disabled}
          className={cn(h, 'px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation disabled:opacity-50')}>
          {confirmLabel}
        </button>
        <button type="button" onClick={answer(() => setAsking(false))}
          className={cn(h, 'px-3 rounded-lg border text-xs touch-manipulation hover:bg-muted')}>
          Cancel
        </button>
      </span>
    )
  }
  return (
    <button type="button" onClick={() => { askedAt.current = Date.now(); setAsking(true) }} disabled={disabled} aria-label={label} title={label}
      className={cn(h, 'shrink-0 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation disabled:opacity-50',
        text ? 'px-3 border text-xs font-medium' : cn('flex items-center justify-center', big ? 'w-12' : 'w-11 office:w-12'))}>
      {text || <Trash2 className="w-4 h-4" />}
    </button>
  )
}
