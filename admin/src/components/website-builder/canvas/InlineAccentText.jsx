// canvas/InlineAccentText.jsx
//
// In-place editing of a heading whose accent words are in italics (the
// hero's heading_html, website builder step E2): one line of words where
// Ctrl+I (Cmd+I) puts the selected words in the accent style. What is kept
// is heroHeadingHtml() (shared/heroBlock.js), the rule the site draws with:
// words, <em> and line breaks, nothing else. Like InlineText, the words on
// screen are only replaced while the heading isn't being typed in.
// While it is being typed in, an Accent words button above it does what
// Ctrl+I does, for a tablet with no keyboard. The block's settings use it as a
// box too: `below` puts the button under it, `lines` lets Enter start a new
// line, `label` names it.

import { useEffect, useRef, useState } from 'react'
import { Italic } from 'lucide-react'
import { heroHeadingHtml } from '@shared/heroBlock.js'

const plain = html => String(html || '').replace(/<[^>]*>/g, '').trim()

export function InlineAccentText({ as: Tag = 'h1', html, onChange, placeholder, className, style, below = false, lines = false, label }) {
  const ref = useRef(null)
  const range = useRef(null)
  const [bar, setBar] = useState(null)   // { top, left } while it is typed in
  const read = el => heroHeadingHtml(el.innerHTML)
  const placeBar = el => setBar({ top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight, left: el.offsetLeft })

  // The last selection in the heading, put back before the button's command:
  // a tap on the button can take the selection away on some tablets.
  useEffect(() => {
    if (!bar) return
    const keep = () => {
      const sel = document.getSelection()
      if (sel?.rangeCount && ref.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange()
    }
    document.addEventListener('selectionchange', keep)
    return () => document.removeEventListener('selectionchange', keep)
  }, [bar])

  function accent() {
    const el = ref.current
    if (!el) return
    if (document.activeElement !== el) el.focus()
    if (range.current) { const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(range.current) }
    document.execCommand('italic')
    onChange?.(read(el))
  }

  useEffect(() => {
    const el = ref.current
    if (!el || document.activeElement === el) return
    const clean = heroHeadingHtml(html)
    if (el.innerHTML !== clean) el.innerHTML = clean
  }, [html])

  return (
    <>
    {bar && (
      <div data-testid="accent-bar" onMouseDown={e => e.preventDefault()} onClick={e => e.stopPropagation()}
        style={{
          position: 'absolute', top: below ? bar.bottom + 6 : Math.max(0, bar.top - 56), left: bar.left, zIndex: 30,
          display: 'flex', background: '#1b2026', borderRadius: 14, padding: 4,
          boxShadow: '0 4px 12px rgba(0,0,0,0.18)', fontFamily: 'system-ui, -apple-system, sans-serif',
        }}>
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={accent}
          title="Select words, then tap to put them in the accent style (Ctrl+I)"
          className="touch-manipulation"
          style={{
            minHeight: 48, padding: '0 14px', display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'transparent', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer',
            fontSize: 15, fontWeight: 600, fontStyle: 'normal', textTransform: 'none', letterSpacing: 'normal',
          }}>
          <Italic size={18} aria-hidden="true" /> Accent words
        </button>
      </div>
    )}
    <Tag
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      data-pcf-placeholder={!plain(html) ? (placeholder || '') : null}
      {...(label ? { role: 'textbox', 'aria-label': label, 'aria-multiline': lines } : {})}
      title="Ctrl+I puts the selected words in the accent style"
      className={className}
      style={style}
      onInput={e => { onChange?.(read(e.currentTarget)); if (below) placeBar(e.currentTarget) }}
      onFocus={e => placeBar(e.currentTarget)}
      onBlur={e => {
        setBar(null)
        const clean = read(e.currentTarget)
        // The browser writes <i> for italics: shown as the site does, <em>.
        if (e.currentTarget.innerHTML !== clean) e.currentTarget.innerHTML = clean
        // Only what was typed is a change: tapping in and out leaves the page as it was.
        if (clean !== heroHeadingHtml(html)) onChange?.(clean)
      }}
      onPaste={e => {
        e.preventDefault()
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r?\n/g, ' '))
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (lines) document.execCommand('insertLineBreak')
          return
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'i') {
          e.preventDefault()
          document.execCommand('italic')
          onChange?.(read(e.currentTarget))
        }
      }}
    />
    </>
  )
}

/** The heading's words without tags, for the block's plain heading field. */
export function accentPlain(html) {
  const el = typeof document !== 'undefined' ? document.createElement('div') : null
  if (!el) return plain(html)
  // A new line is a space between two words here.
  el.innerHTML = heroHeadingHtml(html).replace(/<br>/g, ' ')
  return (el.textContent || '').replace(/ {2,}/g, ' ').trim()
}
