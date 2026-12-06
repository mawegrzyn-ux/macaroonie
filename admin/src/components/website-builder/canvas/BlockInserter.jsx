// canvas/BlockInserter.jsx
//
// The thin "+" zone that appears between blocks (and at the top/bottom
// of the page). Hovering reveals a button; clicking opens a popover
// listing all available block types grouped by category.
//
// The popover is anchored to the inserter and closes on outside click.
// Its search starts empty each time it opens (the query lives in the
// popover, which is only mounted while open), ranks what it finds by the
// block's name first (rankBlocks), adds the top match on Enter, and opens
// above its button when there is no room below.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Plus, X, Search } from 'lucide-react'
import { BLOCKS, BLOCK_CATEGORIES } from '../blockRegistry'

// What the page being edited can use, provided by PageBuilder:
//   hidden    block keys left out of the picker (e.g. menu_pdfs while the
//             location's PDF menus are switched off)
//   pdfMenus  { venueId, on } for the PDF menus block's preview
export const BlockAvailabilityContext = createContext({ hidden: [], pdfMenus: null })
export const useBlockAvailability = () => useContext(BlockAvailabilityContext)

// nested: inside a column or tab, where Columns / Tabs can't go.
// The blocks a picker offers: never one the page can't use (hidden), and
// no Columns or Tabs inside a column or tab (containers never nest).
export function offeredBlocks(hidden, nested) {
  return BLOCKS.filter(b => !(nested && b.isContainer) && !(hidden || []).includes(b.key))
}

// Search: an exact name first, then names that start with the words typed,
// then a word in the name, then anywhere in the name, then the description.
// "columns" finds Columns before Footer (whose description mentions them).
export function rankBlocks(blocks, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return blocks
  const score = b => {
    const name = b.label.toLowerCase()
    if (name === q) return 0
    if (name.startsWith(q)) return 1
    if (name.split(/[^a-z0-9]+/).some(w => w.startsWith(q))) return 2
    if (name.includes(q)) return 3
    if ((b.description || '').toLowerCase().includes(q)) return 4
    return -1
  }
  return blocks
    .map((b, i) => ({ b, s: score(b), i }))
    .filter(x => x.s >= 0)
    .sort((x, y) => x.s - y.s || x.i - y.i)
    .map(x => x.b)
}

export function BlockInserter({ onPick, mode = 'between', label, nested = false }) {
  const { hidden } = useBlockAvailability()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e) {
      if (!wrapRef.current?.contains(e.target)) setOpen(false)
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pickable = offeredBlocks(hidden, nested)

  // The "always-visible" mode (used when canvas is empty) renders a bigger, dashed CTA.
  if (mode === 'empty') {
    return (
      <div ref={wrapRef} style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          style={{
            width: '100%',
            border: '2px dashed #cbd5e1',
            borderRadius: 12,
            padding: '32px 24px',
            background: 'rgba(255,255,255,0.6)',
            color: '#475569',
            fontSize: 14, fontWeight: 500,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            cursor: 'pointer',
          }}
        >
          <Plus size={16} /> {label || 'Add your first block'}
        </button>
        {open && <Popover onClose={() => setOpen(false)} onPick={(k) => { onPick(k); setOpen(false) }}
          blocks={pickable} />}
      </div>
    )
  }

  return (
    <div
      ref={wrapRef}
      className="pcf-inserter"
      style={{ position: 'relative', height: 24, margin: '0 0' }}
    >
      <div className="pcf-inserter-line" />
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title="Add block"
        aria-label="Add block"
        className="pcf-inserter-btn"
        style={{
          position: 'absolute',
          left: '50%', top: '50%',
          transform: 'translate(-50%, -50%)',
          width: 28, height: 28,
          borderRadius: '50%',
          background: '#630812', color: '#fff',
          border: 'none', cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
          opacity: open ? 1 : 0,
          transition: 'opacity .12s',
          zIndex: 22,
        }}
      >
        <Plus size={16} />
      </button>
      {open && <Popover onClose={() => setOpen(false)} onPick={(k) => { onPick(k); setOpen(false) }}
        blocks={pickable} />}
      <style>{`
        .pcf-inserter:hover .pcf-inserter-btn { opacity: 1; }
        .pcf-inserter:hover .pcf-inserter-line { opacity: 1; }
        /* A 48 px target round the 28 px circle, and on a touch screen
           (no hover) the "+" always shows. */
        .pcf-inserter-btn::before { content: ''; position: absolute; inset: -10px; border-radius: 50%; }
        @media (hover: none) { .pcf-inserter .pcf-inserter-btn { opacity: 1 !important; } }
        .pcf-inserter-line {
          position: absolute; left: 0; right: 0; top: 50%;
          height: 2px;
          background: #630812;
          opacity: 0;
          transition: opacity .12s;
          pointer-events: none;
        }
      `}</style>
    </div>
  )
}

