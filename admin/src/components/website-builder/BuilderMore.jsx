// components/website-builder/BuilderMore.jsx
//
// What the page builder's bar keeps out of the way:
//
//   MorePanel        the bar's More: the page's header and footer, a
//                    ready-made page, back to the last save, full screen, the
//                    live website and the keys on a keyboard
//   ReadyMadePages   the window of ready-made pages (PAGE_TEMPLATES). With
//                    blocks on the page already it asks before it replaces them

import { useEffect, useRef, useState } from 'react'
import { ExternalLink, History, Keyboard, LayoutTemplate, Maximize2, Minimize2, MoreHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Ask, Btn, Field, Modal, Segmented } from '@/components/kit'
import { PAGE_TEMPLATES } from './blockRegistry'
import { pageHolds, replaceSays } from './builderWords'

// The header and the footer of a page (setHeaderMode() in PageBuilder).
const CHROME = [
  { value: 'default', label: 'The website\'s' },
  { value: 'custom',  label: 'Its own' },
  { value: 'off',     label: 'None' },
]

const KEYS = [
  ['Ctrl Z', 'Undo'], ['Ctrl Shift Z', 'Redo'], ['Ctrl D', 'Copy the block'], ['Delete', 'Delete the block'],
  ['Alt and an arrow', 'Move the block up or down'], ['Esc', 'Close the settings, then let the block go'],
]

const ROW = 'w-full flex items-center gap-3 px-3 py-1.5 min-h-[52px] rounded-lg text-left text-sm touch-manipulation hover:bg-accent disabled:opacity-50'
function RowWords({ icon: Icon, children, line }) {
  return (
    <>
      <Icon className="w-5 h-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0"><span className="block font-medium">{children}</span>{line && <span className="block text-muted-foreground">{line}</span>}</span>
    </>
  )
}

export function MorePanel({
  open, setOpen, disabled, readOnly, header, footer, onHeader, onFooter, chrome, onReadyMade, onBack, fullScreen, onFullScreen, liveUrl,
}) {
  const box = useRef(null)
  const [keys, setKeys] = useState(false)
  useEffect(() => {
    if (!open) return
    function onDown(e) { if (!box.current?.contains(e.target)) setOpen(false) }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true) }
  }, [open, setOpen])
  const go = fn => () => { setOpen(false); fn() }
  return (
    <span ref={box} className="relative inline-flex">
      <Btn onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog" disabled={disabled} data-testid="builder-more" className={cn(open && 'bg-accent')}>
        <MoreHorizontal className="w-4 h-4" /> More
      </Btn>
      {open && (
        <div role="dialog" aria-label="More for this page" data-testid="builder-more-panel"
          className="absolute right-0 top-full mt-2 z-40 w-[340px] max-w-[80vw] max-h-[70vh] overflow-y-auto rounded-xl border bg-background shadow-xl p-2 space-y-1">
          {chrome && !readOnly && (
            <div className="px-3 pt-2 pb-3 space-y-3 border-b">
              <Field group label="Header of this page"><Segmented label="Header of this page" value={header} onChange={onHeader} options={CHROME} testid="page-header-mode" /></Field>
              <Field group label="Footer of this page" hint="The website's own are the same on every page.">
                <Segmented label="Footer of this page" value={footer} onChange={onFooter} options={CHROME} testid="page-footer-mode" />
              </Field>
            </div>
          )}
          {onReadyMade && !readOnly && (
            /* kit-ok: a row of the panel, its words and its line */
            <button type="button" className={ROW} onClick={go(onReadyMade)} data-testid="more-ready-made"><RowWords icon={LayoutTemplate} line="Laid out already, for you to change.">Use a ready-made page</RowWords></button>
          )}
          {!readOnly && (
            /* kit-ok: a row of the panel, its words and its line */
            <button type="button" className={ROW} disabled={!onBack} onClick={onBack ? go(onBack) : undefined} data-testid="more-back">
              <RowWords icon={History} line={onBack ? 'Undo brings your changes back.' : 'Nothing has changed since then.'}>Go back to the last save</RowWords>
            </button>
          )}
          {/* kit-ok: a row of the panel, its words and its line */}
          <button type="button" className={ROW} onClick={go(() => onFullScreen(!fullScreen))} data-testid="more-full-screen">
            <RowWords icon={fullScreen ? Minimize2 : Maximize2} line={fullScreen ? null : 'More room: the menus are out of the way.'}>{fullScreen ? 'Leave full screen' : 'Full screen'}</RowWords>
          </button>
          {liveUrl && <a className={ROW} href={liveUrl} target="_blank" rel="noopener" onClick={() => setOpen(false)}><RowWords icon={ExternalLink}>See the live website</RowWords></a>}
          {/* kit-ok: a row of the panel, its words and its line */}
          <button type="button" className={ROW} aria-expanded={keys} onClick={() => setKeys(k => !k)}><RowWords icon={Keyboard}>Keys on a keyboard</RowWords></button>
          {keys && (
            <dl className="px-3 pb-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {KEYS.map(([k, does]) => <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className="text-muted-foreground">{does}</dd></div>)}
            </dl>
          )}
        </div>
      )}
    </span>
  )
}

const LOOKS = { classic: 'Classic', modern: 'Modern', onethai: 'Thai cafe' }

/** replacing: how many blocks go; withLook: the home page, where a ready-made page brings the website's look with it. */
export function ReadyMadePages({ onClose, onApply, replacing = 0, withLook = false }) {
  const [picked, setPicked] = useState(null)
  const lookOf = t => (withLook ? LOOKS[t.template_key || t.style_pack] || null : null)
  return (
    <Modal title="Ready-made pages" wide dirty={false} onClose={onClose} testid="ready-made-pages"
      footer={picked && (
        <div className="basis-full">
          <Ask key={picked.key} testid="template-replace-confirm" title={'Use "' + picked.label + '"?'} text={replaceSays({ count: replacing, look: lookOf(picked) })}
            yes="Yes, use it" no="Keep my page" onYes={() => onApply(picked)} onNo={() => setPicked(null)} />
        </div>
      )}>
      <p className="text-sm text-muted-foreground">
        Pick one, then change its words and pictures.{withLook && ' Each brings its own look to the whole website. You can change that on Brand & theme.'}
      </p>
      <div className="grid sm:grid-cols-2 gap-2">
        {PAGE_TEMPLATES.map(t => (
          /* kit-ok: the whole tile is what is tapped */
          <button key={t.key} type="button" onClick={() => (replacing > 0 ? setPicked(t) : onApply(t))} aria-pressed={picked?.key === t.key} data-testid={'ready-' + t.key}
            className={cn('flex flex-col justify-start text-left rounded-xl bg-muted p-4 min-h-[72px] touch-manipulation hover:bg-accent space-y-1', picked?.key === t.key && 'ring-2 ring-foreground')}>
            <span className="block text-base font-bold">{t.label}</span>
            <span className="block text-sm">{t.description}</span>
            {t.blocks.length > 0 && <span className="block text-sm text-muted-foreground">{'Holds: ' + pageHolds(t.blocks.map(b => b.type))}</span>}
            {lookOf(t) && <span className="block text-sm text-muted-foreground">{'Look of the website: ' + lookOf(t) + '.'}</span>}
          </button>
        ))}
      </div>
    </Modal>
  )
}
