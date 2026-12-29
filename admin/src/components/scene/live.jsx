// The real screens the restaurant scene shows (docs/RESTAURANT_SCENE.md): a
// menu screen's board drawn by the renderer the screens themselves run
// (shared/screenLayout.js), and a kitchen screen as the kitchen app itself in
// a frame that can only watch. Both fill a box of their own size; the caller
// lays that box on a wall of the picture or shows it large.

import { useEffect, useMemo, useRef, useState } from 'react'
import { boardContext, itemsOnAt, localParts, playlistPosition, renderBoardHtml, startBoardMotion, wallRegion } from '@shared/screenLayout.js'
import { useScreenCss, useBoardFonts } from '@/components/screens/shared'

export const KITCHEN_SIZE = { w: 1280, h: 800 }

/** The board a screen shows now, and when the next one comes: as the player works it out. */
function boardNow(config, at) {
  if (!config) return null
  if (config.playlist) {
    const list = itemsOnAt(config.playlist.items, localParts(new Date(at), config.venue?.timezone)).filter(i => config.designs[i.design_id])
    const pos = playlistPosition(list, at)
    return pos ? { design: config.designs[list[pos.index].design_id], from: pos.startMs, until: list.length > 1 ? pos.endMs : at + 60_000 } : { design: null, until: at + 60_000 }
  }
  return { design: config.designs[config.design_id] || null, from: null, until: null }
}

export function useBoardNow(config) {
  const [at, setAt] = useState(() => Date.now())
  const now = useMemo(() => boardNow(config, at), [config, at])
  useEffect(() => {
    if (!now?.until) return undefined
    const t = setTimeout(() => setAt(Date.now()), Math.max(250, now.until - Date.now() + 60))
    return () => clearTimeout(t)
  }, [now])
  return now
}

/** What of a board its screen shows, as the player cuts it: all of it, or its own part when it is in a wall. { x, y, w, h } */
export const partOf = (config, design) => wallRegion(design?.width || 1920, design?.height || 1080, config?.wall)

/** What a menu screen shows of its board, at its full size (partOf()). */
export function Board({ config, orders, design, from }) {
  const box = useRef(null)
  useScreenCss()
  useBoardFonts(useMemo(() => (design ? [design.layout] : []), [design]))
  const html = useMemo(() => {
    if (!design) return ''
    try {
      return renderBoardHtml(boardContext(design.layout, {
        menus: config.menus, sold_out: config.sold_out, tags: config.tags, allergen_notice: config.allergen_notice,
        tz: config.venue?.timezone, width: design.width, height: design.height,
        orders: orders || { preparing: [], ready: [] }, tech: { hidden: true },
      }))
    } catch { return '' }
  }, [config, orders, design])
  useEffect(() => {
    const board = box.current?.querySelector('.sl-board')
    if (board) startBoardMotion(board, { startMs: from || Date.now(), nowMs: Date.now() })
  }, [html, from])
  const { x, y, w, h } = partOf(config, design)
  if (!design) return <div className="own-look bg-black" style={{ width: w, height: h }} />
  return (
    <div className="own-look bg-black overflow-hidden" style={{ width: w, height: h }}>
      <div ref={box} style={{ width: design.width, height: design.height, transform: x || y ? `translate(${-x}px, ${-y}px)` : undefined }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

/** A kitchen screen, the app itself, watched. */
export function KitchenScreen({ link, id, name }) {
  return <iframe title={name} src={link + '&full=' + encodeURIComponent(id)} tabIndex={-1} style={{ width: KITCHEN_SIZE.w, height: KITCHEN_SIZE.h, border: 0, display: 'block', background: '#000', pointerEvents: 'none' }} />
}
