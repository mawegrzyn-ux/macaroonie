// What the Platform page's cards are drawn with. A key is a plain row: what
// is saved (never the key, only its last four characters), a box for a new
// one, Check, Remove. Each area's card brings its own words and calls.

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, ErrorNote, Field, Note, Section, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

/** What a key's check or save came to. notice: { tone: done | due | late, text }. */
export function Notice({ notice, testid }) {
  return notice ? <div role="status"><Note tone={notice.tone} testid={testid}>{notice.text}</Note></div> : null
}
/** The answer of a check: { ok, message, warning }. */
export const checkNotice = res => (!res.ok ? { tone: 'late', text: res.message } : res.warning ? { tone: 'due', text: res.warning } : { tone: 'done', text: 'The key works.' })
export const failed = err => ({ tone: 'late', text: err?.body?.error || err?.message || String(err) })

/**
 * One key (or one link) and what can be done with it.
 *   children  what is saved now, in words
 *   box       { id, label, help, placeholder, type, button, busyButton }
 *   save      a mutation run with what was typed; the box empties when it is kept
 *   check     a mutation that tries the saved key, its button in `checkLabel` (left out: no button)
 *   remove    a mutation with { button, title, text, yes } in `removing` (left out: no button)
 *   notice    what the last of them came to, set by the card with onNotice
 */
export function KeyTile({ title, hint, loading, error, children, box, save, check, checkLabel, remove, removing, notice, onNotice, noticeTestid, testid }) {
  const [typed, setTyped] = useState('')
  const [asking, setAsking] = useState(false)
  const value = typed.trim()
  // A key typed and not saved is asked about before the page is left.
  useUnsavedWork(!!value)
  const send = e => {
    e.preventDefault()
    if (!value || save.isPending) return
    onNotice(null)
    save.mutate(value, { onSuccess: () => setTyped(t => (t.trim() === value ? '' : t)) })
  }
  return (
    <Section title={title} hint={hint} testid={testid}>
      <ErrorNote error={error} />
      {loading ? <Spinner /> : children}
      <form autoComplete="off" onSubmit={send} className="space-y-2">
        <Field label={box.label} hint={box.help}>
          <input id={box.id} type={box.type || 'password'} autoComplete="new-password" spellCheck={false} value={typed} placeholder={box.placeholder}
            onChange={e => { setTyped(e.target.value); if (notice) onNotice(null) }} className={cn(inputCls, 'font-mono')} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Btn type="submit" kind={value ? 'main' : 'plain'} busy={save.isPending} disabled={!value}>{save.isPending ? box.busyButton || 'Checking' : box.button || 'Check and save'}</Btn>
          {check && <Btn busy={check.isPending} onClick={() => { onNotice(null); check.mutate() }}>{checkLabel}</Btn>}
          {remove && !asking && <Btn onClick={() => { onNotice(null); setAsking(true) }}>{removing.button}</Btn>}
        </div>
      </form>
      <Notice notice={notice} testid={noticeTestid} />
      {remove && asking && (
        <Ask title={removing.title} text={removing.text} yes={removing.yes} busy={remove.isPending}
          onYes={() => remove.mutate(undefined, { onSuccess: () => setAsking(false) })} onNo={() => setAsking(false)} testid={testid && testid + '-remove'} />
      )}
    </Section>
  )
}
