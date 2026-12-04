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

import { useEffect, useRef, useState } from 'react'
import { useApi } from '@/lib/api'
import { Image as ImageIcon, Upload, Loader2 } from 'lucide-react'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { InlineText }      from './InlineText'
import { InlineRichText }  from './InlineRichText'
import { BlockInserter }   from './BlockInserter'
import { parentKey, tabKey } from '../blockTree'
import { innerContainerStyle } from '../boxedLayout'
import { headingLayout, styleObject } from '@shared/headingBlock.js'
import { ctaLayout } from '@shared/ctaBlock.js'
import { googleFontsUrl } from '@shared/fonts.js'

// ── Hero ─────────────────────────────────────────────────────
//
// Composable hero — eyebrow, dotted divider, centered logo with optional
// flourishes, rich-html heading (with inline <em> script accents), subheading,
// multiple CTAs. Mirrors api/src/views/site/blocks/hero.eta.

export function HeroCanvas({ data, onChange, selected }) {
  // Full screen is the screen's height, as on the site (hero.eta).
  const heightMap = { small: '320px', medium: '520px', large: '680px', full: '100vh' }
  const minH = heightMap[data.height || 'medium']
  const align = data.align === 'left' ? 'flex-start' : 'center'
  const textAlign = data.align === 'left' ? 'left' : 'center'
  const overlay = data.overlay_opacity ?? 0.4
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  // Background style
  const bgStyle = data.bg_style || 'image'
  let background, darkText = false
  if (bgStyle === 'image' && data.image_url) {
    background = `url('${data.image_url}') center/cover no-repeat`
  } else if (bgStyle === 'gradient') {
    background = 'linear-gradient(135deg, var(--c-primary), var(--c-accent))'
  } else if (bgStyle === 'surface') {
    background = 'var(--c-surface)'
    darkText = true
  } else if (bgStyle === 'transparent') {
    background = 'transparent'
    darkText = true
  } else {
    // Image style without an image set yet: the theme gradient, as hero.eta.
    background = 'linear-gradient(135deg, var(--c-primary), var(--c-accent))'
  }
  const fg = darkText ? 'var(--c-text)' : '#fff'

  const logoSizeMap = { small: 180, medium: 240, large: 320 }
  const logoSize = logoSizeMap[data.logo_size || 'medium']
  const ctas = Array.isArray(data.ctas) ? data.ctas : []
  const headingHtml = data.heading_html && data.heading_html.trim() ? data.heading_html : null

  return (
    <section
      className="block hero"
      style={{
        position: 'relative',
        minHeight: minH,
        display: 'flex',
        alignItems: 'center',
        justifyContent: align,
        color: fg,
        background,
      }}
    >
      {/* Inline accent style — applies to <em> in heading_html */}
      <style>{`
        .pcf-hero-heading em {
          font-family: 'Caveat', var(--f-heading), cursive;
          font-style: normal; font-weight: 600;
          color: ${darkText ? 'var(--c-primary)' : '#fff'};
          font-size: 1.15em;
          letter-spacing: 0;
        }
      `}</style>

      {bgStyle === 'image' && data.image_url && overlay > 0 && (
        <div style={{ position: 'absolute', inset: 0, background: `rgba(0,0,0,${overlay})` }} />
      )}

      <div style={{ ...innerContainerStyle(data.container, data.boxed_step), position: 'relative', textAlign, paddingTop: 64, paddingBottom: 64 }}>
        {data.eyebrow_text && (
          <div style={{
            fontFamily: 'var(--f-body), sans-serif', textTransform: 'uppercase',
            letterSpacing: '0.18em', fontSize: '0.72rem', fontWeight: 500,
            color: darkText ? 'var(--c-primary)' : '#fff', opacity: 0.85,
            marginBottom: 8,
          }}>{data.eyebrow_text}</div>
        )}

        {data.show_dotted_divider && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: 14, margin: '12px 0', color: darkText ? 'var(--c-primary)' : '#fff',
          }}>
            <span style={{ flex: 1, maxWidth: 80, height: 1, background: 'currentColor', opacity: 0.4 }} />
            <span style={{ width: 3, height: 3, background: 'currentColor', borderRadius: '50%', opacity: 0.6 }} />
            <span style={{ width: 5, height: 5, background: 'currentColor', borderRadius: '50%' }} />
            <span style={{ width: 3, height: 3, background: 'currentColor', borderRadius: '50%', opacity: 0.6 }} />
            <span style={{ flex: 1, maxWidth: 80, height: 1, background: 'currentColor', opacity: 0.4 }} />
          </div>
        )}

        {(data.logo_url || data.flourish_left_url || data.flourish_right_url) && (
          <div style={{
            display: 'flex', justifyContent: 'center', alignItems: 'center',
            gap: 24, margin: '20px 0 30px', position: 'relative',
          }}>
            {data.flourish_left_url && (
              <img src={data.flourish_left_url} alt=""
                style={{ width: 60, height: 'auto', opacity: 0.5 }} />
            )}
            {data.logo_url && (
              <img src={data.logo_url} alt=""
                style={{ width: logoSize, height: logoSize, objectFit: 'contain' }} />
            )}
            {data.flourish_right_url && (
              <img src={data.flourish_right_url} alt=""
                style={{ width: 60, height: 'auto', opacity: 0.5, transform: 'scaleX(-1)' }} />
            )}
          </div>
        )}

        {headingHtml ? (
          <h1 className="pcf-hero-heading"
            style={{
              fontFamily: 'var(--f-heading)', fontSize: 'clamp(32px, 5vw, 64px)',
              margin: '0 0 16px', letterSpacing: '-0.02em', lineHeight: 1.05,
              fontWeight: 400, color: fg,
            }}
            dangerouslySetInnerHTML={{ __html: headingHtml }} />
        ) : (
          <InlineText as="h1"
            value={data.heading}
            onChange={set('heading')}
            placeholder="Welcome"
            style={{
              fontFamily: 'var(--f-heading)',
              fontSize: 'clamp(32px, 5vw, 64px)',
              margin: '0 0 16px',
              letterSpacing: '-0.02em',
              lineHeight: 1.05,
              fontWeight: 400,
              color: fg,
            }} />
        )}

        <InlineText as="p" multiline
          value={data.subheading}
          onChange={set('subheading')}
          placeholder={selected ? 'Add a tagline' : ''}
          style={{
            fontSize: 'clamp(16px, 1.6vw, 22px)',
            maxWidth: 640,
            margin: data.align === 'left' ? '0' : '0 auto 24px',
            opacity: 0.95, lineHeight: 1.5,
            color: darkText ? 'var(--c-muted)' : '#fff',
          }} />

        {ctas.length > 0 && (
          <div style={{
            display: 'flex', gap: 14, justifyContent: data.align === 'left' ? 'flex-start' : 'center',
            flexWrap: 'wrap', marginTop: 24,
          }}>
            {ctas.map((cta, i) => {
              const isPrimary = cta.style !== 'secondary'
              const onLight = darkText
              const bg     = isPrimary ? (onLight ? 'var(--c-primary)' : '#fff') : 'transparent'
              const color  = isPrimary ? (onLight ? '#fff' : 'var(--c-primary)') : (onLight ? 'var(--c-primary)' : '#fff')
              const border = isPrimary ? '1px solid transparent' : (onLight ? '1px solid var(--c-primary)' : '1px solid #fff')
              return (
                <span key={i} style={{
                  display: 'inline-flex', alignItems: 'center', gap: 10,
                  background: bg, color, border,
                  padding: '14px 28px', borderRadius: 999,
                  fontSize: '0.95rem', fontWeight: 500,
                }}>{cta.text || '(button)'}</span>
              )
            })}
          </div>
        )}
      </div>
      {selected && bgStyle === 'image' && (
        <ImagePicker label="Background image" url={data.image_url} onChange={set('image_url')} scope="website:hero" position="bottom-right" />
      )}
    </section>
  )
}

