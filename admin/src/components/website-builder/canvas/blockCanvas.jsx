// canvas/blockCanvas.jsx
//
// Per-type canvas components — these mirror api/src/views/site/blocks/<type>.eta
// so what the operator sees in the admin canvas matches what gets rendered
// to the public site. Each component receives:
//
//   data:      the block.data shape (matches blockRegistry default)
//   onChange:  (data) => void — patches the block's data
//   selected:  boolean — whether the block is the active selection
//   config:    full website_config object (for fonts, theme, gallery, etc.)
//
// Style note: these components ONLY render visual block content. The
// drag handle / selection toolbar / outline come from BlockShell — keep
// them out of here.

import { useRef, useState } from 'react'
import { useApi } from '@/lib/api'
import { Image as ImageIcon, Upload, Loader2 } from 'lucide-react'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { notUploaded } from '@/components/media/mediaWords'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { InlineText }      from './InlineText'
import { InlineRichText }  from './InlineRichText'
import { InlineAccentText, accentPlain } from './InlineAccentText'
import { BlockInserter }   from './BlockInserter'
import { parentKey, tabKey } from '../blockTree'
import { innerContainerStyle } from '../boxedLayout'
// The Columns block's layout, shared with the site (blocks/columns.eta).
import { columnsLayout, columnsClass, columnsCss } from '@shared/columnsBlock.js'
import { headingLayout, styleObject } from '@shared/headingBlock.js'
import { ctaLayout, CTA_NEW_BUTTON } from '@shared/ctaBlock.js'
import { withPicture } from '@shared/blockStyle.js'
import { heroLayout, HERO_ACCENT_CSS } from '@shared/heroBlock.js'
import { faqAnswerLines } from '@shared/faqBlock.js'
import { useBlockFont } from './useBlockFont'

// ── Hero ─────────────────────────────────────────────────────
//
// Composable hero — eyebrow, dotted divider, centered logo with optional
// flourishes, rich-html heading (with inline <em> script accents), subheading,
// multiple CTAs. Mirrors api/src/views/site/blocks/hero.eta.

// A plain heading as HTML (the hero's heading before it had accent words).
const escapeText = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function HeroCanvas({ data, onChange, selected }) {
  // Every style from shared/heroBlock.js heroLayout(), as hero.eta. The
  // background is the Design tab's, painted by the block's wrapper
  // (BlockNode, shared/blockStyle.js).
  const h = heroLayout(data)
  const st = h.styles
  const so = styleObject
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  useBlockFont(h.fontNames.heading)
  useBlockFont(h.fontNames.accent)
  useBlockFont(h.fontNames.text)
  useBlockFont(h.fontNames.button)

  return (
    <section className="block hero" style={so(st.section)}>
      {/* The words in italics (<em> in heading_html), as on the site. */}
      <style>{HERO_ACCENT_CSS}</style>

      <div style={so(st.inner)}>
        {/* Heading, small line above and button words edit in place (step E2). */}
        {(data.eyebrow_text || selected) && (
          <InlineText as="div" value={data.eyebrow_text} onChange={set('eyebrow_text')}
            placeholder="Add a small line above" style={so(st.eyebrow)} />
        )}

        {data.show_dotted_divider && (
          <div style={so(st.divider)}>
            <span style={{ flex: 1, maxWidth: 80, height: 1, background: 'currentColor', opacity: 0.4 }} />
            <span style={{ width: 3, height: 3, background: 'currentColor', borderRadius: '50%', opacity: 0.6 }} />
            <span style={{ width: 5, height: 5, background: 'currentColor', borderRadius: '50%' }} />
            <span style={{ width: 3, height: 3, background: 'currentColor', borderRadius: '50%', opacity: 0.6 }} />
            <span style={{ flex: 1, maxWidth: 80, height: 1, background: 'currentColor', opacity: 0.4 }} />
          </div>
        )}

        {(data.logo_url || data.flourish_left_url || data.flourish_right_url) && (
          <div style={so(st.logoRow)}>
            {data.flourish_left_url && <img src={data.flourish_left_url} alt="" style={so(st.flourish)} />}
            {data.logo_url && <img src={data.logo_url} alt="" style={so(st.logo)} />}
            {data.flourish_right_url && (
              <img src={data.flourish_right_url} alt="" style={{ ...so(st.flourish), transform: 'scaleX(-1)' }} />
            )}
          </div>
        )}

        <InlineAccentText as="h1" className="hero-heading"
          html={h.headingHtml || escapeText(data.heading)}
          onChange={v => onChange({ ...data, heading_html: v, heading: accentPlain(v) })}
          placeholder="Welcome"
          style={so(st.heading)} />

        <InlineText as="p" multiline
          value={data.subheading}
          onChange={set('subheading')}
          placeholder={selected ? 'Add a tagline' : ''}
          style={so(st.sub)} />

        {h.buttons.length > 0 && (
          <div style={so(st.buttons)}>
            {h.buttons.map((b, i) => (
              <InlineText key={i} as="span" value={b.text} placeholder="Button"
                data-btn={b.style === 'primary' ? '' : '2'}
                onChange={v => onChange({ ...data, ctas: data.ctas.map((c, j) => (j === i ? { ...c, text: v } : c)) })}
                style={so(b.style === 'primary' ? st.buttonPrimary : st.buttonSecondary)} />
            ))}
          </div>
        )}
      </div>
      {/* A picture behind the hero, whatever its background now: picking one
          makes it the background (the Design tab has the focal point and
          the shade). */}
      {selected && (
        <ImagePicker label="Background picture" url={data.design?.bg?.type === 'image' ? data.design.bg.image_url : null}
          scope="website:hero" position="bottom-right"
          onChange={url => onChange({ ...data, design: withPicture(data.design, url) })} />
      )}
    </section>
  )
}

