// canvas/InlineRichText.jsx
//
// TipTap-powered rich text editor that renders inline in the canvas
// using public-site styles. While it is being written in, its keys (bold, a
// list, a link) show under the words, where they cover nothing that is
// written; under a long text they stay at the foot of the screen. The link
// key turns them into a link box (typed links go through typedLink() in
// shared/links.js: example.com gets https://, /menu, mailto: and tel: are
// kept), which stays while it is open though the editor has lost the focus
// to it.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Underline  from '@tiptap/extension-underline'
import LinkExt    from '@tiptap/extension-link'
import TextAlign  from '@tiptap/extension-text-align'
import {
  Bold, Italic, Underline as UnderlineIcon, List, ListOrdered,
  Heading2, Heading3, Quote, Link as LinkIcon, AlignLeft, AlignCenter, AlignRight,
} from 'lucide-react'
import { typedLink } from '@shared/links.js'

export function InlineRichText({
  value, onChange, placeholder, className, style,
  allowHeadings = true,
  onFocus, onBlur,
}) {
  const [focused, setFocused] = useState(false)
  // The link being typed (null: none).
  const [link, setLink] = useState(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: allowHeadings ? { levels: [2, 3] } : false }),
      Underline,
      LinkExt.configure({ openOnClick: false, autolink: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: value || '',
    onUpdate: ({ editor }) => onChange?.(editor.getHTML()),
    onFocus: () => { setFocused(true); onFocus?.() },
    onBlur:  () => { setFocused(false); onBlur?.() },
    editorProps: {
      attributes: { class: 'prose' },
    },
  })

  useEffect(() => {
    if (!editor) return
    if (value !== editor.getHTML()) editor.commands.setContent(value || '', false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  if (!editor) return null

  return (
    <div className={className} style={{ position: 'relative', ...(style || {}) }}>
      <EditorContent editor={editor} />
      {placeholder && editor.isEmpty && !focused && (
        <p style={{
          position: 'absolute', top: 0, left: 0, margin: 0,
          color: 'var(--c-muted)', opacity: 0.6, pointerEvents: 'none',
        }}>{placeholder}</p>
      )}
      {link !== null
        ? <LinkBar editor={editor} value={link} setValue={setLink} onDone={() => setLink(null)} />
        : focused && <FormatBar editor={editor} allowHeadings={allowHeadings} onLink={() => setLink(editor.getAttributes('link').href || '')} />}
    </div>
  )
}

const FONT = 'Figtree, system-ui, -apple-system, sans-serif'
const INK = '#1b2026'
const BAR = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, boxSizing: 'border-box',
  background: INK, color: '#fff', padding: 4, borderRadius: 16,
  boxShadow: '0 4px 14px rgba(0,0,0,0.25)', font: '500 15px/1.3 ' + FONT, letterSpacing: 'normal', textAlign: 'left',
}

// Under the words, over what comes after them, and at the foot of the screen
// while the end of the text is further down. It takes no room (a margin gives
// back its height), so the page doesn't move when the writing starts.
function Under({ children, ...rest }) {
  const box = useRef(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => { setHeight(box.current?.offsetHeight || 0) })
  return (
    <div ref={box} {...rest} onClick={e => e.stopPropagation()}
      style={{ position: 'sticky', bottom: 8, zIndex: 30, marginTop: 8, marginBottom: -(height + 8), width: 'max-content', maxWidth: 'max(100%, 262px)' }}>
      {children}
    </div>
  )
}

/**
 * The link box in place of the toolbar: the address, then Add (or Change),
 * Remove when the words are a link already, and Cancel. Enter adds, Escape
 * cancels; an empty box takes the link off.
 */
function LinkBar({ editor, value, setValue, onDone }) {
  const [bad, setBad] = useState(false)
  const had = editor.isActive('link')
  const close = () => { onDone(); editor.commands.focus() }
  const apply = () => {
    if (!value.trim()) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onDone(); return }
    const href = typedLink(value)
    if (!href) { setBad(true); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    onDone()
  }
  const word = { padding: '0 14px', minHeight: 48, borderRadius: 12, border: 'none', cursor: 'pointer', font: '600 15px/1 ' + FONT }
  return (
    <Under>
      <div style={{ ...BAR, width: 'min(520px, 86vw)', maxWidth: '100%', gap: 6, padding: 6 }} data-testid="rt-link-bar">
        <input autoFocus value={value} placeholder="example.com, /menu or mailto:" aria-label="Link address"
          onChange={e => { setValue(e.target.value); setBad(false) }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply() } else if (e.key === 'Escape') { e.preventDefault(); close() } }}
          style={{ flex: '1 1 200px', minWidth: 0, minHeight: 48, padding: '0 12px', borderRadius: 12, border: 'none', background: '#fff', color: INK, fontSize: 16 }}
          data-testid="rt-link-input" />
        <button type="button" onClick={apply} style={{ ...word, background: '#fff', color: INK }} data-testid="rt-link-apply">{had ? 'Change the link' : 'Add the link'}</button>
        {had && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onDone() }} style={{ ...word, background: '#3a424b', color: '#fff' }}>Take the link off</button>}
        <button type="button" onClick={close} style={{ ...word, background: 'transparent', color: '#fff' }}>Cancel</button>
        {bad && <span style={{ flexBasis: '100%', color: '#ffc9c4', fontSize: 14, padding: '0 6px 4px' }} role="alert" data-testid="rt-link-bad">Type a web address (example.com), a page of the site (/menu), mailto: or tel:.</span>}
      </div>
    </Under>
  )
}

