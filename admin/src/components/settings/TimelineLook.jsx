// Settings, This device: how the Timeline looks and opens on this device
// (contexts/SettingsContext, TimelineSettingsContext). It is this browser's
// own, so it applies at once and nobody else sees it: there is no Save.

import { useState } from 'react'
import { useSettings, deriveBorderFromBg } from '@/contexts/SettingsContext'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'
import { Swatch } from '@/components/ColourPicker'
import { cn } from '@/lib/utils'
import { Btn, Field, Pick, Section, Segmented, Switch } from '@/components/kit'

const STATUSES = [
  ['unconfirmed', 'Not confirmed'], ['confirmed', 'Confirmed'], ['reconfirmed', 'Re-confirmed'], ['pending_payment', 'Waiting for payment'],
  ['arrived', 'Arrived'], ['seated', 'Seated'], ['checked_out', 'Left'], ['cancelled', 'Cancelled'], ['no_show', 'No show'],
]
const PALE = [
  ['#fca5a5', 'Red'], ['#fed7aa', 'Orange'], ['#fde68a', 'Amber'], ['#fef08a', 'Yellow'], ['#d9f99d', 'Lime'], ['#86efac', 'Green'],
  ['#99f6e4', 'Teal'], ['#a5f3fc', 'Cyan'], ['#bae6fd', 'Sky'], ['#bfdbfe', 'Blue'], ['#c7d2fe', 'Indigo'], ['#e9d5ff', 'Violet'],
]
const PAPERS = [['#ffffff', 'White'], ['#f8f9fa', 'Light grey'], ['#fdf6ec', 'Cream'], ['#eff6ff', 'Pale blue'], ['#f0fdf4', 'Pale mint'], ['#faf5ff', 'Pale lavender']]
const GREYS = [['#8c8c8c', 'Grey'], ['#a09080', 'Warm grey'], ['#8090a8', 'Blue grey'], ['#6b7280', 'Dark grey'], ['#b0b0b0', 'Light grey'], ['#707060', 'Olive grey']]
const LINES = [['#630812', 'Claret'], ['#1d4ed8', 'Blue'], ['#15803d', 'Green'], ['#7c3aed', 'Violet'], ['#b45309', 'Amber'], ['#0f172a', 'Ink']]

/** A few colours to tap, and the device's own picker for any other. */
function Colours({ value, onChange, of, label }) {
  const known = of.some(([hex]) => hex === value)
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={label}>
      {of.map(([hex, name]) => <Swatch key={hex} hex={hex} label={name} size="touch" active={value === hex} onClick={() => onChange(hex)} />)}
      {/* kit-ok: the device's own colour picker */}
      <input type="color" value={value} onChange={e => onChange(e.target.value)} aria-label={'Another colour for ' + label.toLowerCase()} title="Another colour"
        className={cn('w-12 h-12 border rounded-lg cursor-pointer touch-manipulation', !known && 'ring-2 ring-foreground')} />
    </div>
  )
}

function Row({ label, hint, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <div className="flex-1 basis-60"><p className="text-sm font-medium">{label}</p>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
      {children}
    </div>
  )
}

const hour = i => ({ value: i, label: String(i).padStart(2, '0') + ':00' })

export default function TimelineLook() {
  const s = useSettings(), t = useTimelineSettings()
  const [status, setStatus] = useState('confirmed')
  const colour = s.statusColours[status] ?? '#e5e7eb'
  return (
    <div className="space-y-6" data-testid="timeline-look">
      <p className="text-sm text-muted-foreground">These are this device&apos;s own. They apply at once, and nobody else sees them.</p>
      <Section title="How the Timeline opens">
        <Row label="Bookings are drawn"><Segmented value={t.tileMode} label="Bookings are drawn" onChange={t.setTileMode} options={[{ value: 'compact', label: 'Small' }, { value: 'extensive', label: 'With details' }]} /></Row>
        {t.tileMode === 'compact' && <Row label="How small"><Segmented value={t.compactFontSize} label="How small" onChange={t.setCompactFontSize} options={[{ value: 'sm', label: 'Smallest' }, { value: 'md', label: 'Middle' }, { value: 'lg', label: 'Largest' }]} /></Row>}
        <Row label="Hours shown">
          <span className="flex items-center gap-2 text-sm">
            <Pick value={t.timelineStart} label="First hour" onChange={v => t.setTimelineStart(Number(v))} options={Array.from({ length: 24 }, (_, i) => hour(i)).filter(o => o.value < t.timelineEnd)} />
            to
            <Pick value={t.timelineEnd} label="Last hour" onChange={v => t.setTimelineEnd(Number(v))} options={Array.from({ length: 24 }, (_, i) => hour(i + 1)).filter(o => o.value > t.timelineStart)} />
          </span>
        </Row>
        <Row label="Wide hours" hint="Half as wide again, for placing a booking to the minute."><Switch words checked={t.wideColumns} label="Wide hours" onChange={t.setWideColumns} /></Row>
        <Row label="A booking opens beside the Timeline" hint="Off: it opens over it."><Switch words checked={t.panelMode} label="A booking opens beside the Timeline" onChange={t.setPanelMode} /></Row>
        <Row label="Tables in their sections"><Switch words checked={t.groupBySections} label="Tables in their sections" onChange={t.setGroupBySections} /></Row>
        <Row label="Leave out cancelled and no show"><Switch words checked={t.hideInactive} label="Leave out cancelled and no show" onChange={t.setHideInactive} /></Row>
      </Section>
      <Section title="Colours of the bookings" hint="Tap a kind of booking, then its colour." actions={<Btn onClick={s.resetStatusColours}>Back to the usual ones</Btn>}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-label="Kinds of booking">
          {STATUSES.map(([key, label]) => {
            const bg = s.statusColours[key] ?? '#e5e7eb'
            return (
              // kit-ok: a booking as the Timeline draws it
              <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}
                className={cn('min-h-[48px] px-3 rounded-lg border-l-4 text-left text-sm font-medium text-black touch-manipulation', status === key && 'ring-2 ring-foreground')}
                style={{ background: bg, borderLeftColor: deriveBorderFromBg(bg) }}>{label}</button>
            )
          })}
        </div>
        <Field group label={STATUSES.find(([k]) => k === status)[1]}>
          <Colours value={colour} of={PALE} label={STATUSES.find(([k]) => k === status)[1]} onChange={hex => s.setStatusColour(status, hex)} />
        </Field>
      </Section>
      <Section title="Colours of the Timeline">
        <Field group label="Behind the bookings"><Colours value={s.timelineBg} of={PAPERS} label="Behind the bookings" onChange={s.setTimelineBg} /></Field>
        <Field group label="Closed hours"><Colours value={s.greyColour} of={GREYS} label="Closed hours" onChange={s.setGreyColour} /></Field>
        <Row label="Shade closed hours in the row of hours too"><Switch words checked={s.headerBgStrips} label="Shade closed hours in the row of hours too" onChange={s.setHeaderBgStrips} /></Row>
        <Row label="A line where the first sitting starts"><Switch words checked={s.showStartLine} label="A line where the first sitting starts" onChange={s.setShowStartLine} /></Row>
        {s.showStartLine && <Field group label="Its colour"><Colours value={s.startLineColour} of={LINES} label="Its colour" onChange={s.setStartLineColour} /></Field>}
      </Section>
    </div>
  )
}