// ── Text (rich) ──────────────────────────────────────────────

export function TextCanvas({ data, onChange }) {
  const widthMap = { narrow: 700, normal: 980, wide: 1200 }
  const maxW = widthMap[data.max_width || 'normal']
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  return (
    <section className="block" style={{ paddingTop: 'var(--blk-pt, 48px)', paddingBottom: 'var(--blk-pb, 48px)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div style={{ maxWidth: maxW, margin: '0 auto', textAlign: data.align || 'left' }}>
          <InlineRichText
            value={data.html}
            onChange={set('html')}
            placeholder="Write something…"
            className="prose"
          />
        </div>
      </div>
    </section>
  )
}

// ── Image ────────────────────────────────────────────────────

export function ImageCanvas({ data, onChange, selected }) {
  const widthMap = { narrow: 600, normal: 900, wide: 1200, full: null }
  const maxW = widthMap[data.max_width || 'normal']
  const align = data.align === 'left' ? 'flex-start' : data.align === 'right' ? 'flex-end' : 'center'
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  return (
    <section className="block" style={{ paddingTop: 'var(--blk-pt, 32px)', paddingBottom: 'var(--blk-pb, 32px)' }}>
      <div style={{ ...innerContainerStyle(data.container, data.boxed_step), display: 'flex', justifyContent: align }}>
        <figure style={{ margin: 0, maxWidth: maxW || undefined, width: '100%' }}>
          {data.url ? (
            <img src={data.url} alt={data.alt || ''} style={{ width: '100%', height: 'auto', borderRadius: 'var(--r-md, 8px)', display: 'block' }} />
          ) : (
            <ImagePlaceholder onChange={set('url')} scope="website:image" />
          )}
          <figcaption style={{ marginTop: 8, fontSize: 14, color: 'var(--c-muted)', textAlign: 'center' }}>
            <InlineText
              as="span"
              value={data.caption}
              onChange={set('caption')}
              placeholder={selected ? 'Add a caption (optional)' : ''}
            />
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

// ── CTA strip ────────────────────────────────────────────────

// Mirrors api/src/views/site/blocks/cta_strip.eta: both take every style
// from shared/ctaBlock.js ctaLayout(). The site leaves out a strip with no
// heading, text or button; here it says so.
export function CtaStripCanvas({ data, onChange, selected }) {
  const c = ctaLayout(data, { preview: true })
  const st = Object.fromEntries(Object.entries(c.styles).map(([k, v]) => [k, styleObject(v)]))
  useBlockFont(c.fontNames.heading)
  useBlockFont(c.fontNames.text)
  useBlockFont(c.fontNames.button)
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []
  const sides = c.iconPlace === 'sides'

  function patchCta(i, patch) {
    const next = ctas.slice(); next[i] = { ...next[i], ...patch }
    set('ctas')(next)
  }
  const icon = (style) => c.iconIsOwn
    ? <img src={c.iconSrc} alt="" style={style} />
    : <span aria-hidden="true" style={style} />
  const media = c.visual !== 'image' ? null : (
    <div style={st.media}>
      {c.imageUrl
        ? <img src={c.imageUrl} alt={c.imageAlt} style={st.image} />
        : <ImagePlaceholder onChange={set('image_url')} scope="website:cta_strip" />}
    </div>
  )

  // One shape whatever is typed: the heading keeps its place in the tree as
  // the icons come and go either side, so typing the first letter of an
  // empty heading never swaps the element being edited.
  const body = (
    <div style={st.body}>
      {c.iconPlace === 'above' && icon(st.iconAbove)}
      <div style={sides ? st.headingRow : undefined}>
        {sides && icon(st.iconSide)}
        <InlineText as="h2" value={data.heading} onChange={set('heading')} placeholder="Heading"
          style={sides ? st.headingInRow : st.heading} />
        {sides && icon(st.iconSideRight)}
      </div>
      {(data.subheading || selected) && (
        <InlineText as="p" multiline value={data.subheading} onChange={set('subheading')}
          placeholder="A line of text (optional)" style={st.sub} />
      )}
      {(ctas.length > 0 || selected) && (
        <div style={st.buttons}>
          {(ctas.length > 0 ? ctas : [{ ...CTA_NEW_BUTTON, text: '' }]).map((cta, i) => (
            <InlineText
              key={i}
              as="span"
              value={cta.text}
              onChange={(v) => (ctas.length > 0 ? patchCta(i, { text: v }) : set('ctas')([{ ...CTA_NEW_BUTTON, text: v }]))}
              placeholder="Button text"
              data-btn={cta.style === 'secondary' ? '2' : ''}
              style={{ ...(cta.style === 'secondary' ? st.buttonSecondary : st.buttonPrimary), minWidth: 80 }}
            />
          ))}
        </div>
      )}
      {!c.has && (
        <p style={{ margin: '12px 0 0', fontSize: 13, opacity: 0.85 }}>
          Not shown on your site until it has a heading, a line of text or a button with words on it.
        </p>
      )}
    </div>
  )

  return (
    <section className="block" style={st.section}>
      <div style={st.inner}>
        {media ? (
          <div style={st.row}>
            {c.imageFirst ? <>{media}{body}</> : <>{body}{media}</>}
          </div>
        ) : body}
      </div>
    </section>
  )
}

// ── Heading ──────────────────────────────────────────────────
//
// Mirrors api/src/views/site/blocks/heading.eta: both take every style
// from shared/headingBlock.js headingLayout(). Empty eyebrow / line
// below only show (as placeholders) while the block is selected.


export function HeadingCanvas({ data, onChange, selected }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const h = headingLayout(data)
  const st = Object.fromEntries(Object.entries(h.styles).map(([k, v]) => [k, styleObject(v)]))
  useBlockFont(h.font)
  const heading = (
    <InlineText as={h.tag} value={data.heading} onChange={set('heading')} placeholder="Heading" style={st.heading} />
  )
  return (
    <section className="block" style={st.section}>
      <div style={st.inner}>
        {(data.eyebrow || selected) && (
          <InlineText as="p" value={data.eyebrow} onChange={set('eyebrow')} placeholder="Small line above (optional)" style={st.eyebrow} />
        )}
        {h.decoration === 'rules' ? (
          <div style={st.rulesRow}>
            {h.ruleLeft && <span aria-hidden="true" style={st.rule} />}
            {heading}
            {h.ruleRight && <span aria-hidden="true" style={st.rule} />}
          </div>
        ) : heading}
        {h.decoration === 'bar' && <div aria-hidden="true" style={st.bar} />}
        {(data.subheading || selected) && (
          <InlineText as="p" multiline value={data.subheading} onChange={set('subheading')} placeholder="Line below (optional)" style={st.sub} />
        )}
      </div>
    </section>
  )
}

// ── Divider ──────────────────────────────────────────────────

export function DividerCanvas({ data }) {
  const sizeMap = { small: '32px', medium: '64px', large: '120px' }
  const v = sizeMap[data.size || 'medium']
  const colour = data.color === 'accent' ? 'var(--c-accent)'
              : data.color === 'muted'  ? 'var(--c-muted)'
              :                            'var(--c-border)'
  // As divider.eta: the Design tab's Spacing sets each side.
  const half = `${parseInt(v, 10) / 2}px`
  if (data.style === 'space') {
    return <div aria-hidden="true" style={{ padding: `var(--blk-pt, ${half}) 0 var(--blk-pb, ${half})` }} />
  }
  return (
    <div aria-hidden="true" style={{ padding: `var(--blk-pt, ${v}) 24px var(--blk-pb, ${v})` }}>
      <hr style={{
        margin: '0 auto', maxWidth: 600, border: 0,
        borderTop: `${data.style === 'thick' ? 3 : 1}px solid ${colour}`,
      }} />
    </div>
  )
}

// ── FAQ ──────────────────────────────────────────────────────

export function FaqCanvas({ data, onChange, selected }) {
  const items = Array.isArray(data.items) ? data.items : []
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const setItem = (i, patch) => {
    const next = items.slice()
    next[i] = { ...next[i], ...patch }
    set('items')(next)
  }
  const addItem = () => set('items')([...items, { q: 'New question', a: 'Answer goes here.' }])
  const removeItem = (i) => set('items')(items.filter((_, j) => j !== i))

  return (
    <section className="block" style={{ paddingTop: 'var(--blk-pt, 48px)', paddingBottom: 'var(--blk-pb, 48px)' }}>
      <div style={{ ...innerContainerStyle(data.container, data.boxed_step), maxWidth: data.container === 'full' ? 'none' : (data.container === 'wide' ? 1100 : 780) }}>
        <InlineText
          as="h2"
          value={data.heading}
          onChange={set('heading')}
          placeholder="Frequently asked"
          style={{ fontFamily: 'var(--f-heading)', margin: '0 0 24px', textAlign: 'center' }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((it, i) => (
            <div key={i} style={{
              border: '1px solid var(--c-border)',
              borderRadius: 'var(--r-md, 8px)',
              padding: selected ? '14px 84px 14px 18px' : '14px 18px',
              position: 'relative',
            }}>
              <InlineText
                as="div"
                value={it.q}
                onChange={(v) => setItem(i, { q: v })}
                placeholder="Question?"
                style={{ fontWeight: 600 }}
              />
              {/* Selected, the answer is edited as typed ([words](address) for a
                  link); otherwise it shows as the site draws it (shared/faqBlock.js). */}
              {selected ? (
                <InlineText
                  as="div"
                  multiline
                  lineBreaks
                  value={it.a}
                  onChange={(v) => setItem(i, { a: v })}
                  placeholder="Answer"
                  style={{ marginTop: 10, color: 'var(--c-muted)', lineHeight: 1.6 }}
                />
              ) : (
                <div className="faq-answer" style={{ marginTop: 10, color: 'var(--c-muted)', lineHeight: 1.6 }}>
                  {faqAnswerLines(it.a).map((line, li) => (
                    <span key={li}>
                      {li > 0 && <br />}
                      {line.map((p, pi) => (p.href
                        ? <a key={pi} href={p.href} onClick={e => e.preventDefault()}
                            style={{ color: 'var(--c-primary)', textDecoration: 'underline' }}>{p.text}</a>
                        : <span key={pi}>{p.text}</span>))}
                    </span>
                  ))}
                </div>
              )}
              {selected && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); removeItem(i) }}
                  style={{
                    position: 'absolute', top: 0, right: 0,
                    minWidth: 48, minHeight: 48, padding: '0 12px',
                    background: 'transparent', border: 'none',
                    color: '#9ca3af', cursor: 'pointer',
                    fontSize: 12, touchAction: 'manipulation',
                  }}
                >Remove</button>
              )}
            </div>
          ))}
          {selected && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); addItem() }}
              style={{
                marginTop: 6,
                padding: '10px 14px',
                background: 'transparent',
                border: '2px dashed var(--c-border)',
                borderRadius: 'var(--r-md, 8px)',
                color: 'var(--c-muted)',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >+ Add question</button>
          )}
        </div>
      </div>
    </section>
  )
}