function FormatBar({ editor, allowHeadings, onLink }) {
  const run = fn => () => fn(editor.chain().focus()).run()
  return (
    <Under onMouseDown={(e) => e.preventDefault()}>
      <div style={BAR} role="toolbar" aria-label="How the words look" data-testid="rt-bar">
        <Key icon={Bold} label="Bold" on={editor.isActive('bold')} onClick={run(c => c.toggleBold())} />
        <Key icon={Italic} label="Italic" on={editor.isActive('italic')} onClick={run(c => c.toggleItalic())} />
        <Key icon={UnderlineIcon} label="Underline" on={editor.isActive('underline')} onClick={run(c => c.toggleUnderline())} />
        {allowHeadings && (
          <>
            <Key icon={Heading2} label="Heading" on={editor.isActive('heading', { level: 2 })} onClick={run(c => c.toggleHeading({ level: 2 }))} />
            <Key icon={Heading3} label="Small heading" on={editor.isActive('heading', { level: 3 })} onClick={run(c => c.toggleHeading({ level: 3 }))} />
          </>
        )}
        <Key icon={List} label="List with dots" on={editor.isActive('bulletList')} onClick={run(c => c.toggleBulletList())} />
        <Key icon={ListOrdered} label="List with numbers" on={editor.isActive('orderedList')} onClick={run(c => c.toggleOrderedList())} />
        <Key icon={Quote} label="Quote" on={editor.isActive('blockquote')} onClick={run(c => c.toggleBlockquote())} />
        <Key icon={AlignLeft} label="Left" on={editor.isActive({ textAlign: 'left' })} onClick={run(c => c.setTextAlign('left'))} />
        <Key icon={AlignCenter} label="Middle" on={editor.isActive({ textAlign: 'center' })} onClick={run(c => c.setTextAlign('center'))} />
        <Key icon={AlignRight} label="Right" on={editor.isActive({ textAlign: 'right' })} onClick={run(c => c.setTextAlign('right'))} />
        <Key icon={LinkIcon} label="Link" on={editor.isActive('link')} onClick={onLink} />
      </div>
    </Under>
  )
}

function Key({ icon: Icon, label, on, onClick }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={on} className="touch-manipulation"
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      style={{
        width: 48, height: 48, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: on ? '#fff' : 'transparent', color: on ? INK : '#fff', border: 'none', borderRadius: 12, cursor: 'pointer',
      }}>
      <Icon size={20} aria-hidden="true" />
    </button>
  )
}