// ── Text (rich) ──────────────────────────────────────────────

export function TextCanvas({ data, onChange }) {
  const widthMap = { narrow: 700, normal: 980, wide: 1200 }
  const maxW = widthMap[data.max_width || 'normal']
  const bg = data.background === 'surface' ? 'var(--c-surface)'
           : data.background === 'accent'  ? 'var(--c-accent)'
           : 'transparent'
  const color = data.background === 'accent' ? '#fff' : 'inherit'
  const set = (k) => (v) => onChange({ ...data, [k]: v })

  return (
    <section className="block" style={{ background: bg, color, paddingTop: 48, paddingBottom: 48 }}>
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
    <section className="block" style={{ paddingTop: 32, paddingBottom: 32 }}>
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
  const c = ctaLayout(data)
  const st = Object.fromEntries(Object.entries(c.styles).map(([k, v]) => [k, styleObject(v)]))
  useBlockFont(c.fontNames.heading)
  useBlockFont(c.fontNames.text)
  useBlockFont(c.fontNames.button)
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []
  const hasHeading = !!String(data.heading || '').trim()
  const empty = !hasHeading && !String(data.subheading || '').trim() && !ctas.some(b => String(b?.text || '').trim())
  const sides = c.iconPlace === 'sides' && hasHeading
  const above = c.iconPlace === 'above' || (c.iconPlace === 'sides' && !hasHeading)
  // Picked a picture but hasn't added one yet: an upload box where it will go.
  const awaitingImage = data.visual === 'image' && !c.imageUrl

  function patchCta(i, patch) {
    const next = ctas.slice(); next[i] = { ...next[i], ...patch }
    set('ctas')(next)
  }
  const icon = (style) => c.iconIsOwn
    ? <img src={c.iconSrc} alt="" style={style} />
    : <span aria-hidden="true" style={style} />
  const heading = (style) => (
    <InlineText as="h2" value={data.heading} onChange={set('heading')} placeholder="Heading" style={style} />
  )
  const media = c.imageUrl
    ? <div style={st.media}><img src={c.imageUrl} alt="" style={st.image} /></div>
    : awaitingImage ? <div style={st.media}><ImagePlaceholder onChange={set('image_url')} scope="website:cta_strip" /></div> : null
  const twoColumns = !!media

  const body = (
    <div style={st.body}>
      {above && icon(st.iconAbove)}
      {sides ? (
        <div style={st.headingRow}>
          {icon(st.iconSide)}
          {heading(st.headingInRow)}
          {icon(st.iconSideRight)}
        </div>
      ) : heading(st.heading)}
      {(data.subheading || selected) && (
        <InlineText as="p" multiline value={data.subheading} onChange={set('subheading')}
          placeholder="A line of text (optional)" style={st.sub} />
      )}
      {(ctas.length > 0 || selected) && (
        <div style={st.buttons}>
          {(ctas.length > 0 ? ctas : [{ text: '', link: '', style: 'primary' }]).map((cta, i) => (
            <InlineText
              key={i}
              as="span"
              value={cta.text}
              onChange={(v) => (ctas.length > 0 ? patchCta(i, { text: v }) : set('ctas')([{ text: v, link: '#reservations', style: 'primary' }]))}
              placeholder="Button label"
              style={{ ...(cta.style === 'secondary' ? st.buttonSecondary : st.buttonPrimary), minWidth: 80 }}
            />
          ))}
        </div>
      )}
      {empty && (
        <p style={{ margin: '12px 0 0', fontSize: 13, opacity: 0.85 }}>
          Not shown on your site until it has a heading, a line of text or a button.
        </p>
      )}
    </div>
  )

  return (
    <section className="block" style={st.section}>
      <div style={{ ...st.inner, ...(twoColumns && data.container !== 'full' && data.container !== 'wide' ? { maxWidth: 'var(--cw, 1100px)' } : {}) }}>
        {twoColumns ? (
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

function useBlockFont(name) {
  useEffect(() => {
    const href = name ? googleFontsUrl([name]) : null
    if (!href || document.querySelector(`link[data-maca-font="${name}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.dataset.macaFont = name
    document.head.appendChild(link)
  }, [name])
}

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
  if (data.style === 'space') {
    return <div aria-hidden="true" style={{ height: v }} />
  }
  return (
    <div aria-hidden="true" style={{ padding: `${v} 24px` }}>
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
    <section className="block" style={{ paddingTop: 48, paddingBottom: 48 }}>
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
              padding: '14px 18px',
              position: 'relative',
            }}>
              <InlineText
                as="div"
                value={it.q}
                onChange={(v) => setItem(i, { q: v })}
                placeholder="Question?"
                style={{ fontWeight: 600 }}
              />
              <InlineText
                as="div"
                multiline
                value={it.a}
                onChange={(v) => setItem(i, { a: v })}
                placeholder="Answer"
                style={{ marginTop: 10, color: 'var(--c-muted)', lineHeight: 1.6 }}
              />
              {selected && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); removeItem(i) }}
                  style={{
                    position: 'absolute', top: 6, right: 6,
                    background: 'transparent', border: 'none',
                    color: '#9ca3af', cursor: 'pointer',
                    fontSize: 11,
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

export function ColumnsCanvas({
  data, onChange, selected,
  parentBlockId, onAddInColumn, renderChild,
}) {
  const cols = Array.isArray(data.columns) ? data.columns : []
  const gapMap = { tight: 16, normal: 32, wide: 56 }
  const gap = gapMap[data.gap || 'normal']
  const alignMap = { top: 'flex-start', center: 'center', bottom: 'flex-end', stretch: 'stretch' }
  const alignItems = alignMap[data.align || 'top']
  const stackBp = data.stackOn === 'tablet' ? 900 : data.stackOn === 'never' ? 0 : 700
  const bg = data.background === 'surface' ? 'var(--c-surface)'
           : data.background === 'accent'  ? 'var(--c-accent)'
           : 'transparent'
  const fg = data.background === 'accent' ? '#fff' : 'inherit'

  return (
    <section className="block columns-block" style={{
      background: bg, color: fg,
      paddingTop: 48, paddingBottom: 48,
    }}>
      <div style={innerContainerStyle(data.container, data.boxed_step)}>
        <div className="columns-grid" style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols.length}, 1fr)`,
          gap, alignItems,
        }}>
          {cols.map((col) => {
            const colBlocks = col.blocks || []
            const parentRef = { kind: 'column', blockId: parentBlockId, columnId: col.id }
            const containerId = parentKey(parentRef)
            return (
              <ColumnDropZone key={col.id}
                containerId={containerId}
                isEmpty={colBlocks.length === 0}
              >
                <SortableContext id={containerId} items={colBlocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
                  {colBlocks.length === 0 ? (
                    <BlockInserter nested mode="empty" onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
                  ) : (
                    <>
                      <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, 0, k)} />
                      {colBlocks.map((child, i) => (
                        <div key={child.id}>
                          {renderChild(child, parentRef, i, colBlocks.length)}
                          <BlockInserter nested onPick={(k) => onAddInColumn?.(parentRef, i + 1, k)} />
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
      <style>{`
        @media (max-width: ${stackBp}px) {
          .columns-block .columns-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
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
  const bg = data.background === 'surface' ? 'var(--c-surface)'
           : data.background === 'accent'  ? 'var(--c-accent)'
           : 'transparent'
  const fg = data.background === 'accent' ? '#fff' : 'inherit'
  const justify = data.align === 'left' ? 'flex-start' : 'center'

  const blocks = active?.blocks || []
  const parentRef = active ? { kind: 'column', blockId: parentBlockId, columnId: active.id } : null
  const containerId = parentRef ? parentKey(parentRef) : null

  return (
    <section className="block" style={{ background: bg, color: fg, paddingTop: 48, paddingBottom: 48 }}>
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
function ColumnDropZone({ containerId, isEmpty, children }) {
  const { setNodeRef, isOver } = useDroppable({
    id: containerId,
    data: { kind: 'container', containerId },
  })
  return (
    <div ref={setNodeRef} style={{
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
  reservations_widget: { title: 'Reservations widget', hint: 'Embeds the live reservations widget for this venue.' },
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

function ImagePlaceholder({ onChange, scope }) {
  const api = useApi()
  const fileRef = useRef(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [uploading, setUploading]   = useState(false)
  const [uploadError, setUploadError] = useState(null)   // shown on the picker, never a browser pop-up

  async function handleFiles(files) {
    if (!files?.[0]) return
    setUploading(true); setUploadError(null)
    try {
      const res = await api.upload('/website/upload', files[0], { kind: 'images', scope })
      onChange(res.url)
    } catch (e) {
      setUploadError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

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
      <p style={{ margin: 0, fontSize: 14 }}>No image yet</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => handleFiles(e.target.files)} />
        <button type="button" onClick={() => fileRef.current?.click()}
          style={pickerBtn} disabled={uploading}>
          {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload
        </button>
        <button type="button" onClick={() => setPickerOpen(true)} style={pickerBtn}>
          <ImageIcon size={14} /> Library
        </button>
      </div>
      {uploadError && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#b91c1c' }}>{uploadError}</p>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)}
        mode="picker" scope={scope} onPick={(picked) => onChange(picked)} />
    </div>
  )
}

function ImagePicker({ label, url, onChange, scope, position = 'top-right' }) {
  const api = useApi()
  const fileRef = useRef(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [uploading, setUploading]   = useState(false)
  const [uploadError, setUploadError] = useState(null)   // shown on the picker, never a browser pop-up

  async function handleFiles(files) {
    if (!files?.[0]) return
    setUploading(true); setUploadError(null)
    try {
      const res = await api.upload('/website/upload', files[0], { kind: 'images', scope })
      onChange(res.url)
    } catch (e) {
      setUploadError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const posStyle =
    position === 'bottom-right' ? { bottom: 16, right: 16 } :
    position === 'top-right'    ? { top: 16, right: 16 }    : { top: 16, left: 16 }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute', ...posStyle,
        zIndex: 18,
        display: 'flex', alignItems: 'center', gap: 6,
        background: 'rgba(31,41,55,0.92)', color: '#fff',
        padding: '6px 8px', borderRadius: 6,
        fontSize: 12, fontWeight: 500,
      }}
    >
      <span style={{ opacity: 0.7 }}>{label}</span>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => handleFiles(e.target.files)} />
      <button type="button" style={floatBtn} onClick={() => fileRef.current?.click()} disabled={uploading}>
        {uploading ? <Loader2 size={12} /> : <Upload size={12} />} {url ? 'Replace' : 'Upload'}
      </button>
      <button type="button" style={floatBtn} onClick={() => setPickerOpen(true)}>
        <ImageIcon size={12} /> Library
      </button>
      {url && (
        <button type="button" style={{ ...floatBtn, color: '#fca5a5' }} onClick={() => onChange(null)}>
          Remove
        </button>
      )}
      {uploadError && <span role="alert" style={{ color: '#fca5a5' }}>{uploadError}</span>}
      <MediaLibraryModal open={pickerOpen} onClose={() => setPickerOpen(false)}
        mode="picker" scope={scope} onPick={(picked) => onChange(picked)} />
    </div>
  )
}

const pickerBtn = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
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
  padding: '4px 8px',
  background: 'transparent',
  color: 'inherit',
  border: '1px solid rgba(255,255,255,0.2)',
  borderRadius: 4,
  fontSize: 12,
  cursor: 'pointer',
}
