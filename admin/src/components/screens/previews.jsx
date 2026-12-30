// src/components/screens/previews.jsx
//
// Previews on the Screens page (migration 167):
//   PlaylistPreview  the playlist's boards taking turns in a small box, each
//                    coming on with its transition (the player's own
//                    keyframes, transitionFrames()) and moving as on a
//                    screen (startBoardMotion()); each board for up to five
//                    seconds, so a long playlist can be seen quickly
//   WallPreview      a wall's board with the part each screen shows marked
// Both draw with shared/screenLayout.js, the renderer the screens run, as at
// a venue (28 Nov 2026): its sold out dishes and, for Store status blocks,
// its kit as the Tech board reads it (usePreviewTech()); a wall's own venue,
// a playlist's the venue whose screens show it (venuesShowing() in
// shared/screenLayout.js; a pick when there are several).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Play, Pause, SkipForward, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Pick } from '@/components/kit'
import {
  boardContext, renderBoardHtml, transitionFrames, startBoardMotion, wallRegion, TRANSITIONS, DEFAULT_TRANSITION_MS,
} from '@shared/screenLayout.js'
import { useScreenCss, useBoardFonts, useScreenData, BoardPreview, usePreviewTech, hasTechBlock, previewTechWords, useSeenAt } from './shared'

const PREVIEW_SECS = 5

/** Whole boards (with their layouts) by id. */
export function useFullDesigns(ids) {
  const api = useApi()
  const list = [...new Set((ids || []).filter(Boolean))].sort()
  return useQuery({
    queryKey: ['screen-designs-by-id', list.join(',')],
    queryFn: () => Promise.all(list.map(id => api.get(`/screens/designs/${id}`).catch(() => null))),
    enabled: list.length > 0,
    staleTime: 15_000,
  })
}

/**
 * shownAt: the venues whose screens show this playlist (venuesShowing());
 * onlyVenue: the company's one venue, for a playlist on no screen yet. The
 * preview shows the boards as at one of them (picked when several).
 */
