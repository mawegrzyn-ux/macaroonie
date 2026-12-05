// canvas/InlineAccentText.jsx
//
// In-place editing of a heading whose accent words are in italics (the
// hero's heading_html, website builder step E2): one line of words where
// Ctrl+I (Cmd+I) puts the selected words in the accent style. What is kept
// is heroHeadingHtml() (shared/heroBlock.js), the rule the site draws with:
// words, <em> and line breaks, nothing else. Like InlineText, the words on
// screen are only replaced while the heading isn't being typed in.

import { useEffect, useRef } from 'react'
import { heroHeadingHtml } from '@shared/heroBlock.js'

const plain = html => String(html || '').replace(/<[^>]*>/g, '').trim()

export function InlineAccentText({ as: Tag = 'h1', html, onChange, placeholder, className, style }) {
  const ref = useRef(null)
  const read = el => heroHeadingHtml(el.innerHTML)

  useEffect(() => {
    const el = ref.current
    if (!el || document.activeElement === el) return
    const clean = heroHeadingHtml(html)
    if (el.innerHTML !== clean) el.innerHTML = clean
  }, [html])

  return (
    <Tag
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      data-pcf-placeholder={!plain(html) ? (placeholder || '') : null}
      title="Ctrl+I puts the selected words in the accent style"
      className={className}
      style={style}
      onInput={e => onChange?.(read(e.currentTarget))}
      onBlur={e => {
        const clean = read(e.currentTarget)
        // The browser writes <i> for italics: shown as the site does, <em>.
        if (e.currentTarget.innerHTML !== clean) e.currentTarget.innerHTML = clean
        onChange?.(clean)
      }}
      onPaste={e => {
        e.preventDefault()
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r?\n/g, ' '))
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); return }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'i') {
          e.preventDefault()
          document.execCommand('italic')
          onChange?.(read(e.currentTarget))
        }
      }}
    />
  )
}

/** The heading's words without tags, for the block's plain heading field. */
export function accentPlain(html) {
  const el = typeof document !== 'undefined' ? document.createElement('div') : null
  if (!el) return plain(html)
  el.innerHTML = heroHeadingHtml(html)
  return (el.textContent || '').trim()
}
