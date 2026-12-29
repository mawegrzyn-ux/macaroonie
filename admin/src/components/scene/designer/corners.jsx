// Spots to move on a picture in the store designer, by finger, mouse or arrow
// keys: the four corners of a piece of it, or the two ends of a line. What is
// under the finger is shown larger beside it.
//
//   <Corners picture={canvas} points={[[x, y], ...]} onMove={next => ...} />
//     four points: a piece, anywhere (`square`: always an upright oblong), refused when it
//     is none (isPiece()). Two points: a line; four with `lines`: two of them, blue and green.

import { useEffect, useRef, useState } from 'react'
import { isPiece } from '@shared/scene/photo.js'

const AREA = ['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner']
const ENDS = ['First end of the blue line', 'Other end of the blue line', 'First end of the green line', 'Other end of the green line']
const LINES = ['#0b6bcb', '#17803a']
const within = (v, hi) => Math.max(0, Math.min(hi, v))

export function Corners({ picture, points, onMove, off, square = false, lines = false, label = 'Your photo', high = 44 }) {
  const box = useRef(null)
  const near = useRef(null)
  const [held, setHeld] = useState(null)
  const { width: W, height: H } = picture
  const area = points.length === 4 && !lines
  const names = area ? AREA : ENDS
  const show = useRef(null)
  useEffect(() => { show.current.getContext('2d').drawImage(picture, 0, 0) }, [picture])
  // What is under the finger, larger, in the corner away from it.
  useEffect(() => {
    if (held == null || !near.current) return
    const g = near.current.getContext('2d')
    const [x, y] = points[held]
    const r = Math.max(W, H) / 22
    g.fillStyle = '#555'
    g.fillRect(0, 0, 160, 160)
    g.drawImage(picture, x - r, y - r, r * 2, r * 2, 0, 0, 160, 160)
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(78, 78, 4, 4)
    g.strokeStyle = '#111'; g.lineWidth = 1; g.beginPath(); g.moveTo(80, 0); g.lineTo(80, 160); g.moveTo(0, 80); g.lineTo(160, 80); g.stroke()
  }, [held, points, picture, W, H])
  const put = (i, x, y) => {
    const to = [within(x, W), within(y, H)]
    // An upright one keeps its shape: the corners beside this one follow it.
    const next = points.map((c, k) => (k === i ? to : !area || !square || k === (i + 2) % 4 ? c : (k + i) % 4 === 1 ? [c[0], to[1]] : [to[0], c[1]]))
    if (!area || isPiece(next)) onMove(next)
  }
  const start = (i, e) => {
    if (off) return
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setHeld(i)
  }
  const move = (i, e) => {
    if (held !== i) return
    const b = box.current.getBoundingClientRect()
    put(i, (e.clientX - b.left) / b.width * W, (e.clientY - b.top) / b.height * H)
  }
  const key = (i, e) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!by || off) return
    e.preventDefault()
    const far = e.shiftKey ? 10 : 1
    put(i, points[i][0] + by[0] * far, points[i][1] + by[1] * far)
  }
  const pts = points.map(([x, y]) => `${x / W * 100},${y / H * 100}`)
  const away = held != null && points[held][0] < W / 2 ? 'right-2' : 'left-2'
  return (
    <div className="flex justify-center">
      <div ref={box} className="relative select-none" style={{ width: `min(100%, ${high * W / H}vh)` }} data-testid="photo-box">
        <canvas ref={show} width={W} height={H} className="block w-full rounded-lg outline outline-1 outline-border" aria-label={label} role="img" />
        <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {area && <path d={`M0,0H100V100H0Z M${pts.join('L')}Z`} fillRule="evenodd" fill="rgb(0 0 0 / 0.45)" />}
          {area ? <polygon points={pts.join(' ')} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            : LINES.slice(0, pts.length / 2).flatMap((c, k) => ['#fff', c].map((colour, n) => <polyline key={c + n} points={pts.slice(k * 2, k * 2 + 2).join(' ')} fill="none" stroke={colour} strokeWidth={n ? 3 : 7} vectorEffect="non-scaling-stroke" />))}
        </svg>
        {points.map(([x, y], i) => (
          // kit-ok: a spot to drag on the picture
          <button key={names[i]} type="button" aria-label={names[i]} disabled={off} onPointerDown={e => start(i, e)} onPointerMove={e => move(i, e)} onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)} onKeyDown={e => key(i, e)}
            className="absolute h-12 w-12 -translate-x-1/2 -translate-y-1/2 touch-none flex items-center justify-center rounded-full outline-none group" style={{ left: `${x / W * 100}%`, top: `${y / H * 100}%` }} data-testid={'photo-corner-' + i}>
            <span className="h-6 w-6 rounded-full border-[3px] border-white bg-black/50 shadow group-focus-visible:ring-4 group-focus-visible:ring-primary" />
          </button>
        ))}
        {held != null && <canvas ref={near} width={160} height={160} className={'absolute top-2 h-28 w-28 rounded-full border-4 border-white shadow-lg pointer-events-none ' + away} aria-hidden />}
      </div>
    </div>
  )
}
