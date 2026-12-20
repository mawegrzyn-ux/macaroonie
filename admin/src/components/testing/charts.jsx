// src/components/testing/charts.jsx
//
// The Testing page's small charts' parts, shared by the Trends tab and a
// test's history (FileView, TestHistory.jsx): the colours, and a chart with a
// slot per value whose words show in a tooltip for the slot a pointer, a
// finger or the arrow keys pick. They follow the dataviz rules: every figure
// is also text beside the chart, and a tooltip only adds to it.

import { useRef, useState } from 'react'

// Validated together (dataviz validate_palette.js, light): blue for passed
// and for bars, the status red for failed; the meter's track is a lighter
// step of the same blue; the background line is grey.
export const C = { pass: '#257de0', fail: '#dc3c3d', track: '#cce3fd', line: '#9a9a9a', grid: '#e7e7e7' }

/**
 * A small chart with a slot per value: the pointer (or a finger) over a
 * slot, or the arrow keys once it has focus, show that slot's words in a
 * tooltip. The chart is an image named by `label`; the words are in its row.
 * `onChoose` hears the slot a tap, a click or an arrow key picks, so a view
 * can keep it (a test's history opens that run), and `current` is the slot
 * it keeps: the keys start from it.
 */
export function Slots({ n, width, height, label, describe, children, testid, onChoose, current = null }) {
  const [at, setAt] = useState(null)
  const ref = useRef(null)
  const slotOf = e => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !n) return null
    return Math.min(n - 1, Math.max(0, Math.floor((e.clientX - r.left) / (r.width / n))))
  }
  const pick = e => setAt(slotOf(e))
  const choose = e => {
    const i = slotOf(e)
    setAt(i)
    if (i != null) onChoose?.(i)
  }
  const key = e => {
    let next
    const from = at ?? current
    if (e.key === 'ArrowRight') next = from == null ? n - 1 : Math.min(n - 1, from + 1)
    else if (e.key === 'ArrowLeft') next = from == null ? n - 1 : Math.max(0, from - 1)
    else if (e.key === 'Escape') next = null
    else return
    e.preventDefault()
    setAt(next)
    if (next != null) onChoose?.(next)
  }
  const x = at == null ? 0 : (at + 0.5) * (width / n)
  const shift = x < 70 ? '0' : x > width - 70 ? '-100%' : '-50%'
  return (
    <div className="relative inline-block align-middle">
      <svg ref={ref} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} tabIndex={0} data-testid={testid}
        onPointerMove={pick} onPointerDown={choose} onPointerLeave={() => setAt(null)}
        onFocus={() => setAt(a => a ?? current ?? n - 1)} onBlur={() => setAt(null)} onKeyDown={key}
        className="block rounded touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {children(at)}
      </svg>
      {at != null && (
        <div role="tooltip" className="absolute bottom-full mb-1.5 z-10 pointer-events-none whitespace-nowrap rounded-md border bg-background px-2 py-1 text-xs shadow-md"
          style={{ left: x, transform: `translateX(${shift})` }}>
          {describe(at)}
        </div>
      )}
    </div>
  )
}