// ── Columns (container block; nests other blocks) ───────────
//
// ColumnsCanvas no longer manages its own DndContext — the page-level
// DndContext (in PageBuilder) coordinates all drags so blocks can move
// across columns and between columns and the top level.
//
// The grid, the ratio and the stacking come from shared/columnsBlock.js, as
// on the site. Stacking follows the block's width (a container query) only
// in the mobile preview ([data-preview="mobile"] on the preview box,
// PageBuilder.jsx): the desktop preview is narrower than a desktop screen,
// more so with the settings open, and keeps the columns side by side.

const MOBILE_PREVIEW = '[data-preview="mobile"] '

export function ColumnsCanvas({
  data, onChange, selected,
  parentBlockId, onAddInColumn, renderChild,
}) {
  const layout = columnsLayout(data)
  const cls = columnsClass(parentBlockId)

  return (
    <section className={`block ${cls}`} style={{ paddingTop: 'var(--blk-pt, 48px)', paddingBottom: 'var(--blk-pb, 48px)' }}>
      <style>{columnsCss(cls, layout, { scope: MOBILE_PREVIEW })}</style>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div className="cols-grid">
          {layout.columns.map((col, i) => {
            const colBlocks = col.blocks || []
            const parentRef = { kind: 'column', blockId: parentBlockId, columnId: col.id }
            const containerId = parentKey(parentRef)
            return (
              <ColumnDropZone key={col.id}
                className={`cols-col cols-col-${i}`}
                containerId={containerId}
                isEmpty={colBlocks.length === 0}
              >
                <SortableContext id={containerId} items={colBlocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
                  {colBlocks.length === 0 ? (
                    <BlockInserter nested mode="empty" onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
                  ) : (
                    <>
                      <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
                      {colBlocks.map((child, j) => (
                        <div key={child.id}>
                          {renderChild(child, parentRef, j, colBlocks.length)}
                          <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, j + 1, k)} />
                        </div>
                      ))}
                    </>
                  )}
                </SortableContext>
              </ColumnDropZone>
            )
          })}
        </div>
      </div>
    </section>
  )
}

