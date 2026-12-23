// The Website page's parts as a quiet list beside the one that is open
// (components/website/settings.jsx), in their groups: the venue's, under its
// name, and the whole website's. Its first row is the overview.

import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { partGroups } from './websiteWords'

export const SIDE = 'w-[232px] shrink-0 overflow-y-auto pl-4 pr-2 pt-1 pb-10'

/** A row of the list, 48 px: the one open is marked. */
export function SideRow({ active, onClick, icon: Icon, className, testid, children, ...rest }) {
  return (
    // kit-ok: the whole row of a list is one tap target
    <button type="button" {...rest} onClick={onClick} aria-current={active ? 'page' : undefined} data-testid={testid}
      className={cn('w-full min-h-[48px] scroll-my-12 px-3 py-1.5 rounded-lg flex items-center gap-2 text-left text-sm touch-manipulation',
        active ? 'bg-accent font-semibold' : 'hover:bg-muted', className)}>
      <span className="flex-1 min-w-0 break-words">{children}</span>
      {Icon && <Icon className="w-4 h-4 shrink-0 text-muted-foreground" />}
    </button>
  )
}

export const SideTitle = ({ children }) => <h2 className="px-3 pt-4 pb-1 text-sm font-bold break-words">{children}</h2>

/** The website's other pages in the office. Asked about first while something isn't saved. */
export function OtherPages({ builder }) {
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const go = to => () => leave(() => navigate(to))
  return (
    <>
      <SideTitle>More</SideTitle>
      {builder
        ? <SideRow icon={ArrowRight} onClick={go('/website')} testid="website-settings-link">Website</SideRow>
        : <SideRow icon={ArrowRight} onClick={go('/website/builder')} testid="page-builder-link">Page builder</SideRow>}
      <SideRow icon={ArrowRight} onClick={go('/website/reservations-widget')} testid="reservations-widget-link">Booking widget</SideRow>
    </>
  )
}

export function PartsList({ active, venueName, several, onOpen }) {
  const list = useRef(null)
  // A part opened from elsewhere may be below the fold of the list, and the
  // rows above it move down once the venues are read.
  useEffect(() => { list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [active, venueName, several])
  return (
    <nav ref={list} className={SIDE} aria-label="Parts of the website" data-testid="website-parts">
      <SideRow active={!active} onClick={() => onOpen(null)} testid="website-part-overview">Overview</SideRow>
      {partGroups({ venueName, several }).map(g => (
        <div key={g.key}>
          <SideTitle>{g.label}</SideTitle>
          {g.parts.map(p => <SideRow key={p.key} active={active === p.key} onClick={() => onOpen(p.key)} testid={'website-part-' + p.key}>{p.label}</SideRow>)}
        </div>
      ))}
      <OtherPages />
    </nav>
  )
}
