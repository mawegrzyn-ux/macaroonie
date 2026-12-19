// src/components/testing/runParts.jsx
//
// Parts the Tools, Runs and run views share: a status as a word with its
// colour and icon, a link out to GitHub, and the notice that says whether
// runs are being recorded at all (no key, an error, GitHub's rate limit).

import { Link } from 'react-router-dom'
import { CircleCheck, CircleX, CircleDashed, CircleSlash, Clock, Loader2, ExternalLink, CircleAlert, Hourglass } from 'lucide-react'
import { cn } from '@/lib/utils'
import { STATUS } from './runWords'
import { ago, clock, RESULT } from './words'

const TONES = {
  pass: 'border-green-300 bg-green-50 text-green-800',
  fail: 'border-red-300 bg-red-50 text-red-800',
  run: 'border-blue-300 bg-blue-50 text-blue-800',
  wait: 'border-amber-300 bg-amber-50 text-amber-900',
  off: 'border-slate-300 bg-slate-50 text-slate-700',
}
const ICONS = {
  queued: Clock, waiting: Hourglass, running: Loader2, passed: CircleCheck, failed: CircleX,
  cancelled: CircleSlash, timed_out: CircleX, skipped: CircleDashed, could_not_start: CircleX,
}

/** A status as a word in its colour: never the colour alone. */
export function StatusBadge({ status, stuck = false, size = 'md', testid }) {
  const s = STATUS[status] || { word: status || 'Unknown', tone: 'off' }
  const Icon = ICONS[status] || CircleDashed
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid={testid} data-status={status}>
      <span className={cn('inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs', TONES[s.tone])}>
        <Icon className={cn('w-3.5 h-3.5', status === 'running' && 'animate-spin')} aria-hidden="true" />
        {s.word}
      </span>
      {stuck && (
        <span className={cn('inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap px-2 py-0.5 text-xs', TONES.wait)}>
          <CircleAlert className="w-3.5 h-3.5" aria-hidden="true" /> Looks stuck
        </span>
      )}
    </span>
  )
}

const RESULT_ICONS = {
  passed: CircleCheck, failed: CircleX, skipped: CircleDashed, todo: CircleDashed, not_run: CircleSlash, incomplete: CircleAlert, no_result: CircleDashed,
}

/** A test's or file's last result as a word in its colour, with its icon. */
export function ResultBadge({ status, testid }) {
  const s = RESULT[status] || { word: 'No result', tone: 'off' }
  const Icon = RESULT_ICONS[status] || CircleDashed
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap px-2 py-0.5 text-xs', TONES[s.tone])}
      data-testid={testid} data-result={status || 'none'}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {s.word}
    </span>
  )
}

/** A failure's error: its first lines, as plain text. */
export function ErrorText({ text }) {
  if (!text) return null
  return <pre className="mt-1 max-h-48 overflow-auto rounded-md border border-red-200 bg-red-50/60 p-2 text-xs leading-relaxed whitespace-pre-wrap break-words font-mono text-red-900">{text}</pre>
}

/** A link to a GitHub page, opened in a new tab. */
export function GitHubLink({ href, children, className, testid }) {
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-testid={testid}
      className={cn('inline-flex items-center gap-1 min-h-[48px] text-sm font-medium text-primary underline-offset-2 hover:underline touch-manipulation', className)}>
      {children} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="sr-only">(opens GitHub in a new tab)</span>
    </a>
  )
}

/**
 * Whether runs are being recorded: with no key nothing is (and why), the
 * last poll's error, GitHub's rate limit; else when GitHub was last asked.
 */
export function WatchNotice({ watch, compact = false }) {
  if (!watch) return null
  if (!watch.key_saved) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-900 flex flex-wrap items-center gap-3" role="status" data-testid="watch-no-key">
        <CircleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
        <p className="flex-1 min-w-[240px]">
          Nothing is being recorded: no GitHub key is saved. Runs are read from GitHub with a read-only key that a platform admin saves on the Settings tab.
        </p>
        <Link to="/testing/settings" className="min-h-[48px] px-4 rounded-md border border-amber-400 bg-background text-sm font-medium inline-flex items-center touch-manipulation">
          Go to Settings
        </Link>
      </div>
    )
  }
  const backedOff = watch.backoff_until && new Date(watch.backoff_until) > new Date()
  if (backedOff || watch.poll_error) {
    return (
      <div className="rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-800 flex items-start gap-3" role="alert" data-testid="watch-error">
        <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          {backedOff && <p>GitHub&apos;s rate limit was reached: runs are read again after {clock(watch.backoff_until)}.</p>}
          {watch.poll_error && <p>The last read from GitHub failed{watch.poll_error_at ? ' ' + ago(watch.poll_error_at) : ''}: {watch.poll_error}</p>}
          {watch.polled_at && <p className="text-red-700/80">Last read {ago(watch.polled_at)}.</p>}
        </div>
      </div>
    )
  }
  if (compact) return null
  return (
    <p className="text-xs text-muted-foreground" data-testid="watch-ok">
      {watch.polled_at ? 'Read from GitHub ' + ago(watch.polled_at) + ', every 30 seconds.' : 'Waiting for the first read from GitHub (every 30 seconds).'}
      {watch.watching_since ? ' Mail about changes counts runs from ' + clock(watch.watching_since) + '.' : ''}
    </p>
  )
}