export function PlaylistPreview({ items: lines, shownAt = [], onlyVenue = null, width = 360 }) {
  useScreenCss()
  // A venue's turn is drawn on its own playlist, not here.
  const items = useMemo(() => lines.filter(i => i.design_id), [lines])
  const { data: designs, isLoading } = useFullDesigns(items.map(i => i.design_id))
  const choices = shownAt.length ? shownAt : onlyVenue ? [onlyVenue] : []
  const [picked, setPicked] = useState('')
  const here = useSeenAt(choices)
  const venueId = choices.some(v => v.id === picked) ? picked
    : (here || choices[0])?.id || ''
  const venueName = choices.find(v => v.id === venueId)?.name
  const withTech = hasTechBlock(...(designs || []).filter(Boolean).map(d => d.layout))
  const tech = usePreviewTech(withTech ? venueId : '')
  const { data } = useScreenData({ venueId })
  const byId = useMemo(() => Object.fromEntries((designs || []).filter(Boolean).map(d => [d.id, d])), [designs])
  useBoardFonts(useMemo(() => (designs || []).filter(Boolean).map(d => d.layout || {}), [designs]))
  const boxRef = useRef(null)
  const lastStep = useRef(null)
  const lastHtml = useRef('')
  const lastBox = useRef('')
  const stepStart = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [step, setStep] = useState(0)
  const index = items.length ? step % items.length : 0
  const item = items[index]
  const first = byId[items[0]?.design_id]
  const boxW = width
  const boxH = Math.round(boxW * (first?.height || 1080) / (first?.width || 1920))

  // Draw the board for this step (with its transition when the step moved on).
  useEffect(() => {
    const box = boxRef.current
    const d = item && byId[item.design_id]
    if (!box || !d) return
    const moved = lastStep.current !== step
    const animate = lastStep.current !== null && moved
    lastStep.current = step
    const W = d.width, H = d.height
    const s = Math.min(boxW / W, boxH / H)
    let html
    try {
      html = renderBoardHtml(boardContext(d.layout || {}, { ...(data || {}), width: W, height: H, tech }))
    } catch { return }
    // The same board with new data (the kit read again) that looks the same,
    // in a box of the same size: leave it. A box of another size (another
    // board first in the list) places and scales the board again.
    const boxKey = boxW + 'x' + boxH
    if (!moved && html === lastHtml.current && boxKey === lastBox.current && box.children.length) return
    lastHtml.current = html
    lastBox.current = boxKey
    const layer = document.createElement('div')
    layer.style.cssText = `position:absolute;left:${(boxW - W * s) / 2}px;top:${(boxH - H * s) / 2}px;width:${W}px;height:${H}px;` +
      `transform:scale(${s});transform-origin:0 0;pointer-events:none`
    layer.innerHTML = html
    const olds = [...box.children]
    box.appendChild(layer)
    const board = layer.querySelector('.sl-board')
    const t = Date.now()
    // Drawn again for new data: its animations carry on from when the board came on.
    if (moved) stepStart.current = t
    startBoardMotion(board, { startMs: stepStart.current || t, nowMs: t })
    const frames = animate ? transitionFrames(item.transition || 'fade', W, H) : null
    const ms = Number(item.transition_ms ?? DEFAULT_TRANSITION_MS)
    if (frames && ms > 0 && board?.animate) {
      const opts = { duration: ms, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' }
      const a = board.animate(frames.in, opts)
      if (frames.out) for (const o of olds) o.querySelector('.sl-board')?.animate(frames.out, opts)
      const done = () => olds.forEach(o => o.remove())
      a.finished.then(done, done)
    } else {
      olds.forEach(o => o.remove())
    }
  }, [step, item, byId, data, tech, boxW, boxH])

  useEffect(() => {
    if (!playing || items.length < 2) return
    const secs = Math.min(PREVIEW_SECS, Math.max(1, Number(item?.duration_secs) || PREVIEW_SECS))
    const t = setTimeout(() => setStep(x => x + 1), secs * 1000)
    return () => clearTimeout(t)
  }, [playing, step, items.length, item?.duration_secs])

  const transitionLabel = TRANSITIONS.find(t => t.key === (item?.transition || 'fade'))?.label
  return (
    <div className="space-y-2" data-testid="playlist-preview">
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={() => setPlaying(p => !p)} disabled={items.length < 2}>{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />} {playing ? 'Pause' : 'Play'}</Btn>
        <Btn onClick={() => setStep(x => x + 1)} disabled={items.length < 2}><SkipForward className="w-4 h-4" /> Next board</Btn>
        {choices.length > 1 && (
          <label className="inline-flex items-center gap-2 text-sm">As at
            <Pick value={venueId} onChange={setPicked} label="Show the preview as at" data-testid="playlist-preview-venue" className="max-w-[180px]" options={choices.map(v => ({ value: v.id, label: v.name }))} />
          </label>
        )}
      </div>
      <div>
        <div ref={boxRef} className="relative overflow-hidden rounded-md bg-black" style={{ width: boxW, height: boxH }} aria-hidden>
          {isLoading && <div className="absolute inset-0 flex items-center justify-center text-white/60"><Loader2 className="w-4 h-4 animate-spin" /></div>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="playlist-preview-label">
        Board {index + 1} of {items.length}{byId[item?.design_id] ? `: ${byId[item.design_id].name}` : ''}
        {step > 0 && transitionLabel ? `, came on with ${transitionLabel.toLowerCase()}` : ''}.
        {' '}Each shows for up to {PREVIEW_SECS} seconds here. Screens keep the times you set.
      </p>
      <p className="text-xs text-muted-foreground" data-testid="playlist-preview-venue-note">
        {venueName
          ? 'As at ' + venueName + ', with its sold out dishes' + (withTech ? ' and, ' + previewTechWords(tech) : '') + '.'
          : 'Not on a screen yet' + (withTech ? ', so Store status parts show example kit, marked as such.' : '.')}
      </p>
    </div>
  )
}

/**
 * A wall's board with each screen's part marked, as at the wall's venue (its
 * sold out dishes and kit). labels: { 'col:row': 'S1 Counter left' }.
 */
export function WallPreview({ design, venueId = '', cols, rows, gap, labels = {}, width = 520 }) {
  const { data } = useScreenData({ venueId })
  const tech = usePreviewTech(hasTechBlock(design?.layout) ? venueId : '')
  if (!design) return null
  const W = design.width, H = design.height
  const s = width / W
  return (
    <div className="relative shrink-0" style={{ width, height: Math.round(H * s) }} data-testid="wall-preview">
      <BoardPreview design={design} data={data} tech={tech} width={width} />
      {Array.from({ length: rows }).flatMap((_, row) => Array.from({ length: cols }).map((__, col) => {
        const r = wallRegion(W, H, { cols, rows, col, row, gap })
        const label = labels[col + ':' + row]
        return (
          <div key={col + ':' + row} className="absolute flex items-start justify-start p-1"
            style={{ left: r.x * s, top: r.y * s, width: r.w * s, height: r.h * s, outline: '2px dashed rgba(255,196,0,0.9)', outlineOffset: -1 }}>
            <span className={cn('rounded px-1.5 py-0.5 text-xs font-medium', label ? 'bg-black/75 text-amber-300' : 'bg-black/50 text-white/70')}>
              {label || 'No screen'}
            </span>
          </div>
        )
      }))}
    </div>
  )
}
