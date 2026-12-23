// canvas/BlockInspector.jsx
//
// The settings of the selected block, in the builder's side column
// (PageBuilder, which sets its height). Three tabs:
//
//   What it says   the block's own editor (editors/)
//   Look           how it looks, the same for every block (DesignPanel,
//                  shared/blockStyle.js), with its width
//   More           its name, Hide from guests, Lock, and folded: the name a
//                  link finds it by and a CSS class for a web designer
//
// The tab stays as it is when another block is selected, so several blocks
// can be styled one after another.
//
// A locked block (step E3, shared/blockLocks.js) shows its settings but can't
// be changed: they sit in a disabled fieldset, and only an owner or an admin
// sees Unlock.

import { useEffect, useState } from 'react'
import { ArrowRight, X, Lock, Unlock, EyeOff } from 'lucide-react'
import { Btn, Check, IconBtn, Note, Tabs } from '@/components/kit'
import { UNSTYLED_BLOCKS, blockCssClass } from '@shared/blockStyle.js'
import { DesignPanel } from './DesignPanel'
import {
  BLOCK_BY_KEY, CONTAINER_OPTIONS, NO_CONTAINER_BLOCKS, OWN_WIDTH_BLOCKS, CAPPED_WIDTH_BLOCKS, DEFAULT_CONTAINER,
  sanitizeAnchorId, ANCHOR_FALLBACK,
} from '../blockRegistry'
import { DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { spaceChoices } from '../builderWords'
import { Choice, Fold, Hint, Line, List } from '../editors/parts'

const TABS = [{ key: 'content', label: 'What it says' }, { key: 'design', label: 'Look' }, { key: 'advanced', label: 'More' }]

function lockedWords(ownLock, canLock, onMore) {
  if (!canLock) return ownLock
    ? 'This block is locked. Only an owner or an admin can change it or unlock it.'
    : 'This block is inside a locked block, so it can\'t be changed. Only an owner or an admin can unlock that one.'
  if (!ownLock) return 'This block is inside a locked block, so it can\'t be changed until that one is unlocked. More, on the page beside this block, takes you to it.'
  return onMore ? 'This block is locked. Unlock it below to change it.' : 'This block is locked. Unlock it under More to change it.'
}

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
  const typeName = def?.label || block.type
  // A block with its own width row (OWN_WIDTH_BLOCKS) keeps the inset but not this row.
  const ownWidth = OWN_WIDTH_BLOCKS.has(block.type)
  // Inside a column (or a tab) a block takes the column's width: no
  // width row there (website builder step L1), except for a block that caps
  // its own width by it (CAPPED_WIDTH_BLOCKS: Edge to edge fills the column,
  // Normal keeps it narrower).
  const capped = CAPPED_WIDTH_BLOCKS.has(block.type)
  const showContainer = !NO_CONTAINER_BLOCKS.has(block.type) && !ownWidth && (!nested || capped)
  const containerValue = block.data?.container || DEFAULT_CONTAINER
  const chrome = block.type === 'header' || block.type === 'footer'
  const ownLock = !!block.locked

  const set = (k, v) => onChange({ ...block, data: { ...block.data, [k]: v } })
  function setCssClass(raw) {
    setCssDraft(raw)
    const data = { ...block.data }
    const clean = blockCssClass(raw)
    if (clean) data.css_class = clean; else delete data.css_class
    onChange({ ...block, data })
  }
  function setDesign(design) {
    const data = { ...block.data }
    if (design) data.design = design; else delete data.design
    onChange({ ...block, data })
  }

  const fallbackAnchor = ANCHOR_FALLBACK[block.type] || ''
  const anchor = block.data?.anchor_id || fallbackAnchor
  const showInset = !NO_CONTAINER_BLOCKS.has(block.type) && (ownWidth || nested || containerValue !== 'full')
  const styled = !UNSTYLED_BLOCKS.has(block.type)
  const hasDesign = styled || showContainer || showInset
  const shown = tab === 'design' && !hasDesign ? 'content' : tab

  return (
    <aside data-testid="block-inspector" aria-label={'Settings of ' + (block.name || typeName)} className="border rounded-xl bg-background flex flex-col w-full flex-1 min-h-0">
      <div className="flex items-center gap-2 pl-4 pr-1 pt-1">
        {Icon && <Icon className="w-5 h-5 shrink-0 text-muted-foreground" />}
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-extrabold truncate">{block.name || typeName}</h2>
          {block.name && <p className="text-sm text-muted-foreground truncate -mt-0.5">{typeName}</p>}
        </div>
        {locked && <Lock className="w-4 h-4 shrink-0" aria-label="Locked" />}
        {block.hidden && <EyeOff className="w-4 h-4 text-amber-800 shrink-0" aria-label="Hidden from guests" />}
        <IconBtn icon={X} label="Close these settings" onClick={onClose} />
      </div>
      <div className="px-3 pb-3">
        <Tabs label="Settings of this block" value={shown} onChange={setTab} tabs={TABS.filter(t => t.key !== 'design' || hasDesign)} className="w-full [&>button]:flex-1 [&>button]:px-2" />
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-1 space-y-5 border-t" role="tabpanel" data-tab={shown}>
        {locked && <Note tone="info" testid="locked-note" className="mt-4">{lockedWords(ownLock, canLock, shown === 'advanced')}</Note>}
        <fieldset disabled={locked} inert={locked ? '' : undefined} className="space-y-5 min-w-0 border-0 p-0 m-0 pt-4">
          {shown === 'content' && (Editor
            ? <Editor data={block.data} onChange={(data) => onChange({ ...block, data })} blockType={block.type}
                onJumpTo={onJumpTo} openDesign={hasDesign ? () => setTab('design') : undefined} />
            : <Hint>There is nothing to set for this block.</Hint>)}
          {shown === 'content' && styled && block.type !== 'hero' && (
            // Where a new page builder looks for colours: the Look tab, for every block.
            <div className="border-t pt-4">
              <Btn onClick={() => setTab('design')} data-testid="content-to-design">Colours, background and space <ArrowRight className="w-4 h-4" /></Btn>
            </div>
          )}

          {shown === 'design' && styled && (
            <DesignPanel design={block.data?.design} onChange={setDesign} colours={colours} boxedSteps={steps} type={block.type} />
          )}
          {shown === 'design' && (showContainer || showInset) && (
            <section className="space-y-4">
              <h3 className="text-base font-extrabold">Width</h3>
              {nested && !NO_CONTAINER_BLOCKS.has(block.type) && !ownWidth && !capped && (
                <Hint testid="nested-width-note">Inside a column or a tab, a block takes its width.</Hint>
              )}
              {showContainer && (
                <Choice label="How wide it is" value={containerValue} onChange={v => set('container', v)}
                  hint={nested ? 'Edge to edge fills the column or tab. Normal and Wide keep it narrower where there is room.' : null}
                  options={CONTAINER_OPTIONS.map(o => [o.value, o.label])} />
              )}
              {showInset && (
                <List label="Space at the sides" value={String(block.data?.boxed_step || '')} onChange={v => set('boxed_step', v ? Number(v) : '')}
                  options={spaceChoices(steps, { none: false }).map(o => [o.value, o.label])} />
              )}
            </section>
          )}

          {shown === 'advanced' && (
            <>
              <Line label="Your name for this block" hint="Only you see it: in the list of blocks and in the check before you publish."
                value={block.name || ''} onChange={v => onFlags?.({ name: v.slice(0, 60) })}
                onBlur={e => { const v = e.target.value.trim(); if (v !== (block.name || '')) onFlags?.({ name: v }) }}
                placeholder={typeName} maxLength={60} testid="block-name" />
              {!chrome && (
                <Check label="Hide from guests" checked={!!block.hidden} onChange={v => onFlags?.({ hidden: v })} testid="block-hidden"
                  hint="It stays here, faded, for you to show later. Links to it stop working. To hide it only on phones or only on computers, use Look, Computers and phones." />
              )}
              <div>
                <Fold id="more-link" title="Link to this block" says={anchor ? 'A link to #' + anchor + ' goes here.' : 'It has no name to link to yet.'}>
                  <Line label="Name in the link" value={block.data?.anchor_id} onChange={v => set('anchor_id', sanitizeAnchorId(v))}
                    placeholder={fallbackAnchor || 'Such as menu'} className="font-mono"
                    hint={fallbackAnchor ? 'Empty: #' + fallbackAnchor + '. Buttons and links on your website can go to it.' : 'Buttons and links on your website can then go to it.'} />
                </Fold>
                {styled && (
                  <Fold id="more-css" title="For a web designer" says={block.data?.css_class ? 'CSS class: ' + block.data.css_class : 'A CSS class for a style of their own.'}>
                    <Line label="CSS class name" hint="Letters, numbers, - and _, up to 3 names. Names that start with blk- are the website's own and are left out."
                      value={cssDraft ?? (block.data?.css_class || '')} onChange={setCssClass} onBlur={() => setCssDraft(null)}
                      placeholder="Such as summer-offer" testid="block-css-class" className="font-mono" />
                    {cssDraft != null && cssDraft.trim().replace(/\s+/g, ' ') !== (block.data?.css_class || '') && (
                      <p className="text-sm text-amber-800" data-testid="block-css-saved-as">
                        {block.data?.css_class ? 'Kept as: ' + block.data.css_class : 'Nothing here can be used yet, so it isn\'t kept.'}
                      </p>
                    )}
                  </Fold>
                )}
              </div>
            </>
          )}
        </fieldset>
        {shown === 'advanced' && (ownLock || (canLock && !locked)) && (
          <section data-testid="block-lock" className="space-y-2">
            {canLock && (
              <Btn busy={false} onClick={onToggleLock}>
                {ownLock ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                {ownLock ? 'Unlock this block' : 'Lock this block'}
              </Btn>
            )}
            <Hint>
              {ownLock
                ? (canLock ? 'While it is locked, nobody can change or delete it or what is in it. It can still be moved.' : 'Only an owner or an admin can change it or unlock it.')
                : 'Only owners and admins lock and unlock. A locked block, and what is in it, can\'t be changed or deleted, but it can be moved.'}
            </Hint>
          </section>
        )}
      </div>
    </aside>
  )
}