// ── Tabs (container block; each tab holds other blocks) ─────
//
// Shows one tab's blocks at a time, like the live site. Tapping a tab
// switches the tab being edited; dropping a dragged block on a tab moves
// it to the end of that tab (TabButton is a droppable `tab:` container).

const TAB_ROLE_VAR = {
  primary: '--c-primary', accent: '--c-accent', background: '--c-bg',
  surface: '--c-surface', text: '--c-text', muted: '--c-muted', border: '--c-border',
}

export function tabColour(v) {
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return v
  return `var(${TAB_ROLE_VAR[v] || '--c-primary'})`
}

export function TabsCanvas({ data, parentBlockId, onAddInColumn, renderChild }) {
  const tabs = Array.isArray(data.tabs) ? data.tabs : []
  const [activeId, setActiveId] = useState(tabs[0]?.id)
  const active = tabs.find(t => t.id === activeId) || tabs[0]
  const style = data.style || 'underline'
  const colour = tabColour(data.active_colour)
  const justify = data.align === 'left' ? 'flex-start' : 'center'

  const blocks = active?.blocks || []
  const parentRef = active ? { kind: 'column', blockId: parentBlockId, columnId: active.id } : null
  const containerId = parentRef ? parentKey(parentRef) : null

  return (
    <section className="block" style={{ paddingTop: 'var(--blk-pt, 48px)', paddingBottom: 'var(--blk-pb, 48px)' }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div role="tablist" style={{
          display: 'flex', gap: style === 'underline' ? 4 : 8, justifyContent: justify,
          overflowX: 'auto', marginBottom: 24,
          borderBottom: style === 'underline' ? '1px solid var(--c-border, #e5e7eb)' : 'none',
        }}>
          {tabs.map(t => (
            <TabButton key={t.id} tab={t} active={t.id === active?.id} style={style} colour={colour}
              stretch={data.align === 'stretch'}
              dropId={tabKey({ kind: 'column', blockId: parentBlockId, columnId: t.id })}
              onClick={(e) => { e.stopPropagation(); setActiveId(t.id) }} />
          ))}
        </div>
        {active && (
          <ColumnDropZone containerId={containerId} isEmpty={blocks.length === 0}>
            <SortableContext id={containerId} items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
              {blocks.length === 0 ? (
                <BlockInserter nested mode="empty" label={`Add a block to ${active.label || 'this tab'}`}
                  onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
              ) : (
                <>
                  <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
                  {blocks.map((child, i) => (
                    <div key={child.id}>
                      {renderChild(child, parentRef, i, blocks.length)}
                      <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, i + 1, k)} />
                    </div>
                  ))}
                </>
              )}
            </SortableContext>
          </ColumnDropZone>
        )}
      </div>
    </section>
  )
}

