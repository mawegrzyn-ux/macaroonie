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
import { blockStyle, blockClass, blockCssClass, designFonts, siteColours, UNSTYLED_BLOCKS } from '@shared/blockStyle.js'
import { useBlockFont } from './useBlockFont'
import { styleObject } from '@shared/headingBlock.js'

export function BlockNode({
  block, parent, index, siblingCount,
  selectedId,
  onSelect, onPatch, onRemove, onDuplicate, onMove, onOpenInspector,
  onAddInColumn, onInsertAfter, onInsertBefore, onSelectParent, moveTargetsFor, onMoveTo,
  canStepFor, lockedIds,
  config,
}) {
  const Canvas = getCanvasComponent(block.type)
  const def    = BLOCK_BY_KEY[block.type]
  const colours = useMemo(() => siteColours(config), [config])
  const nested = !!parent && parent.kind !== 'top'
  // Everything below is handed on to the blocks inside a container.
  const pass = {
    selectedId, onSelect, onPatch, onRemove, onDuplicate, onMove, onOpenInspector,
    onAddInColumn, onInsertAfter, onInsertBefore, onSelectParent, moveTargetsFor, onMoveTo,
    canStepFor, lockedIds, config,
  }
  const label = (block.name && String(block.name).trim()) || def?.label || block.type

  return (
    <BlockShell
      blockId={block.id}
      selected={selectedId === block.id}
      onSelect={() => onSelect(block.id)}
      onRemove={() => onRemove(block.id)}
      onDuplicate={() => onDuplicate(block.id)}
      onMoveUp={() => onMove(block.id, -1)}
      onMoveDown={() => onMove(block.id, 1)}
      canMoveUp={canStepFor ? canStepFor(block.id, -1) : index > 0}
      canMoveDown={canStepFor ? canStepFor(block.id, 1) : index < siblingCount - 1}
      onOpenInspector={() => onOpenInspector(block.id)}
      onInsertAfter={onInsertAfter ? (key) => onInsertAfter(block.id, key) : undefined}
      onInsertBefore={onInsertBefore ? (key) => onInsertBefore(block.id, key) : undefined}
      onSelectParent={nested && onSelectParent ? () => onSelectParent(block.id) : undefined}
      moveTargets={moveTargetsFor ? () => moveTargetsFor(block.id) : undefined}
      onMoveTo={onMoveTo ? (key) => onMoveTo(block.id, key) : undefined}
      label={label}
      anchorId={block.hidden ? undefined : resolveBlockAnchor(block.type, block.data)}
      nested={nested}
      locked={!!lockedIds?.has(block.id)}
      hidden={!!block.hidden}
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
              {...pass}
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
  const fonts = designFonts(block.data?.design)
  useBlockFont(fonts[0])
  useBlockFont(fonts[1])
  if (UNSTYLED_BLOCKS.has(block.type)) return children
  const bs = blockStyle(block.data?.design, colours)
  const hide = bs.attrs['data-hide']
  const own = blockCssClass(block.data?.css_class)
  return (
    <div className={`blk ${blockClass(block.id)}${own ? ' ' + own : ''}`} data-type={block.type}
      data-bg={bs.attrs['data-bg']} data-set={bs.attrs['data-set']} data-hide={hide} style={styleObject(bs.css)}>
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
