// components/emails/RichText.jsx (emails)
//
// A text or footer block's words in the guest email designer (the email
// designer's spec 2.4 and 4.4): TipTap, with only what RICH_TEXT
// (shared/emailRichText.js) allows. Paragraphs, two heading sizes, bold,
// italic, underline, bullet and numbered lists (an item holds paragraphs, no
// list inside), links and fields. No images, colours, sizes, alignment,
// code, quotes or tables: the block has its own settings.
//
// The words are kept as TipTap's JSON (block.data.doc), never as HTML. A
// field is an inline node shown as a chip with its label and copied as
// {key}; typing {guest_name} makes the chip when the email has that field
// (an unknown key stays words, and the checks call it out). A link's address
// is one of the email's link fields ({manage_link}) or a typed address
// typedLink() takes (shared/links.js): isAllowedUri refuses anything else,
// for setLink, pasted HTML and drawing alike. Pasted content keeps only what
// the editor knows, and the server cleans the tree again (cleanRichText()).
// The link and field choices are rows under the toolbar, never a browser
// pop-up (design rule 4).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, EditorContent, Node, InputRule, mergeAttributes } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import ListItem from '@tiptap/extension-list-item'
import Underline from '@tiptap/extension-underline'
import Link from '@tiptap/extension-link'
import {
  Bold, Italic, Underline as UnderlineIcon, Heading2, Heading3, List, ListOrdered, Link2, Braces, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { typedLink } from '@shared/links.js'
import { LINK_FIELD, TYPED_FIELD, fieldOf } from '@shared/emailRichText.js'
import { fieldMap } from '@shared/emailDesign.js'
import { FieldPicker, WORD_TYPES } from './FieldPicker'

/** Whether an address is one of the email's link fields, written {key}. */
export function isLinkField(url, fields) {
  const m = LINK_FIELD.exec(String(url ?? '').trim())
  return !!m && (fields || []).some(f => f.key === m[1] && f.type === 'link')
}

// The field node: an inline atom with its key. Its chip shows the field's
// label (labels), red when the key isn't one of the email's.
function fieldNode(fields) {
  const byKey = fieldMap(fields)
  return Node.create({
    name: 'field',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return {
        key: {
          default: null,
          parseHTML: el => el.getAttribute('data-field'),
          renderHTML: attrs => ({ 'data-field': attrs.key }),
        },
      }
    },
    parseHTML() { return [{ tag: 'span[data-field]' }] },
    renderHTML({ node, HTMLAttributes }) {
      return ['span', mergeAttributes(HTMLAttributes), '{' + node.attrs.key + '}']
    },
    renderText({ node }) { return '{' + node.attrs.key + '}' },
    addNodeView() {
      return ({ node }) => {
        const def = fieldOf(byKey, node.attrs.key)
        const dom = document.createElement('span')
        dom.contentEditable = 'false'
        dom.dataset.field = node.attrs.key
        dom.title = '{' + node.attrs.key + '}'
        dom.className = cn('inline-block rounded border px-1.5 mx-0.5 text-[0.85em] font-medium leading-snug align-baseline',
          def ? 'bg-primary/10 text-primary border-primary/30' : 'bg-destructive/10 text-destructive border-destructive/40')
        dom.textContent = def ? def.label : '{' + node.attrs.key + '}'
        return { dom }
      }
    },
    addInputRules() {
      return [new InputRule({
        // {key} just typed, not after a second brace.
        find: TYPED_FIELD,
        handler: ({ state, range, match }) => {
          if (!fieldOf(byKey, match[1])) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ key: match[1] }))
        },
      })]
    },
  })
}

/**
 * @param doc       the TipTap JSON (block.data.doc)
 * @param onChange  (doc) => void, on every change
 * @param fields    the email's fields (the kind's, or the look's)
 * @param readOnly  View only: the words can be read, not changed (no toolbar)
 * @param busy      Pepper is writing: the words can't be changed for now, and
 *                  the toolbar stays where it is, greyed out, so nothing under
 *                  it moves
 */
