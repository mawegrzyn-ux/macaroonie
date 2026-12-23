// How the Timeline is drawn, from its own header (it was in the sidebar until
// the rail, docs/OFFICE_UI.md 5): a View menu of switches, with Refresh and
// Full screen at its foot. The choices are this browser's (contexts/TimelineSettingsContext.jsx);
// Settings has the same ones and the rest.

import { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { Btn, Chip, Switch } from '@/components/kit'
import { useWide } from '@/components/bookings/DayNav'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'

const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement)

function useFullScreen() {
  const [full, setFull] = useState(isFull)
  useEffect(() => {
    const changed = () => setFull(isFull())
    document.addEventListener('fullscreenchange', changed)
    document.addEventListener('webkitfullscreenchange', changed)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      document.removeEventListener('webkitfullscreenchange', changed)
    }
  }, [])
  const el = document.documentElement
  // An iPad's home screen app has neither: there is nothing to offer.
  const can = !!(el.requestFullscreen ?? el.webkitRequestFullscreen)
  const toggle = () => (isFull() ? (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
    : (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el))
  return { full, can, toggle }
}

export default function TimelineViewMenu({ onRefresh, refreshing }) {
  const s = useTimelineSettings()
  const { full, can, toggle } = useFullScreen()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const wide = useWide()
  useEffect(() => {
    if (!open) return undefined
    const beside = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false) } }
    document.addEventListener('pointerdown', beside)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', beside); document.removeEventListener('keydown', onKey) }
  }, [open])
  const rows = [
    { key: 'inactive', label: 'Hide guests who left or cancelled', checked: s.hideInactive, set: s.setHideInactive },
    { key: 'sections', label: 'Tables by section', checked: s.groupBySections, set: s.setGroupBySections },
    // On a narrow screen a booking opens over the grid whatever this says.
    ...(wide ? [{ key: 'panel', label: 'Booking beside the grid', checked: s.panelMode, set: s.setPanelMode }] : []),
    { key: 'detail', label: 'More on each booking', checked: s.tileMode === 'extensive', set: on => s.setTileMode(on ? 'extensive' : 'compact') },
    { key: 'manual', label: 'Manual: a drag moves no other booking', checked: s.manualMode, set: s.setManualMode },
  ]
  return (
    <div ref={box} className="relative flex items-center gap-1 shrink-0">
      {s.manualMode && <Chip tone="due" testid="tl-manual-on">Manual</Chip>}
      <Btn onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="tl-view"><SlidersHorizontal className="w-4 h-4" />View</Btn>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-background shadow-xl p-2" role="group" aria-label="How the Timeline is drawn" data-testid="tl-view-menu">
          {rows.map(r => (
            <div key={r.key} className="flex items-center gap-3 px-2 min-h-[56px]" data-testid={'tl-view-' + r.key}>
              <span className="flex-1 text-sm font-medium">{r.label}</span>
              <Switch checked={r.checked} onChange={r.set} label={r.label} />
            </div>
          ))}
          <div className="flex gap-2 border-t mt-2 pt-2">
            <Btn className="flex-1 px-2" onClick={onRefresh} disabled={refreshing} data-testid="tl-refresh"><RefreshCw className="w-4 h-4" /> Refresh</Btn>
            {can && <Btn className="flex-1 px-2" onClick={toggle} data-testid="tl-full">{full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />} {full ? 'Small screen' : 'Full screen'}</Btn>}
          </div>
        </div>
      )}
    </div>
  )
}
