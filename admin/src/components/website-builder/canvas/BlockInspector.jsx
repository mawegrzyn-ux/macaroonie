// canvas/BlockInspector.jsx

import { useEffect, useState } from 'react'
import { X, Lock, Unlock, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { UNSTYLED_BLOCKS, normaliseDesign, blockCssClass } from '@shared/blockStyle.js'
import { DesignPanel } from './DesignPanel'
import {
  BLOCK_BY_KEY, CONTAINER_OPTIONS, NO_CONTAINER_BLOCKS, OWN_WIDTH_BLOCKS, CAPPED_WIDTH_BLOCKS, DEFAULT_CONTAINER,
  sanitizeAnchorId, ANCHOR_FALLBACK,
} from '../blockRegistry'
import { BOXED_STEPS, DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { FormRow } from '../shared'

// Three tabs (website builder step D1): Content (the block's own editor),
// Design (its width and data.design, shared/blockStyle.js) and Advanced (the
// anchor; since steps D2 and E3 also its name, Hide, Lock and a CSS class
// name). The tab stays as it is when another block is selected, so several
// blocks can be styled one after another.
//
// A locked block (step E3, shared/blockLocks.js) shows its settings but can't
// be changed: Content and Design sit in a disabled fieldset, and only an
// owner or an admin sees Unlock.
const TABS = [['content', 'Content'], ['design', 'Design'], ['advanced', 'Advanced']]

export function BlockInspector({
  block, onChange, onFlags, onToggleLock, locked = false, canLock = false,
  onClose, onJumpTo, boxedSteps, colours, nested = false,
}) {
  const [tab, setTab] = useState('content')
  // The CSS class box keeps what is typed; the block keeps it cleaned.
  const [cssDraft, setCssDraft] = useState(null)
  useEffect(() => { setCssDraft(null) }, [block?.id])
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

  function setCssClass(raw) {
    setCssDraft(raw)
    const data = { ...block.data }
    const clean = blockCssClass(raw)
    if (clean) data.css_class = clean; else delete data.css_class
    onChange({ ...block, data })
  }
  const chrome = block.type === 'header' || block.type === 'footer'
  const ownLock = !!block.locked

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
    // In the builder's side column (PageBuilder), which sets its height.
    <aside data-testid="block-inspector" className="border rounded-lg bg-background flex flex-col w-full flex-1 min-h-0">
      <div className="flex items-center gap-2 px-4 py-3 border-b">
        {Icon && <Icon className="w-4 h-4 text-primary" />}
        <p className="text-sm font-semibold flex-1 truncate">
          {block.name ? <>{block.name} <span className="font-normal text-muted-foreground">({def?.label || block.type})</span></> : (def?.label || block.type)}
        </p>
        {locked && <Lock className="w-4 h-4 text-primary shrink-0" aria-label="Locked" />}
        {block.hidden && <EyeOff className="w-4 h-4 text-amber-700 shrink-0" aria-label="Hidden on the site" />}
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
            {k === 'design' && designSet && <span role="img" className="w-1.5 h-1.5 rounded-full bg-primary" aria-label="(changed)" />}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-5" role="tabpanel" id="bi-panel" aria-labelledby={`bi-tab-${shown}`}>
        {locked && (
          <p className="text-sm rounded-md border border-primary/30 bg-primary/5 px-3 py-2 flex items-start gap-2" data-testid="locked-note">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
            <span>{ownLock
              ? (canLock
                ? (shown === 'advanced' ? 'This block is locked, so it can\'t be changed. Unlock it below to change it.'
                  : 'This block is locked, so it can\'t be changed. Unlock it on the Advanced tab to change it.')
                : 'This block is locked: only an owner or an admin can change it or unlock it.')
              : (canLock
                ? 'This block is inside a locked block, so it can\'t be changed until that one is unlocked: select it (More on the toolbar, then Select the Columns or Tabs block around it) and unlock it on its Advanced tab.'
                : 'This block is inside a locked block, so it can\'t be changed: only an owner or an admin can unlock it.')}</span>
          </p>
        )}
        <fieldset disabled={locked} inert={locked ? '' : undefined} className="space-y-5 min-w-0 border-0 p-0 m-0">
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
          <h3 className="text-[13px] font-semibold text-foreground mb-2">This block</h3>
          <FormRow label="Name" hint="Only in the builder: the outline, the block's label and the publish check show it.">
            <input
              value={block.name || ''}
              onChange={e => onFlags?.({ name: e.target.value.slice(0, 60) })}
              onBlur={e => { const v = e.target.value.trim(); if (v !== (block.name || '')) onFlags?.({ name: v }) }}
              placeholder={def?.label || 'Block'}
              maxLength={60}
              data-testid="block-name"
              className="w-full text-sm border rounded-md px-2 py-1.5 min-h-[48px] touch-manipulation"
            />
          </FormRow>
          {!chrome && (
            <label className="flex items-start gap-3 min-h-[48px] py-2 text-sm cursor-pointer touch-manipulation">
              <input type="checkbox" checked={!!block.hidden} onChange={e => onFlags?.({ hidden: e.target.checked })}
                className="w-5 h-5 shrink-0 mt-0.5" data-testid="block-hidden" />
              <span>
                <span className="font-medium">Hide on the site</span>
                <span className="block text-xs text-muted-foreground">It stays here, faded, to show again later; visitors don&apos;t see it, and links to it stop working. To hide it only on phones or only on computers, use Show on (Design tab).</span>
              </span>
            </label>
          )}
        </section>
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
        {shown === 'advanced' && styled && (
        <section>
          <h3 className="text-[13px] font-semibold text-foreground mb-2">CSS class name</h3>
          <FormRow label="Class name" hint="For a style your web designer adds to the site. Letters, numbers, - and _, up to 3 names. Names starting with blk- are the site's own and are left out.">
            <input
              value={cssDraft ?? (block.data?.css_class || '')}
              onChange={e => setCssClass(e.target.value)}
              onBlur={() => setCssDraft(null)}
              placeholder="e.g. summer-offer"
              data-testid="block-css-class"
              className="w-full text-sm border rounded-md px-2 py-1.5 font-mono min-h-[48px] touch-manipulation"
            />
            {cssDraft != null && cssDraft.trim().replace(/\s+/g, ' ') !== (block.data?.css_class || '') && (
              <p className="text-xs text-amber-800 mt-1" data-testid="block-css-saved-as">
                {block.data?.css_class ? 'Saved as: ' + block.data.css_class : 'Nothing that can be used yet: it isn\'t saved.'}
              </p>
            )}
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
        </fieldset>
        {shown === 'advanced' && (ownLock || (canLock && !locked)) && (
        <section data-testid="block-lock">
          <h3 className="text-[13px] font-semibold text-foreground mb-2">Lock</h3>
          {canLock ? (
            <button type="button" onClick={onToggleLock}
              className={cn('w-full text-sm border rounded-md px-3 min-h-[48px] inline-flex items-center gap-2 touch-manipulation',
                ownLock ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent')}>
              {ownLock ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {ownLock ? 'Unlock this block' : 'Lock this block'}
            </button>
          ) : null}
          <p className="text-xs text-muted-foreground mt-2">
            {ownLock
              ? (canLock ? 'Locked: its settings, its words and the blocks inside it can\'t be changed or deleted, and blocks can\'t be moved into or out of it, until an owner or an admin unlocks it. It can still be moved itself.'
                : 'Locked: only an owner or an admin can change it or unlock it.')
              : 'Only owners and admins lock and unlock blocks. A locked block, and what is inside it, can\'t be changed or deleted until it is unlocked; it can still be moved.'}
          </p>
        </section>
        )}
      </div>
    </aside>
  )
}