function TabButton({ tab, active, style, colour, stretch, dropId, onClick }) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId, data: { kind: 'container', containerId: dropId } })
  const base = {
    padding: '10px 18px', fontSize: 15, fontWeight: 600, cursor: 'pointer',
    whiteSpace: 'nowrap', flex: stretch ? '1 1 0' : '0 0 auto',
    fontFamily: 'var(--f-body, inherit)', background: 'transparent', border: 'none',
    color: active ? colour : 'inherit', opacity: active ? 1 : 0.75,
    outline: isOver ? '2px dashed var(--c-primary)' : 'none',
  }
  const looks = style === 'pills'
    ? { borderRadius: 999, background: active ? colour : 'transparent', color: active ? '#fff' : 'inherit' }
    : style === 'boxed'
      ? { borderRadius: 'var(--r-md, 8px)', border: `1px solid ${active ? colour : 'var(--c-border, #e5e7eb)'}`, background: active ? colour : 'transparent', color: active ? '#fff' : 'inherit' }
      : { borderBottom: `3px solid ${active ? colour : 'transparent'}`, marginBottom: -1 }
  return (
    <button ref={setNodeRef} type="button" role="tab" aria-selected={active} onClick={onClick} style={{ ...base, ...looks }}>
      {tab.label || 'Tab'}
    </button>
  )
}

