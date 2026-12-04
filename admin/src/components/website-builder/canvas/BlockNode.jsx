// canvas/BlockNode.jsx
//
// Recursive primitive that renders a single block with its full editor
// chrome (BlockShell). Container blocks (currently just `columns`)
// receive a `renderChild` prop so they can call back into BlockNode for
// their nested children — this keeps the shell-rendering logic in one
// place and lets the page builder treat top-level and nested blocks
// uniformly.

import { useMemo } from 'react'
import { BlockShell }   from './BlockShell'
import { getCanvasComponent } from './canvasRegistry'
import { BLOCK_BY_KEY, resolveBlockAnchor } from '../blockRegistry'
import { blockStyle, blockClass, siteColours, UNSTYLED_BLOCKS } from '@shared/blockStyle.js'
import { styleObject } from '@shared/headingBlock.js'

export function BlockNode({
  block, parent, index, siblingCount,
  selectedId,
  onSelect, onPatch, onRemove, onDuplicate, onMove, onOpenInspector,
  onAddInColumn, onInsertAfter,
  config,
}) {
  const Canvas = getCanvasComponent(block.type)
  const def    = BLOCK_BY_KEY[block.type]
  const colours = useMemo(() => siteColours(config), [config])

  return (
    <BlockShell
      blockId={block.id}
      selected={selectedId === block.id}
      onSelect={() => onSelect(block.id)}
      onRemove={() => onRemove(block.id)}
      onDuplicate={() => onDuplicate(block.id)}
      onMoveUp={() => onMove(block.id, -1)}
      onMoveDown={() => onMove(block.id, 1)}
      canMoveUp={index > 0}
      canMoveDown={index < siblingCount - 1}
      onOpenInspector={() => onOpenInspector(block.id)}
      onInsertAfter={onInsertAfter ? (key) => onInsertAfter(block.id, key) : undefined}
      label={def?.label || block.type}
      anchorId={resolveBlockAnchor(block.type, block.data)}
      nested={!!parent && parent.kind !== 'top'}
    >
      {Canvas ? (
        <DesignWrap block={block} colours={colours}>
        <Canvas
          data={block.data}
          onChange={(data) => onPatch(block.id, data)}
          selected={selectedId === block.id}
          blockType={block.type}
          config={config}
          // Container-block-specific:
          parentBlockId={block.id}
          onAddInColumn={onAddInColumn}
          renderChild={(child, parentRef, childIdx, total) => (
            <BlockNode
              key={child.id}
              block={child}
              parent={parentRef}
              index={childIdx}
              siblingCount={total}
              selectedId={selectedId}
              onSelect={onSelect}
              onPatch={onPatch}
              onRemove={onRemove}
              onDuplicate={onDuplicate}
              onMove={onMove}
              onOpenInspector={onOpenInspector}
              onAddInColumn={onAddInColumn}
              onInsertAfter={onInsertAfter}
              config={config}
            />
          )}
        />
        </DesignWrap>
      ) : (
        <UnknownBlock type={block.type} />
      )}
    </BlockShell>
  )
}

// The block's wrapper, as blocks/renderer.eta draws it on the site: the
// Design tab's settings (shared/blockStyle.js) as CSS variables and its
// background. The page-wide rules (ThemeFrame) make the mobile preview take
// the phone values and fade a block hidden on the device previewed; a note
// says which device it hides on.
function DesignWrap({ block, colours, children }) {
  if (UNSTYLED_BLOCKS.has(block.type)) return children
  const bs = blockStyle(block.data?.design, colours)
  const hide = bs.attrs['data-hide']
  return (
    <div className={`blk ${blockClass(block.id)}`} data-type={block.type}
      data-bg={bs.attrs['data-bg']} data-hide={hide} style={styleObject(bs.css)}>
      {hide && (
        <span className="blk-note" data-testid="hidden-on-note" style={{
          position: 'absolute', right: 8, top: 8, zIndex: 5, padding: '2px 8px', borderRadius: 999,
          background: '#111827', color: '#fff', font: '600 11px/18px system-ui, sans-serif', pointerEvents: 'none',
        }}>{hide === 'mobile' ? 'Hidden on phones' : 'Hidden on desktop'}</span>
      )}
      {children}
    </div>
  )
}

function UnknownBlock({ type }) {
  return (
    <div style={{
      padding: '24px',
      background: '#fee2e2',
      color: '#991b1b',
      border: '1px solid #fecaca',
      borderRadius: 8,
      fontSize: 14,
    }}>
      Unknown block type: <code>{type}</code>
    </div>
  )
}
