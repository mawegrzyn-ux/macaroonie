// canvas/BlockInspector.jsx

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { UNSTYLED_BLOCKS, normaliseDesign } from '@shared/blockStyle.js'
import { DesignPanel } from './DesignPanel'
import {
  BLOCK_BY_KEY, CONTAINER_OPTIONS, NO_CONTAINER_BLOCKS, OWN_WIDTH_BLOCKS, CAPPED_WIDTH_BLOCKS, DEFAULT_CONTAINER,
  sanitizeAnchorId, ANCHOR_FALLBACK,
} from '../blockRegistry'
import { BOXED_STEPS, DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { FormRow } from '../shared'

// Three tabs (website builder step D1): Content (the block's own editor),
// Design (its width and data.design, shared/blockStyle.js) and Advanced (the
// anchor). The tab stays as it is when another block is selected, so
// several blocks can be styled one after another.
const TABS = [['content', 'Content'], ['design', 'Design'], ['advanced', 'Advanced']]

export function BlockInspector({ block, onChange, onClose, onJumpTo, boxedSteps, colours, fullHeight = false, nested = false }) {
  const [tab, setTab] = useState('content')
  const steps = (Array.isArray(boxedSteps) && boxedSteps.length === DEFAULT_BOXED_STEPS.length)
    ? boxedSteps : DEFAULT_BOXED_STEPS
  useEffect(() => {
    // Not an Escape something inside already used (a drag cancelled by the
    // keyboard, a picker closing).
    function onKey(e) { if (e.key === 'Escape' && !e.defaultPrevented) onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!block) return null
  const def = BLOCK_BY_KEY[block.type]
  const Editor = def?.editor
  const Icon = def?.icon
  // A block with its own width row (OWN_WIDTH_BLOCKS) keeps the inset but not this row.
  const ownWidth = OWN_WIDTH_BLOCKS.has(block.type)
  // Inside a column (or a tab) a block takes the column's width: no
  // Container width row there (website builder step L1), except for a block
  // that caps its own width by it (CAPPED_WIDTH_BLOCKS: Full bleed fills
  // the column, Boxed keeps it narrower).
  const capped = CAPPED_WIDTH_BLOCKS.has(block.type)
  const showContainer = !NO_CONTAINER_BLOCKS.has(block.type) && !ownWidth && (!nested || capped)
  const containerValue = block.data?.container || DEFAULT_CONTAINER
  const boxedStep = block.data?.boxed_step || ''

  function setContainer(v) {
    onChange({ ...block, data: { ...block.data, container: v } })
  }

  function setBoxedStep(v) {
    onChange({ ...block, data: { ...block.data, boxed_step: v } })
  }

  function setAnchor(raw) {
    onChange({ ...block, data: { ...block.data, anchor_id: sanitizeAnchorId(raw) } })
  }

  const fallbackAnchor = ANCHOR_FALLBACK[block.type] || ''
  const showInset = !NO_CONTAINER_BLOCKS.has(block.type) && (ownWidth || nested || containerValue !== 'full')
  const styled = !UNSTYLED_BLOCKS.has(block.type)
  const hasDesign = styled || showContainer || showInset
  const shown = tab === 'design' && !hasDesign ? 'content' : tab
  const tabs = TABS.filter(([k]) => k !== 'design' || hasDesign)
  const designSet = styled && Object.keys(normaliseDesign(block.data?.design)).length > 0

  function setDesign(design) {
    const data = { ...block.data }
    if (design) data.design = design; else delete data.design
    onChange({ ...block, data })
  }

  return (
    <aside className={`border-l bg-background flex flex-col w-[340px] shrink-0 ${fullHeight ? 'h-full rounded-lg border' : 'max-h-[calc(100vh-180px)] sticky top-0'}`}>
      <div className="flex items-center gap-2 px-4 py-3 border-b">
        {Icon && <Icon className="w-4 h-4 text-primary" />}
        <p className="text-sm font-semibold flex-1 truncate">{def?.label || block.type}</p>
        <button type="button" onClick={onClose} aria-label="Close the block settings" title="Close the block settings"
          className="w-12 h-12 -my-3 -mr-3 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div role="tablist" aria-label="Block settings" className="grid border-b px-2 gap-1"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" id={`bi-tab-${k}`} aria-selected={shown === k} aria-controls="bi-panel"
            onClick={() => setTab(k)}
            className={cn('min-h-[48px] text-sm touch-manipulation border-b-2 -mb-px inline-flex items-center justify-center gap-1.5',
              shown === k ? 'border-primary text-primary font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {label}
            {k === 'design' && designSet && <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-label="(changed)" />}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-5" role="tabpanel" id="bi-panel" aria-labelledby={`bi-tab-${shown}`}>
        {shown === 'design' && (showContainer || showInset) && (
          <section>
            {/* "Width", not "Layout": several blocks' own settings have a Layout
                heading. The panel's own headings are larger than the blocks'. */}
            <h3 className="text-[13px] font-semibold text-foreground mb-2">Width</h3>
            {nested && !NO_CONTAINER_BLOCKS.has(block.type) && !ownWidth && !capped && (
              <p className="text-xs text-muted-foreground mb-2" data-testid="nested-width-note">
                Inside a column or a tab this block takes its width.
              </p>
            )}
            {showContainer && (
              <FormRow label="Container width" hint={nested
                ? 'Inside a column or a tab: Full bleed fills it; Boxed and Wide keep this block narrower when there is room.'
                : 'Boxed stays within the site container; full bleed is edge-to-edge.'}>
                <div className="grid grid-cols-3 gap-1.5">
                  {CONTAINER_OPTIONS.map(opt => (
                    <button key={opt.value} type="button"
                      onClick={() => setContainer(opt.value)}
                      title={opt.hint}
                      className={`text-sm border rounded-md py-2 min-h-[48px] touch-manipulation
                        ${containerValue === opt.value
                          ? 'bg-primary/10 border-primary text-primary font-medium'
                          : 'hover:bg-accent'}`}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </FormRow>
            )}
            {showInset && (
              <FormRow label="Boxed inset" hint="Blank uses the theme default (Brand & theme).">
                <div className="grid grid-cols-6 gap-1">
                  <button type="button" onClick={() => setBoxedStep('')}
                    className={`text-xs border rounded-md py-2 min-h-[48px] touch-manipulation ${
                      !boxedStep ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent'}`}>
                    Theme
                  </button>
                  {BOXED_STEPS.map(s => {
                    const cfg = steps[s.value - 1]
                    return (
                      <button key={s.value} type="button"
                        title={`${s.hint} — ${cfg.value}${cfg.unit}${cfg.mobile_value != null ? `, ${cfg.mobile_value}${cfg.mobile_unit || cfg.unit} on phones` : ''}`}
                        onClick={() => setBoxedStep(s.value)}
                        className={`text-xs border rounded-md py-1 min-h-[48px] touch-manipulation leading-tight ${
                          Number(boxedStep) === s.value ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent'}`}>
                        <span className="block">{s.label}</span>
                        <span className="block text-[9px] text-muted-foreground">{cfg.value}{cfg.unit}</span>
                        {cfg.mobile_value != null && (
                          <span className="block text-[9px] text-muted-foreground">{cfg.mobile_value}{cfg.mobile_unit || cfg.unit} mob</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </FormRow>
            )}
          </section>
        )}

        {shown === 'design' && styled && (
          <DesignPanel design={block.data?.design} onChange={setDesign} colours={colours} boxedSteps={steps} type={block.type} />
        )}

        {shown === 'advanced' && (
        <section>
          <h3 className="text-[13px] font-semibold text-foreground mb-2">Link to this block</h3>
          <FormRow label="Anchor ID"
            hint={fallbackAnchor
              ? `Link here with #${fallbackAnchor} (default) or a custom id. Header buttons use this.`
              : 'Link to this block with e.g. #menu. Used by header nav, hero buttons, and in-page links.'}>
            <input
              value={block.data?.anchor_id || ''}
              onChange={e => setAnchor(e.target.value)}
              placeholder={fallbackAnchor || 'e.g. menu'}
              className="w-full text-sm border rounded-md px-2 py-1.5 font-mono min-h-[48px] touch-manipulation"
            />
          </FormRow>
        </section>
        )}

        {shown === 'content' && (Editor ? (
          <section>
            <h3 className="text-[13px] font-semibold text-foreground mb-2">{(def?.label || 'Block') + ' settings'}</h3>
            <Editor
              data={block.data}
              onChange={(data) => onChange({ ...block, data })}
              blockType={block.type}
              onJumpTo={onJumpTo}
              openDesign={hasDesign ? () => setTab('design') : undefined}
            />
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">No options for this block.</p>
        ))}
        {shown === 'content' && styled && block.type !== 'hero' && (
          // Where the old Background options went: the Design tab, for every block.
          <button type="button" onClick={() => setTab('design')} data-testid="content-to-design"
            className="w-full text-left text-sm border rounded-md px-3 min-h-[48px] bg-muted/40 hover:bg-accent touch-manipulation">
            Background, colours, spacing and phones: <span className="text-primary font-medium underline underline-offset-2">Design tab</span>
          </button>
        )}
      </div>
    </aside>
  )
}