// A column body that registers itself as a droppable. This is what lets
// empty columns receive cross-container drops (the per-block useSortable
// hooks alone don't cover the empty case).
function ColumnDropZone({ containerId, isEmpty, className, children }) {
  const { setNodeRef, isOver } = useDroppable({
    id: containerId,
    data: { kind: 'container', containerId },
  })
  return (
    <div ref={setNodeRef} className={className} style={{
      minHeight: 120,
      outline: isOver ? '2px solid var(--c-primary)' : 'none',
      outlineOffset: -2,
      borderRadius: 8,
      background: isOver ? 'rgba(99,8,18,0.05)' : 'transparent',
      transition: 'background .12s, outline-color .12s',
    }}>
      {children}
    </div>
  )
}

// ── Data placeholder (gallery, hours, contact, find_us, etc.) ─

const DATA_BLOCK_LABELS = {
  gallery:        { title: 'Gallery',          hint: 'Pulls from images uploaded in the Gallery section.' },
  opening_hours:  { title: 'Opening hours',    hint: 'Pulled from your venue schedule. Switch to Manual in Opening hours if needed.' },
  find_us:        { title: 'Find us',          hint: 'Pulls from address + map fields in Find us.' },
  contact:        { title: 'Contact',          hint: 'Pulls from phone, email, and social links.' },
  reservations_widget: { title: 'Booking widget', hint: 'Embeds the live booking widget for this venue.' },
  menu_pdfs:      { title: 'PDF menus',        hint: 'Lists your uploaded menu PDFs as download links.' },
  allergens:      { title: 'Allergens',        hint: 'Allergen info — PDF download or structured table.' },
}

export function DataPlaceholderCanvas({ data, onChange, blockType }) {
  const meta = DATA_BLOCK_LABELS[blockType] || { title: blockType, hint: 'Pulled from your config at render time.' }
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  return (
    <section className="block" style={{
      paddingTop: 48, paddingBottom: 48,
      background: 'repeating-linear-gradient(45deg, rgba(99,8,18,0.025) 0 12px, transparent 12px 24px)',
      border: '1px dashed rgba(99,8,18,0.25)',
      borderRadius: 'var(--r-md, 8px)',
      margin: '0 24px',
    }}>
      <div style={{ ...innerContainerStyle(data.container, data.boxed_step), textAlign: 'center' }}>
        <InlineText
          as="h2"
          value={data.heading}
          onChange={set('heading')}
          placeholder={meta.title}
          style={{ fontFamily: 'var(--f-heading)', margin: '0 0 8px', color: 'var(--c-primary)' }}
        />
        <p style={{ margin: 0, color: 'var(--c-muted)', fontSize: 14 }}>
          {meta.title} · <em>{meta.hint}</em>
        </p>
      </div>
    </section>
  )
}

