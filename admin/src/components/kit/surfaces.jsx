// The kit's surfaces: how a page opens, a group of things, a pointer to
// another page, and a page with nothing on it yet.

import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { btnCls } from './button'

/**
 * How a page opens: its name, one sentence that reports what is going on
 * (`says`), and its tools on the right, the filled button last.
 */
export function PageHeader({ icon: Icon, title, says, children }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b shrink-0 min-h-[56px] bg-background office:border-b-0 office:min-h-[76px] office:px-6 office:pt-5">
      {Icon && <Icon className="w-4 h-4 text-muted-foreground shrink-0 office:hidden" />}
      {/* A minimum width so a row of buttons wraps before the title shrinks to a letter or two.
          A long name beside a venue picker on a phone takes a second line rather than being cut. */}
      <div className="flex-1 min-w-[6rem] office:min-w-[11rem]">
        <h1 className="font-semibold text-sm leading-tight line-clamp-2 break-words office:text-[1.625rem] office:font-extrabold office:tracking-tight"
          title={typeof title === 'string' ? title : undefined}>{title}</h1>
        {says && <p className="text-xs text-muted-foreground mt-1 office:text-sm">{says}</p>}
      </div>
      {children}
    </div>
  )
}

/** How a page that is all work opens (the Timeline, the cash-up week): its name and its tools in one row. */
export function WorkBar({ title, children, className }) {
  return (
    <div className={cn('flex items-center gap-2 px-4 min-h-[56px] py-1 border-b shrink-0 bg-background office:px-6 office:min-h-[64px]', className)}>
      <h1 className="shrink-0 mr-1 text-sm font-semibold office:text-[1.375rem] office:font-extrabold office:tracking-tight">{title}</h1>
      {children}
    </div>
  )
}

/** Things that belong together, under a heading: a tile in the office. */
export function Section({ title, hint, icon: Icon, actions, children, className, bodyClass, testid }) {
  return (
    <section className={cn('rounded-xl border bg-background overflow-hidden', className)} data-testid={testid}>
      {(title || actions) && (
        <div className="px-4 py-3 section-head flex flex-wrap items-center gap-x-3 gap-y-2">
          {Icon && <Icon className="w-4 h-4 shrink-0" />}
          <div className="min-w-0 flex-1 basis-[10rem]">
            <h2 className="text-sm font-semibold">{title}</h2>
            {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={cn('p-4 space-y-4', bodyClass)}>{children}</div>
    </section>
  )
}

/**
 * A pointer to another page. A link, not a button, so it works for View
 * users inside a page's disabled fieldset. With something typed on the page
 * and not saved it asks first, as the menu does (`onClick` in place of that).
 */
export function PageLink({ to, icon: Icon, title, children, label, onClick, testId }) {
  const leave = useShellLeave()
  return (
    <div className="rounded-xl border bg-background px-4 py-3 flex flex-wrap items-center gap-3" data-testid={testId}>
      {Icon && (
        <span className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5 text-muted-foreground" />
        </span>
      )}
      <div className="flex-1 min-w-[180px]">
        <p className="text-sm font-semibold">{title}</p>
        {children && <p className="text-xs text-muted-foreground mt-0.5">{children}</p>}
      </div>
      <Link to={to} onClick={onClick || leave.link(to)} className={btnCls('plain', 'h-12')}>{label} <ArrowRight className="w-4 h-4" /></Link>
    </div>
  )
}

/** Nothing here yet: what this is for, and the first step as `children` (a Btn). */
export function EmptyPage({ icon: Icon, title, text, children, testid }) {
  return (
    <div className="rounded-xl bg-muted px-6 py-10 flex flex-col items-center text-center gap-3" data-testid={testid}>
      {Icon && <Icon className="w-8 h-8 text-muted-foreground" />}
      <p className="text-lg font-semibold">{title}</p>
      {text && <p className="text-sm text-muted-foreground max-w-md">{text}</p>}
      {children && <div className="flex flex-wrap justify-center gap-2 pt-1">{children}</div>}
    </div>
  )
}
