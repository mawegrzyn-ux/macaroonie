// src/components/testing/parts.jsx
//
// Small parts the Tests tab's views share: the back link, a tag, and a
// suite's facts (what it is, its command, where it runs, what it needs, who
// can use it, and which database it wipes or writes to).

import { Link } from 'react-router-dom'
import { ChevronLeft, Database } from 'lucide-react'
import { cn } from '@/lib/utils'
import { RUNS, NEEDS } from './words'

export function BackLink({ to, children }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 min-h-[48px] text-sm font-medium touch-manipulation">
      <ChevronLeft className="w-4 h-4" /> {children}
    </Link>
  )
}

export function Tag({ tone, children }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
      tone === 'warn' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'bg-muted/40')}>
      {children}
    </span>
  )
}

export function SuiteFacts({ suite: s, children }) {
  const runs = s.runs || {}
  return (
    <section className="border rounded-xl overflow-hidden bg-background" data-testid="suite-facts">
      <div className="px-5 py-3 section-head">
        <h2 className="text-sm font-semibold">{s.name}</h2>
      </div>
      <dl className="px-5 py-4 grid grid-cols-1 md:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        {s.about && <><dt className="text-muted-foreground">What it is</dt><dd>{s.about}</dd></>}
        <dt className="text-muted-foreground">Where it runs</dt>
        <dd>
          {RUNS[runs.where] || 'Not set'}
          {runs.trigger && runs.trigger !== RUNS[runs.where] && <span className="text-muted-foreground">: {runs.trigger}</span>}
          {runs.workflow && <div className="font-mono text-xs break-all mt-0.5">{runs.workflow}{runs.job ? ', job ' + runs.job : ''}{runs.step ? ', step ' + runs.step : ''}</div>}
        </dd>
        {s.command && <><dt className="text-muted-foreground">Command</dt><dd className="font-mono text-xs break-all">{s.command}</dd></>}
        <dt className="text-muted-foreground">Needs</dt>
        <dd>{(s.needs || []).length ? s.needs.map(n => NEEDS[n] || n).join(', ') : 'Nothing'}</dd>
        {s.who && <><dt className="text-muted-foreground">Who can use it</dt><dd>{s.who}</dd></>}
        <dt className="text-muted-foreground">Its database</dt>
        <dd>
          {s.wipes?.database
            ? <span className="inline-flex items-start gap-1"><Database className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" /> Wipes: {s.wipes.database}</span>
            : s.writes ? <>Wipes nothing. Writes to {s.writes}</>
            : 'None: it wipes nothing'}
        </dd>
        {s.docs && <><dt className="text-muted-foreground">Written up in</dt><dd className="font-mono text-xs break-all">{s.docs}</dd></>}
        {children}
      </dl>
    </section>
  )
}
