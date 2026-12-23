// What the Test data page's parts are drawn with: two dates side by side, and
// a delete that waits for the word DELETE.

import { useEffect, useRef, useState } from 'react'
import { Btn, DateButton, ErrorNote, Field, Note, inputCls } from '@/components/kit'

/** The first and the last day. ids: test ids for the two. */
export function Days({ from, to, onFrom, onTo, min, max, ids = [] }) {
  return (
    <div className="flex flex-wrap gap-4">
      <Field group label="First day"><span data-testid={ids[0]}><DateButton value={from} min={min} max={max} label="First day" onChange={onFrom} /></span></Field>
      <Field group label="Last day"><span data-testid={ids[1]}><DateButton value={to} min={from} max={max} label="Last day" onChange={onTo} /></span></Field>
    </div>
  )
}

/**
 * A question that needs the word DELETE typed: what goes (children, counted
 * by the server first), the box, then the button that names it.
 * ready: the count is in and there is something to delete. none: it is in and
 * there is nothing, so nothing is asked. A new `key` asks for the word again
 * (what would go changed since it was typed).
 */
export function TypedAsk({ title, children, yes, ready, none, busy, error, onYes, onNo, testid }) {
  const [typed, setTyped] = useState('')
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const word = typed.trim() === 'DELETE'
  if (none) {
    return (
      <Note tone="info">
        <span className="flex flex-wrap items-center gap-3"><span className="flex-1 min-w-[14rem] space-y-1" data-testid={testid + '-count'}>{children}</span>
          <Btn className="text-foreground" onClick={onNo} data-testid={testid + '-cancel'}>Close</Btn></span>
      </Note>
    )
  }
  return (
    <form ref={box} aria-label={title} className="rounded-lg border border-red-300 bg-red-50 text-red-900 px-4 py-4 space-y-3"
      onSubmit={e => { e.preventDefault(); if (word && ready && !busy) onYes() }}>
      <p className="text-base font-bold">{title}</p>
      <div className="text-sm space-y-1" data-testid={testid + '-count'}>{children}</div>
      <Field label="Type DELETE to go on">
        <input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" className={inputCls + ' max-w-xs block text-foreground'} data-testid={testid + '-typed'} />
      </Field>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" kind="danger" busy={busy} disabled={!word || !ready} data-testid={testid + '-yes'}>{yes}</Btn>
        <Btn className="text-foreground" disabled={busy} onClick={onNo} data-testid={testid + '-cancel'}>Cancel</Btn>
      </div>
    </form>
  )
}
