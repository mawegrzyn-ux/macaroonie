// Moving and resizing a zone on a grid of cells by dragging it: the one way the
// designers do it (Till layouts, Customer displays). A zone takes a rectangle of
// cells { x, y, w, h }; a drag goes cell by cell and is saved on letting go.
//
//   const drag = useGridDrag({ cols, rows, cellW, cellH, canEdit, onSelect, onMove })
//   drag.at(zone)              the zone where it is now, the drag included
//   drag.start(e, zone, mode)  onPointerDown: 'move' (the zone) or 'size' (its corner)
//   drag.move, drag.end        onPointerMove; onPointerUp and onPointerCancel
//
// canTap(zone): a press that lets go in the same place is a tap on it (onTap(e, press)).

import { useRef, useState } from 'react'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function useGridDrag({ cols, rows, cellW, cellH, canEdit, onSelect, onMove, canTap = null, onTap = null }) {
  const drag = useRef(null)
  const [ghost, setGhost] = useState(null)
  const ghostRef = useRef(null)
  const setG = g => { ghostRef.current = g; setGhost(g) }
  const tap = useRef(null)

  const start = (e, z, mode) => {
    e.stopPropagation()
    tap.current = mode === 'move' && canTap?.(z) ? { x: e.clientX, y: e.clientY } : null
    onSelect(z.id)
    if (!canEdit) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { z, mode, sx: e.clientX, sy: e.clientY }
    setG({ id: z.id, x: z.x, y: z.y, w: z.w, h: z.h })
  }
  const move = e => {
    const d = drag.current
    if (!d || !cellW || !cellH) return
    const dx = Math.round((e.clientX - d.sx) / cellW)
    const dy = Math.round((e.clientY - d.sy) / cellH)
    if (d.mode === 'move') {
      setG({ id: d.z.id, w: d.z.w, h: d.z.h, x: clamp(d.z.x + dx, 0, cols - d.z.w), y: clamp(d.z.y + dy, 0, rows - d.z.h) })
    } else {
      setG({ id: d.z.id, x: d.z.x, y: d.z.y, w: clamp(d.z.w + dx, 1, cols - d.z.x), h: clamp(d.z.h + dy, 1, rows - d.z.y) })
    }
  }
  const end = e => {
    const d = drag.current
    const g = ghostRef.current
    const t = tap.current
    drag.current = null
    tap.current = null
    setG(null)
    if (t && e.type === 'pointerup' && Math.abs(e.clientX - t.x) < 8 && Math.abs(e.clientY - t.y) < 8 && onTap?.(e, t)) return
    if (d && g && (g.x !== d.z.x || g.y !== d.z.y || g.w !== d.z.w || g.h !== d.z.h)) onMove(d.z.id, { x: g.x, y: g.y, w: g.w, h: g.h })
  }
  const at = z => (ghost?.id === z.id ? { ...z, ...ghost } : z)
  return { ghost, at, start, move, end }
}
