// src/components/reports/shared.jsx
//
// Small pieces the Reports pages share: a report's addresses, its star, a
// refusal in words, a choice drawn as a button and a row that is one tap.

import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Loader2, Star } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { cn } from '@/lib/utils'

/**
 * Query retry rule for the report pages: a refusal (no access, no such
 * report) is the same the second time, so it shows at once; anything else
 * (the network, a busy server) gets the app's one more try.
 */
export const retryUnlessRefused = (count, error) => count < 1 && !(error?.status >= 400 && error?.status < 500)

/** A report's page. A starter's id has a colon in it ("starter:till_sales_by_day"). */
export const reportPath = id => '/reports/' + encodeURIComponent(id)

/** The builder open on a saved report. */
export const editPath = id => '/reports/' + encodeURIComponent(id) + '/edit'

/** The builder starting from a copy of a report (a starter, or one the person can't change). */
export const customisePath = id => '/reports/new?from=' + encodeURIComponent(id)

/** The API's reasons for a refusal: a list (a definition's problems) or one line. */
export function reasons(error) {
  if (!error) return []
  const list = error.body?.problems
  if (Array.isArray(list) && list.length) return list.map(String)
  return [error.message || 'That didn\'t work. Try again.']
}

/** A refusal as a red box: a title, then the reasons. `plain` leaves the box out, inside something that is one. */
export function Problems({ error, title, className, plain = false }) {
  const lines = reasons(error)
  if (!lines.length) return null
  return (
    <div className={cn('text-sm', !plain && 'rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-800', className)} role="alert" data-testid="report-problems">
      {title && <p className="font-semibold">{title}</p>}
      <ul className={cn(lines.length > 1 && 'list-disc pl-5', title && 'mt-1')}>
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </div>
  )
}

/** Star or unstar a report, shown at once and put right if the API says no (`onError` gets the reason). */
export function useStar(onError) {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, on }) => (on
      ? api.post('/reports/' + encodeURIComponent(id) + '/star', {})
      : api.delete('/reports/' + encodeURIComponent(id) + '/star')),
    onMutate: ({ id, on }) => {
      const flip = r => (r.id === id ? { ...r, starred: on } : r)
      qc.setQueryData(['reports'], d => (d ? { ...d, reports: d.reports.map(flip), starters: d.starters.map(flip) } : d))
      qc.setQueryData(['report', id], d => (d?.report ? { ...d, report: { ...d.report, starred: on } } : d))
    },
    onError: (e, { id }) => {
      onError?.(e)
      qc.invalidateQueries({ queryKey: ['reports'] })
      qc.invalidateQueries({ queryKey: ['report', id] })
    },
  })
}

// Taking a star off can bring the next report up under the finger: the second
// tap of a double tap is nobody's.
let lastStarred = 0

/** A report's star. `onError` gets the reason one wasn't kept, and null as the next is tried: the page says it. */
export function StarButton({ report, className, onError }) {
  const star = useStar(onError)
  const on = !!report.starred
  const tap = () => {
    if (!answersNow(lastStarred, Date.now())) return
    lastStarred = Date.now()
    onError?.(null)
    star.mutate({ id: report.id, on: !on })
  }
  return (
    <Btn kind="quiet" onClick={tap} data-testid="report-star" aria-pressed={on} title={on ? 'Starred' : 'Star it'}
      aria-label={(on ? 'Take the star off ' : 'Star ') + report.name} className={cn('h-12 w-12 px-0', className)}>
      <Star className={cn('w-5 h-5', on ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')} />
    </Btn>
  )
}

/** A choice that is picked, drawn as the kit's Segmented draws it: ink in the office, never the main button's colour. */
export const pickedCls = 'bg-primary text-primary-foreground border-primary hover:bg-primary office:bg-foreground office:text-background office:border-foreground office:hover:bg-foreground'

/** What a report is asked for, as a button: what it is about over what it is set to. Its tap opens the window to change it. */
export function ChoiceButton({ icon: Icon, label, words, ...rest }) {
  return (
    <Btn {...rest} aria-label={label + ': ' + words} className="h-auto min-h-[48px] max-w-full shrink justify-start px-3 py-1.5 text-left">
      <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
      <span className="min-w-0">
        <span className="block text-xs font-normal leading-tight text-muted-foreground">{label}</span>
        <span className="block leading-tight break-words">{words}</span>
      </span>
      <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
    </Btn>
  )
}

/** Rows that each do one thing, under a heading of their own. */
export function ActionList({ title, children, testid }) {
  return (
    <section data-testid={testid}>
      {title && <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>}
      <div className="rounded-xl border divide-y overflow-hidden">{children}</div>
    </section>
  )
}

/**
 * One of them: what it does and a line about it. `to` makes it a link. The
 * rows sit in a window that opens under the finger that asked for it, so the
 * second tap of a double tap does nothing.
 */
export function ActionRow({ icon: Icon, title, hint, to, busy = false, disabled, danger = false, onClick, ...rest }) {
  const shownAt = useRef(Date.now())
  const tap = e => { if (answersNow(shownAt.current, Date.now())) onClick?.(e); else e.preventDefault() }
  const cls = cn('w-full flex items-center gap-3 min-h-[56px] px-4 py-2 bg-background text-left touch-manipulation hover:bg-muted disabled:opacity-50', danger && 'text-red-700')
  const Mark = busy ? Loader2 : Icon
  const words = (
    <>
      <Mark className={cn('w-5 h-5 shrink-0', !danger && 'text-muted-foreground', busy && 'animate-spin')} />
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold break-words">{title}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      {!danger && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
    </>
  )
  if (to) return <Link {...rest} to={to} onClick={tap} className={cls}>{words}</Link>
  // kit-ok: the whole row is one tap target
  return <button type="button" {...rest} onClick={tap} disabled={disabled || busy} className={cls}>{words}</button>
}
