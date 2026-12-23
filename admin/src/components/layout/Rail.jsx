// The office's rail (docs/OFFICE_UI.md 5.1): the group's menu as big labelled
// keys down the left, in the group's colour or dark. A key opens a panel of
// its section's pages, each with what it is for; More has the sections that
// don't fit, and the person's key what is theirs. The menu itself is the
// group's (GET /api/me nav_tree), arranged in the Navigation designer.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import { ArrowLeft, ChevronRight, ExternalLink, LayoutGrid, LifeBuoy, LogOut, Repeat } from 'lucide-react'
import { cn } from '@/lib/utils'
import { privacyHref, deleteAccountHref } from '@/lib/hosts'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { Chip } from '@/components/kit'
import { SECTIONS } from '@shared/nav/index.js'
import { navDescription, exactRoutes } from '@shared/navSearch.js'
import { resolveIcon } from './icons'
import { initials, keysThatFit, linkAt, railSections, rowsOf, sectionIcon } from './railRule.js'

const KEY = 'w-[84px] min-h-[62px] shrink-0 rounded-2xl flex flex-col items-center justify-center gap-1 px-0.5 py-1.5 text-[13px] leading-[1.1] font-bold text-center touch-manipulation rail-key'

function Key({ icon: Icon, label, on, held, refTo, ...rest }) {
  return (
    <button type="button" ref={refTo} {...rest}
      className={cn(KEY, on ? 'bg-[var(--rail-on)] text-[var(--rail-on-words)]'
        : cn('text-[var(--rail-quiet)] hover:bg-[var(--rail-hover)] hover:text-[var(--rail-words)]', held && 'bg-[var(--rail-hover)] text-[var(--rail-words)]'))}>
      <Icon className="w-6 h-6 shrink-0" strokeWidth={2} />
      <span className="line-clamp-3 break-words max-w-full">{label}</span>
    </button>
  )
}

// One page of a section, with the pages the menu puts under it.
function PageRow({ node, exact, depth = 0 }) {
  const leave = useShellLeave()
  const Icon = resolveIcon(node.icon)
  const about = navDescription(node)
  return (
    <>
      <NavLink to={node.route} end={!!node.children?.length || exact.has(node.route)} onClick={leave.link(node.route)}
        data-testid="rail-page" data-route={node.route}
        className={({ isActive }) => cn('flex items-start gap-3 rounded-xl px-3 py-2.5 min-h-[56px] touch-manipulation',
          isActive ? 'bg-foreground text-background' : 'hover:bg-accent')}
        style={depth ? { marginLeft: depth * 20 } : undefined}>
        <Icon className="w-5 h-5 mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-base font-bold leading-tight">{node.label}</span>
          {about && <span className="block text-[13px] leading-snug mt-0.5 opacity-75 line-clamp-3" title={about}>{about}</span>}
        </span>
      </NavLink>
      {(node.children || []).filter(c => c.kind !== 'section' && c.route).map(c => <PageRow key={c.id || c.route} node={c} exact={exact} depth={depth + 1} />)}
    </>
  )
}

function Panel({ title, about, onBack, onClose, children }) {
  const box = useRef(null)
  // Focus goes in as it opens; Escape and a tap beside it close it (Rail).
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [title])
  // The page you are on is in view.
  useEffect(() => { box.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [title])
  return (
    <div className="fixed inset-0 z-30 left-[96px] max-[700px]:left-[76px] bg-black/30" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} data-testid="rail-scrim">
      {/* The keyboard going on past its last page closes it: what is behind is dimmed. */}
      <div ref={box} tabIndex={-1} role="dialog" aria-label={title} data-testid="rail-panel"
        onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !e.relatedTarget.closest('[data-testid="rail"]')) onClose(false) }}
        className="h-full w-[400px] max-w-full bg-background shadow-2xl flex flex-col outline-none">
        <div className="shrink-0 flex items-center gap-2 px-5 pt-5 pb-3">
          {onBack && (
            <button type="button" onClick={onBack} aria-label="Back to More" className="w-12 h-12 -ml-3 flex items-center justify-center rounded-xl hover:bg-accent touch-manipulation">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-[1.375rem] font-extrabold leading-tight tracking-tight">{title}</h2>
            {about && <p className="text-[13px] text-muted-foreground mt-0.5">{about}</p>}
          </div>
        </div>
        <nav aria-label={title} className="flex-1 overflow-y-auto px-3 pb-4 space-y-0.5">{children}</nav>
      </div>
    </div>
  )
}

