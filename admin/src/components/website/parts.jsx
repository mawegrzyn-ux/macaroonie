// What the Website page's parts share: one Save each, over what is on screen.
//
//   usePart()     what was typed, and its save. What is typed stays when a
//                 fresh copy comes in or a save is on its way (settleDraft()
//                 in partsWords.js); another venue starts afresh
//   SavePart      the Save, in sight at the foot of the part. View only: none
//   OnOff         a switch with its words, waiting for that Save
//   PageBuilderLink, OfficeLink   a way to another page, which asks first
//                 while something isn't saved

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { ArrowRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Btn, SaveRow, Switch, btnCls } from '@/components/kit'
import { draftDirty, settleDraft } from './partsWords'

// The same for a record not read yet.
export const NONE = {}

/**
 *   saved   what is kept, as this part holds it: the same object until it
 *           changes (useMemo)
 *   id      whose it is (the venue): another one starts afresh
 *   send    (value, id) => the request
 *   done    (reply, id) => what to refresh, also for a venue no longer open
 */
export function usePart({ id = '', saved, send, done }) {
  const [draft, setDraft] = useState({ id, saved, value: saved, base: saved })
  // Another venue, or a fresh copy of this one: settled before it is drawn.
  if (draft.id !== id) setDraft({ id, saved, value: saved, base: saved })
  else if (draft.saved !== saved) setDraft({ id, saved, ...settleDraft(draft, saved) })
  const { value, base } = draft

  const set = useCallback(patch => setDraft(d => ({ ...d, value: { ...d.value, ...(typeof patch === 'function' ? patch(d.value) : patch) } })), [])
  const reset = useCallback(() => setDraft(d => ({ ...d, value: d.base })), [])
  const save = useMutation({
    mutationFn: v => send(v.value, v.id).catch(e => { throw Object.assign(new Error(refusalText(e)), { status: e?.status }) }),
    // What was sent is what is kept: anything typed since is still not saved.
    onSuccess: (reply, v) => {
      setDraft(d => (d.id === v.id ? { ...d, base: v.value } : d))
      return done?.(reply, v.id)
    },
  })
  const { isError, reset: forget } = save
  // "Not saved" and why goes as soon as something is changed, "Saved" with the venue.
  useEffect(() => { if (isError) forget() }, [value])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { forget() }, [id, forget])
  return { value, set, reset, dirty: draftDirty({ value, base }), save, send: () => save.mutate({ id, value }) }
}

/** `refused`: why this can't be saved yet, in words. */
export function SavePart({ part, refused, label = 'Save changes', loose = false, disabled, testid }) {
  const { canManage } = usePermission('website')
  if (!canManage) return null
  // `dirty` is exact here, so something typed while it was saving is never called Saved.
  const mutation = { ...part.save, isSuccess: part.save.isSuccess && !part.dirty }
  return (
    <div className={cn(!loose && 'sticky -bottom-10 z-10 bg-page border-t py-3')}>
      <SaveRow dirty={part.dirty} mutation={mutation} onSave={part.send} label={label} testid={testid}
        disabled={disabled || !!refused} refused={refused && <span className="text-red-700">{refused}</span>}>
        {part.dirty && !part.save.isPending && <Btn kind="quiet" onClick={part.reset}>Undo my changes</Btn>}
      </SaveRow>
    </div>
  )
}

export function OnOff({ title, hint, ...rest }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        {hint && <p className="text-sm text-muted-foreground mt-0.5">{hint}</p>}
      </div>
      <Switch label={title} words {...rest} />
    </div>
  )
}

/** A link to another page of the office, drawn as a button. A link, so it works for View only too. */
export function OfficeLink({ to, children, className, testid }) {
  const leave = useShellLeave()
  return (
    <Link to={to} onClick={leave.link(to)} className={btnCls('plain', className)} data-testid={testid}>
      {children} <ArrowRight className="w-4 h-4" />
    </Link>
  )
}

/** Where guests see what a part holds: the page it takes a block on. */
export function OnPages({ children, to = '/website/builder' }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="flex-1 basis-64 text-sm text-muted-foreground">{children}</p>
      <OfficeLink to={to}>Page builder</OfficeLink>
    </div>
  )
}

export const Loading = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