export function RichText({ doc, onChange, fields, readOnly = false, busy = false, label = 'Words', testId }) {
  const locked = readOnly || busy
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  // The last tree given or sent: a doc from outside (Reset) that differs is
  // loaded into the editor.
  const last = useRef(JSON.stringify(doc ?? null))
  const [row, setRow] = useState(null)    // 'link' | 'field' | null
  const [address, setAddress] = useState('')
  const [refused, setRefused] = useState(false)

  const extensions = useMemo(() => [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, listItem: false,
    }),
    ListItem.extend({ content: 'paragraph+' }),
    Underline,
    Link.configure({
      openOnClick: false, autolink: false, linkOnPaste: false,
      isAllowedUri: url => isLinkField(url, fields) || !!typedLink(url),
    }),
    fieldNode(fields),
  // The editor is made once: a new email or block remounts this component.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [])

  const editor = useEditor({
    extensions,
    content: doc,
    editable: !locked,
    editorProps: { attributes: { 'aria-label': label, 'aria-multiline': 'true', role: 'textbox' } },
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON()
      last.current = JSON.stringify(json)
      changeRef.current?.(json)
    },
  })

  useEffect(() => {
    if (!editor) return
    const s = JSON.stringify(doc ?? null)
    if (s === last.current) return
    last.current = s
    editor.commands.setContent(doc, false)
  }, [doc, editor])

  // No update event: a saved doc read back by the editor differs from the
  // stored JSON in key order and default attributes, and would mark the
  // email as changed when nothing was.
  useEffect(() => { editor?.setEditable(!locked, false) }, [editor, locked])

  if (!editor) return null

  const linkFields = (fields || []).filter(f => f.type === 'link')

  function openLink() {
    if (row === 'link') { setRow(null); return }
    const href = editor.getAttributes('link').href || ''
    setAddress(LINK_FIELD.test(href) ? '' : href)
    setRefused(false)
    setRow('link')
  }

  // A link on the words picked; with none picked and not in a link, the
  // words go in linked (the field's label, or the address).
  function applyLink(href, words) {
    const chain = editor.chain().focus()
    const { empty } = editor.state.selection
    if (empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: words, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      chain.extendMarkRange('link').setLink({ href }).run()
    }
    setRow(null)
  }

  function applyTyped() {
    const t = typedLink(address)
    if (!t) { setRefused(true); return }
    applyLink(t, address.trim())
  }

  return (
    <div className="border rounded-md bg-background" data-testid={testId}>
      {!readOnly && (
        <fieldset disabled={busy} className={cn('min-w-0 m-0 p-0 border-0', busy && 'opacity-50')} data-testid={testId && testId + '-tools'}>
        <div className="flex flex-wrap items-center gap-0.5 border-b px-1 py-1 bg-muted/30" role="toolbar" aria-label={label + ': styles'}>
          <ToolBtn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} title="Bold"><Bold className="w-4 h-4" /></ToolBtn>
          <ToolBtn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} title="Italic"><Italic className="w-4 h-4" /></ToolBtn>
          <ToolBtn active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} title="Underline"><UnderlineIcon className="w-4 h-4" /></ToolBtn>
          <Sep />
          <ToolBtn active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} title="Large heading"><Heading2 className="w-4 h-4" /></ToolBtn>
          <ToolBtn active={editor.isActive('heading', { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} title="Small heading"><Heading3 className="w-4 h-4" /></ToolBtn>
          <Sep />
          <ToolBtn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} title="Bullet list"><List className="w-4 h-4" /></ToolBtn>
          <ToolBtn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} title="Numbered list"><ListOrdered className="w-4 h-4" /></ToolBtn>
          <Sep />
          <ToolBtn active={editor.isActive('link') || row === 'link'} onClick={openLink} title="Link"><Link2 className="w-4 h-4" /></ToolBtn>
          <ToolBtn active={row === 'field'} onClick={() => setRow(r => (r === 'field' ? null : 'field'))} title="Insert field"><Braces className="w-4 h-4" /></ToolBtn>
        </div>
        </fieldset>
      )}

      {row === 'link' && (
        <div className="border-b p-2 space-y-2" data-testid="rich-link-row">
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold flex-1">Link the words to</p>
            <button type="button" onClick={() => setRow(null)} aria-label="Close the link choice"
              className="w-12 h-12 inline-flex items-center justify-center rounded text-muted-foreground hover:bg-accent touch-manipulation">
              <X className="w-4 h-4" />
            </button>
          </div>
          {linkFields.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {linkFields.map(f => (
                <button key={f.key} type="button" data-field={f.key} onClick={() => applyLink('{' + f.key + '}', f.label)}
                  className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
                  <Link2 className="w-3.5 h-3.5" />{f.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-1">
            <input value={address} onChange={e => { setAddress(e.target.value); setRefused(false) }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyTyped() } }}
              placeholder="or type an address: https://..., mailto: or tel:" aria-label="Or type an address"
              className="flex-1 min-w-0 h-12 border rounded-md px-3 text-sm bg-background touch-manipulation" />
            <button type="button" onClick={applyTyped} disabled={!address.trim()}
              className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 touch-manipulation">
              Link
            </button>
          </div>
          {refused && <p className="text-xs text-destructive">That isn't a link we can send: type a web address (https://...), mailto: or tel:.</p>}
          {editor.isActive('link') && (
            <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setRow(null) }}
              className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation">
              Remove the link
            </button>
          )}
        </div>
      )}

      {row === 'field' && (
        <div className="border-b p-1">
          <FieldPicker fields={fields} types={WORD_TYPES}
            onPick={key => { editor.chain().focus().insertContent({ type: 'field', attrs: { key } }).run(); setRow(null) }}
            onClose={() => setRow(null)} />
        </div>
      )}

      <EditorContent editor={editor}
        className={cn('px-3 py-2 text-sm [&_.ProseMirror]:outline-none [&_.ProseMirror]:min-h-[96px]',
          '[&_.ProseMirror_p]:my-1 [&_.ProseMirror_h2]:text-lg [&_.ProseMirror_h2]:font-bold [&_.ProseMirror_h2]:my-1',
          '[&_.ProseMirror_h3]:text-base [&_.ProseMirror_h3]:font-bold [&_.ProseMirror_h3]:my-1',
          '[&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:pl-6 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:pl-6',
          '[&_.ProseMirror_a]:underline [&_.ProseMirror_a]:text-primary',
          locked && 'bg-muted/20')} />
    </div>
  )
}

function ToolBtn({ active, onClick, title, children }) {
  return (
    <button type="button" onMouseDown={e => e.preventDefault()} onClick={onClick} title={title} aria-label={title} aria-pressed={!!active}
      className={cn('w-12 h-12 inline-flex items-center justify-center rounded text-foreground/70 hover:text-foreground hover:bg-accent touch-manipulation',
        active && 'bg-primary/15 text-foreground')}>
      {children}
    </button>
  )
}

function Sep() { return <span className="w-px self-stretch bg-border mx-0.5 my-2" /> }