// ── Image picker pieces ──────────────────────────────────────

/** One picture chosen on the page itself. What went wrong is shown there, never in a browser pop-up. */
function useUpload(onChange, scope) {
  const api = useApi()
  const fileRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  // The block as it is when the picture arrives: words typed while a big one uploads stay.
  const latest = useRef(onChange)
  latest.current = onChange
  const take = url => { setUploadError(null); latest.current(url) }
  async function handleFiles(files) {
    if (!files?.[0] || uploading) return
    setUploading(true); setUploadError(null)
    try {
      const res = await api.upload('/website/upload', files[0], { kind: 'images', scope })
      take(res.url)
    } catch (e) {
      setUploadError(notUploaded(e))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  return { fileRef, handleFiles, uploading, uploadError, take }
}

function ImagePlaceholder({ onChange, scope }) {
  const { fileRef, handleFiles, uploading, uploadError, take } = useUpload(onChange, scope)
  const [pickerOpen, setPickerOpen] = useState(false)

  return (
    <div onClick={(e) => e.stopPropagation()} style={{
      width: '100%', minHeight: 220,
      background: 'rgba(0,0,0,0.04)',
      border: '2px dashed var(--c-border)',
      borderRadius: 'var(--r-md, 8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexDirection: 'column', gap: 12,
      color: 'var(--c-muted)',
    }}>
      <ImageIcon size={32} />
      <p style={{ margin: 0, fontSize: 14 }}>No picture yet</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => handleFiles(e.target.files)} />
        <button type="button" onClick={() => fileRef.current?.click()}
          style={pickerBtn} disabled={uploading}>
          {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {uploading ? 'Uploading' : 'Upload a picture'}
        </button>
        <button type="button" onClick={() => setPickerOpen(true)} style={pickerBtn}>
          <ImageIcon size={14} /> Choose one of yours
        </button>
      </div>
      {uploadError && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#b91c1c' }}>{uploadError}</p>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)}
        mode="picker" scope={scope} onPick={take} />
    </div>
  )
}

function ImagePicker({ label, url, onChange, scope, position = 'top-right' }) {
  const { fileRef, handleFiles, uploading, uploadError, take } = useUpload(onChange, scope)
  const [pickerOpen, setPickerOpen] = useState(false)

  const posStyle =
    position === 'bottom-right' ? { bottom: 16, right: 16 } :
    position === 'top-right'    ? { top: 16, right: 16 }    : { top: 16, left: 16 }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', ...posStyle,
        zIndex: 18, maxWidth: 'calc(100% - 32px)',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6,
        background: 'rgba(31,41,55,0.92)', color: '#fff',
        padding: '6px 8px', borderRadius: 6,
        fontSize: 12, fontWeight: 500,
      }}
    >
      <span style={{ opacity: 0.7 }}>{label}</span>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => handleFiles(e.target.files)} />
      <button type="button" style={floatBtn} onClick={() => fileRef.current?.click()} disabled={uploading}>
        {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} {uploading ? 'Uploading' : url ? 'Upload another' : 'Upload a picture'}
      </button>
      <button type="button" style={floatBtn} onClick={() => setPickerOpen(true)}>
        <ImageIcon size={12} /> Choose one of yours
      </button>
      {url && (
        <button type="button" style={{ ...floatBtn, color: '#fca5a5' }} onClick={() => take(null)}>
          Take off
        </button>
      )}
      {uploadError && <span role="alert" style={{ color: '#fca5a5' }}>{uploadError}</span>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)}
        mode="picker" scope={scope} onPick={take} />
    </div>
  )
}

const pickerBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  minHeight: 48, touchAction: 'manipulation',
  padding: '8px 14px',
  background: '#fff',
  color: '#374151',
  border: '1px solid #e5e7eb',
  borderRadius: 6,
  fontSize: 13, fontWeight: 500,
  cursor: 'pointer',
}

const floatBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  minHeight: 48, touchAction: 'manipulation',
  padding: '4px 12px',
  background: 'transparent',
  color: 'inherit',
  border: '1px solid rgba(255,255,255,0.2)',
  borderRadius: 4,
  fontSize: 12,
  cursor: 'pointer',
}
