// canvas/InlineText.jsx
//
// Plain-text inline editor for headings, subheadings, button labels.
// Renders as the underlying tag (h1/h2/p/span/...) so styles flow
// through naturally from the public-site CSS variables.
//
// Single-line by default. Pass `multiline` for fields like a hero
// subheading where wrapping is expected. Single-line mode strips
// pasted newlines and blocks Enter. Pass `lineBreaks` (with multiline)
// for a field whose new lines are kept and drawn (a FAQ answer): it reads
// and writes innerText, which turns the line breaks Enter adds into "\n"
// (textContent drops them, running the lines together).

import { useEffect, useRef } from 'react'

export function InlineText({
  as: Tag = 'span',
  value,
  onChange,
  placeholder,
  multiline = false,
  lineBreaks = false,
  className,
  style,
  onFocus,
  onBlur,
  ...rest   // data-* attributes (data-btn: a button, step D2)
}) {
  const ref = useRef(null)
  const read = el => (lineBreaks ? el.innerText : el.textContent) || ''

  // Sync external `value` into the DOM only when it actually differs from
  // what's already there — otherwise typing causes the caret to jump back
  // to the start because we'd be replacing the node's text on every keystroke.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (document.activeElement === el) return
    if (read(el) === (value || '')) return
    if (lineBreaks) el.innerText = value || ''
    else el.textContent = value || ''
  }, [value, lineBreaks])

  return (
    <Tag
      {...rest}
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      data-pcf-placeholder={!value ? (placeholder || '') : null}
      className={className}
      style={style}
      onFocus={onFocus}
      onBlur={(e) => {
        // Only what was typed is a change: tapping in and out leaves the page as it was.
        if (read(e.currentTarget) !== (value || '')) onChange?.(read(e.currentTarget))
        onBlur?.()
      }}
      onInput={(e) => onChange?.(read(e.currentTarget))}
      onPaste={(e) => {
        e.preventDefault()
        const text = e.clipboardData.getData('text/plain')
        const cleaned = multiline ? text : text.replace(/\r?\n/g, ' ')
        document.execCommand('insertText', false, cleaned)
      }}
      onKeyDown={(e) => {
        if (!multiline && e.key === 'Enter') e.preventDefault()
      }}
    />
  )
}