// The picker itself. blocks: what it offers (offeredBlocks()). It is
// placed below its button, or above when the screen has more room there,
// and scrolled into view; its height fits the room it has.
export function Popover({ onClose, onPick, blocks }) {
  const [query, setQuery] = useState('')
  const [place, setPlace] = useState({ above: false, maxHeight: 480 })
  const boxRef = useRef(null)
  const ranked = rankBlocks(blocks, query)
  const searching = query.trim() !== ''

  useLayoutEffect(() => {
    const anchor = boxRef.current?.parentElement
    if (!anchor) return
    const r = anchor.getBoundingClientRect()
    // The room in the builder's scrolling panel as well as the window: a
    // picker opened upwards past the panel's top can't be scrolled to.
    let top = 0, bottom = window.innerHeight
    for (let el = anchor.parentElement; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY
      if (oy === 'auto' || oy === 'scroll') {
        const pr = el.getBoundingClientRect()
        top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom)
        break
      }
    }
    const below = bottom - r.bottom - 16
    const above = r.top - top - 16
    const up = below < 320 && above > below
    setPlace({ above: up, maxHeight: Math.max(220, Math.min(480, up ? above : below)) })
  }, [])
  useEffect(() => {
    boxRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [place.above])

  function onKeyDown(e) {
    // Enter adds the best match only while searching: on an empty box the
    // first block would be whatever happens to be listed first.
    if (e.key === 'Enter' && searching && ranked.length) {
      e.preventDefault()
      onPick(ranked[0].key)
    }
  }

  const tile = (b, first) => {
    const Icon = b.icon
    return (
      <button
        key={b.key} type="button" onClick={() => onPick(b.key)}
        className="touch-manipulation"
        style={{
          textAlign: 'left',
          display: 'flex', alignItems: 'flex-start', gap: 8,
          padding: '8px 10px', minHeight: 48,
          background: first ? '#f3f4f6' : 'transparent',
          border: '1px solid ' + (first ? '#e5e7eb' : 'transparent'),
          borderRadius: 6,
          cursor: 'pointer',
        }}
      >
        {Icon && <Icon size={16} style={{ color: '#630812', marginTop: 2, flexShrink: 0 }} />}
        <div style={{ minWidth: 0 }}>
          <p style={{ fontSize: 13, fontWeight: 600, margin: 0, color: '#111827' }}>{b.label}</p>
          <p style={{ fontSize: 11, margin: '2px 0 0', color: '#6b7280', lineHeight: 1.35 }}>{b.description}</p>
        </div>
      </button>
    )
  }

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label="Add a block"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: '50%',
        top: place.above ? 'auto' : 'calc(100% + 8px)',
        bottom: place.above ? 'calc(100% + 8px)' : 'auto',
        transform: 'translateX(-50%)',
        width: 'min(540px, 90vw)',
        maxHeight: place.maxHeight,
        background: '#fff',
        border: '1px solid #e5e7eb',
        borderRadius: 10,
        boxShadow: '0 12px 32px rgba(0,0,0,0.14)',
        zIndex: 100,
        display: 'flex', flexDirection: 'column',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        color: '#111827',
      }}
    >
      <div style={{
        padding: '4px 4px 4px 10px', borderBottom: '1px solid #e5e7eb',
        display: 'flex', alignItems: 'center', gap: 6,
      }}>
        <Search size={14} style={{ color: '#9ca3af' }} aria-hidden="true" />
        <input
          type="text" placeholder="Search blocks…" autoFocus
          aria-label="Search blocks"
          value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
          style={{
            flex: 1, border: 'none', outline: 'none',
            fontSize: 13, padding: '4px 0', minHeight: 40,
          }}
        />
        <span aria-live="polite" style={{ fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap' }}>
          {searching && ranked.length > 0 ? 'Press Enter to add ' + ranked[0].label : ''}
        </span>
        <button type="button" onClick={onClose} aria-label="Close the block list" title="Close the block list"
          className="touch-manipulation"
          style={{ border: 'none', background: 'transparent', color: '#6b7280', cursor: 'pointer', width: 48, height: 48, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <X size={16} />
        </button>
      </div>
      <div style={{ overflowY: 'auto', padding: 10 }}>
        {searching ? (
          // Searching: one list, best match first (and added by Enter).
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {ranked.map((b, i) => tile(b, i === 0))}
          </div>
        ) : BLOCK_CATEGORIES.map(cat => {
          const inCat = blocks.filter(b => b.category === cat.key)
          if (!inCat.length) return null
          return (
            <div key={cat.key} style={{ marginBottom: 12 }}>
              <p style={{
                fontSize: 10, textTransform: 'uppercase', fontWeight: 700,
                letterSpacing: '0.06em', color: '#6b7280', margin: '4px 6px 6px',
              }}>{cat.label}</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {inCat.map(b => tile(b, false))}
              </div>
            </div>
          )
        })}
        {searching && ranked.length === 0 && (
          <p style={{ textAlign: 'center', color: '#6b7280', fontSize: 13, padding: 24 }}>
            No blocks match “{query}”.
          </p>
        )}
      </div>
    </div>
  )
}