const rowCls = 'w-full flex items-center gap-3 rounded-xl px-3 min-h-[56px] text-base font-bold text-left hover:bg-accent touch-manipulation'

/**
 * me: GET /api/me. extra: sections that aren't in the group's menu (the
 * platform's). onSwitch: opens the restaurant switcher, when there is one to
 * switch to.
 */
export default function Rail({ me, extra = [], user, onSwitch, onSignOut }) {
  const { pathname, search } = useLocation()
  const leave = useShellLeave()
  const tree = [...(me?.nav_tree ?? []), ...extra]
  const sections = railSections(tree)
  const exact = exactRoutes(tree)
  const here = linkAt(sections, pathname)

  // The keys that fit; the rest are under More.
  const rail = useRef(null)
  const [height, setHeight] = useState(800)
  useLayoutEffect(() => {
    const el = rail.current
    const measure = () => setHeight(el.clientHeight)
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const fit = keysThatFit(height, sections.length)
  const keys = sections.slice(0, fit)
  const rest = sections.slice(fit)

  // open: a section's id, 'more' or 'me'. from: 'more' when it was opened there.
  const [open, setOpen] = useState(null)
  const opener = useRef(null)
  const show = (what, from = null) => e => { if (!from) opener.current = e.currentTarget; setOpen(o => (o?.what === what && !from ? null : { what, from })) }
  const close = (back = true) => { setOpen(null); if (back) opener.current?.focus?.({ preventScroll: true }) }
  // Going somewhere closes it.
  useEffect(() => { setOpen(null) }, [pathname, search])
  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const section = sections.find(s => s.id === open?.what)
  const inRest = rest.some(s => s.id === here?.section.id)
  const group = me?.current_tenant?.name || 'Macaroonie'
  const name = me?.full_name || user?.name || me?.email || ''
  const role = me?.effective_role?.label

  // A section of one page goes straight there.
  const goKey = s => (s.links.length === 1
    ? (
      <NavLink key={s.id} to={s.links[0].route} end={exact.has(s.links[0].route)} onClick={leave.link(s.links[0].route)} data-testid="rail-key" data-section={s.label}
        className={({ isActive }) => cn(KEY, isActive ? 'bg-[var(--rail-on)] text-[var(--rail-on-words)]' : 'text-[var(--rail-quiet)] hover:bg-[var(--rail-hover)] hover:text-[var(--rail-words)]')}>
        <KeyIcon s={s} /><span className="line-clamp-3 break-words max-w-full">{s.label}</span>
      </NavLink>
    ) : (
      <Key key={s.id} icon={resolveIcon(sectionIcon(s, SECTIONS))} label={s.label} on={here?.section.id === s.id} held={open?.what === s.id}
        aria-current={here?.section.id === s.id ? 'true' : undefined}
        onClick={show(s.id)} aria-expanded={open?.what === s.id} aria-haspopup="dialog" data-testid="rail-key" data-section={s.label} />
    ))

  return (
    <>
      <aside ref={rail} aria-label="Menu" data-testid="rail"
        className="relative z-40 w-[96px] max-[700px]:w-[76px] shrink-0 h-full bg-[var(--rail)] text-[var(--rail-words)] flex flex-col items-center gap-1 pt-3 pb-2 touch:max-[700px]:pb-[4.5rem] overflow-hidden">
        <Link to="/" onClick={leave.link('/')} title={group + ': Home'} aria-label={group + ': Home'} data-testid="rail-home"
          className="w-12 h-12 mb-1.5 shrink-0 rounded-2xl bg-[var(--rail-words)] text-[var(--rail)] flex items-center justify-center font-extrabold text-lg touch-manipulation rail-key">
          {initials(group)}
        </Link>
        {keys.map(goKey)}
        {rest.length > 0 && (
          <Key icon={LayoutGrid} label="More" on={inRest} aria-current={inRest ? 'true' : undefined} held={open?.what === 'more' || open?.from === 'more'} onClick={show('more')}
            aria-expanded={open?.what === 'more'} aria-haspopup="dialog" data-testid="rail-more" />
        )}
        <span className="flex-1" />
        <button type="button" onClick={show('me')} aria-expanded={open?.what === 'me'} aria-haspopup="dialog" data-testid="rail-me"
          aria-label={'You: ' + name} title={name}
          className={cn(KEY, 'min-h-[56px]', open?.what === 'me' && 'bg-[var(--rail-hover)]')}>
          <span className="w-10 h-10 rounded-full bg-[var(--rail-hover)] flex items-center justify-center text-sm font-bold">{initials(name)}</span>
        </button>
      </aside>

      {open && section && (
        <Panel title={section.label} about={navDescription(section.node)} onClose={close} onBack={open.from ? () => setOpen({ what: 'more', from: null }) : null}>
          {rowsOf(section.node).map(n => <PageRow key={n.id || n.route} node={n} exact={exact} />)}
        </Panel>
      )}
      {open?.what === 'more' && (
        <Panel title="More" onClose={close}>
          {rest.map(s => {
            const Icon = resolveIcon(sectionIcon(s, SECTIONS))
            return s.links.length === 1 ? <PageRow key={s.id} node={s.links[0]} exact={exact} /> : (
              <button key={s.id} type="button" onClick={show(s.id, 'more')} className={cn(rowCls, 'items-start py-2.5')} data-testid="rail-more-section" data-section={s.label}>
                <Icon className="w-5 h-5 mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block leading-tight">{s.label}</span>
                  <span className="block text-[13px] font-normal leading-snug mt-0.5 text-muted-foreground">{navDescription(s.node)}</span>
                </span>
                <ChevronRight className="w-5 h-5 mt-0.5 shrink-0 text-muted-foreground" />
              </button>
            )
          })}
        </Panel>
      )}
      {open?.what === 'me' && (
        <Panel title={name || 'You'} onClose={close}>
          <div className="px-3 pb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{group}</span>{role && <Chip>{role}</Chip>}
          </div>
          {sections.some(s => s.links.some(l => l.route === '/help')) && (
          <NavLink to="/help" onClick={leave.link('/help')} className={rowCls}><LifeBuoy className="w-5 h-5" />Help</NavLink>
          )}
          {onSwitch && <button type="button" onClick={() => { close(); onSwitch() }} className={rowCls} data-testid="rail-switch"><Repeat className="w-5 h-5" />Switch restaurant</button>}
          <a href={privacyHref()} target="_blank" rel="noopener noreferrer" className={rowCls} data-testid="shell-privacy-link"><ExternalLink className="w-5 h-5" />Privacy policy</a>
          <a href={deleteAccountHref()} target="_blank" rel="noopener noreferrer" className={rowCls} data-testid="shell-delete-account-link"><ExternalLink className="w-5 h-5" />Delete your account</a>
          <button type="button" onClick={onSignOut} className={rowCls} data-testid="rail-sign-out"><LogOut className="w-5 h-5" />Sign out</button>
        </Panel>
      )}
    </>
  )
}

function KeyIcon({ s }) {
  const Icon = resolveIcon(sectionIcon(s, SECTIONS))
  return <Icon className="w-6 h-6 shrink-0" strokeWidth={2} />
}
