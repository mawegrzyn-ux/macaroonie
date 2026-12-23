// canvas/BlockInserter.jsx
//
// Where a block can be added: the "+" in the gap between two blocks (and at
// the top of the page), and the big dashed box of an empty column or tab and
// after the last block. Both open the one Add a block window (BlockPicker,
// drawn by PageBuilder outside the page, so the website's fonts and colours
// don't reach it).
//
// The gap is 24 px high: the page is drawn with it, so the "+" sits on it and
// reaches past it (48 px to tap). It always shows, faintly, and with its words
// on either side of the selected block (`near`).

import { createContext, useContext } from 'react'
import { Plus } from 'lucide-react'
import { BLOCKS } from '../blockRegistry'

// What the page being edited can use, provided by PageBuilder:
//   hidden      block keys left out of the window (e.g. menu_pdfs while the
//               location's PDF menus are switched off)
//   pdfMenus    { venueId, on } for the PDF menus block's preview
//   openPicker  ({ nested, onPick }) => opens the Add a block window
//   readOnly    someone who can look and not change: nothing to add with
export const BlockAvailabilityContext = createContext({ hidden: [], pdfMenus: null, openPicker: () => {}, readOnly: false })
export const useBlockAvailability = () => useContext(BlockAvailabilityContext)

// The blocks the window offers: never one the page can't use (hidden), and
// no Columns or Tabs inside a column or tab (containers never nest).
export function offeredBlocks(hidden, nested) {
  return BLOCKS.filter(b => !(nested && b.isContainer) && !(hidden || []).includes(b.key))
}

const FONT = 'Figtree, system-ui, -apple-system, sans-serif'
const INK = '#1b2026'

export function BlockInserter({ onPick, mode = 'between', label, nested = false, near = false }) {
  const { openPicker, readOnly } = useBlockAvailability()
  const open = e => { e.stopPropagation(); openPicker({ nested, onPick }) }

  if (mode === 'empty') {
    return (
      <button type="button" onClick={open} disabled={readOnly} className="touch-manipulation"
        style={{
          width: '100%',
          border: '2px dashed #8b949e',
          borderRadius: 14,
          padding: '32px 24px',
          background: 'rgba(255,255,255,0.75)',
          color: INK,
          font: '600 16px/1.3 ' + FONT, letterSpacing: 'normal',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'var(--add-at, center)', gap: 8,
          cursor: 'pointer',
        }}
      >
        <Plus size={20} aria-hidden="true" /> {label || 'Add a block'}
      </button>
    )
  }

  return (
    <div className="pcf-inserter" style={{ position: 'relative', height: 24, margin: '0 0' }}>
      <div className="pcf-inserter-line" />
      {!readOnly && (
        <button
          type="button"
          onClick={open}
          title="Add a block here"
          aria-label="Add a block here"
          data-near={near ? 'true' : undefined}
          className="pcf-inserter-btn touch-manipulation"
          style={{
            position: 'absolute',
            left: 'var(--plus-at, 50%)', top: '50%',
            transform: 'translate(-50%, -50%)',
            minWidth: 28, height: 28, padding: near ? '0 14px 0 10px' : 0,
            borderRadius: 14,
            background: INK, color: '#fff',
            border: '2px solid #fff', cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            font: '600 14px/1 ' + FONT, letterSpacing: 'normal', whiteSpace: 'nowrap',
            boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
            zIndex: 22,
          }}
        >
          <Plus size={16} aria-hidden="true" />{near && 'Add a block'}
        </button>
      )}
      <style>{`
        .pcf-inserter-btn { opacity: .55; transition: opacity .12s; }
        .pcf-inserter-btn[data-near="true"], .pcf-inserter:hover .pcf-inserter-btn, .pcf-inserter-btn:focus-visible { opacity: 1; }
        .pcf-inserter:hover .pcf-inserter-line { opacity: 1; }
        /* 48 px to tap round the 28 px button, and full strength where there is no hover. */
        .pcf-inserter-btn::before { content: ''; position: absolute; inset: -12px; border-radius: 24px; }
        @media (hover: none) { .pcf-inserter .pcf-inserter-btn { opacity: 1; } }
        .pcf-inserter-line {
          position: absolute; left: 0; right: 0; top: 50%;
          height: 2px;
          background: ${INK};
          opacity: 0;
          transition: opacity .12s;
          pointer-events: none;
        }
      `}</style>
    </div>
  )
}
