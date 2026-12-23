// components/emails/BlockInspector.jsx (emails)
//
// One block's settings in the guest email designer (the email designer's
// spec 2.2 and 4.3): choices, ticks, colours, the rich text editor, pictures
// from the Media library, Move to and Delete, all the kit's. It opens under
// the block's row in the block list (a block in a section's column: under
// its section, at the list's full width).
//
// A colour is one of the brand's colour tokens (primary, accent, text,
// muted, border, card, outer: they follow each venue's Brand & theme) or
// a colour of its own (ColourPicker, #rrggbb); a section's background can
// also be none. Delete asks first, in the page. View only: everything is shown in a ReadOnlyFieldset, the editor
// read only, the picture without its drop and remove.
//
// A text or footer block has Write this with Pepper under its words (the
// Pepper assist spec 7.5.5), when the designer passes ctx.pepper.canAsk. It
// sits under the words, outside the fieldset: while Pepper writes nothing
// above it moves (the words' toolbar stays, greyed out: RichText's busy), the
// row stays where the person tapped, disabled, its Write it shows Pepper is
// writing... and Stop waiting sits beside it. The row closes when the answer
// is put in.

import { useState } from 'react'
import { AlignLeft, AlignCenter, AlignRight, ArrowRightLeft, Sparkles, Trash2 } from 'lucide-react'
import { ColourPicker, Swatch } from '@/components/ColourPicker'
import { PicturePick } from '@/components/media/PicturePick'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Ask, Btn, Check, Field, NumberBox, Segmented, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import {
  BLOCK_LABELS, COLUMN_TYPES, HEADING_SIZES, LIMITS, LOGO_SIZES, PADDING, SPACER_HEIGHTS, IMAGE_WIDTH, newId,
} from '@shared/emailDesign.js'
import { LineInput, LinkInput, Problems } from './FieldPicker'
import { RichText } from './RichText'
import { AskRow } from '@/components/ai/PepperAssist'

const TOKEN_LABELS = {
  primary: 'Primary', accent: 'Accent', text: 'Text', muted: 'Muted', border: 'Border', card: 'Card', outer: 'Outer',
}

/** One of a few choices, under its name. options: [{ value, label, icon? }]. */
const Choice = ({ label, value, options, onChange, testId }) => (
  <Field group label={label}><Segmented label={label} value={value} options={options} onChange={onChange} testid={testId} /></Field>
)

const ALIGN_OPTIONS = [
  { value: 'left', label: 'Left', icon: AlignLeft },
  { value: 'center', label: 'Centre', icon: AlignCenter },
  { value: 'right', label: 'Right', icon: AlignRight },
]

function AlignChoice({ value, onChange }) {
  return <Choice label="Line up" value={value} options={ALIGN_OPTIONS} onChange={onChange} />
}

/**
 * A colour: the brand's tokens as swatches (their colours at this venue),
 * none when `allowNone`, then a colour of its own.
 */
function ColourChoice({ label, value, onChange, tokens, colours, allowNone = false, fallback }) {
  const own = /^#[0-9a-f]{6}$/i.test(value || '') ? value : null
  const none = value === 'none' || value === 'transparent'
  return (
    <Field group label={label}>
      <div className="flex flex-wrap gap-1 mb-2" role="group" aria-label={label + ': brand colours'}>
        {allowNone && <Btn onClick={() => onChange('none')} aria-pressed={none} className={none ? 'border-2 border-foreground' : undefined}>None</Btn>}
        {tokens.map(t => (
          <span key={t} className="inline-flex flex-col items-center">
            <Swatch hex={colours?.[t] || '#ffffff'} label={TOKEN_LABELS[t]} active={value === t} onClick={() => onChange(t)} size="touch" />
            <span className="text-xs text-muted-foreground mt-0.5">{TOKEN_LABELS[t]}</span>
          </span>
        ))}
      </div>
      <ColourPicker label="Or a colour of its own" value={own} optional placeholder="Brand colour" size="touch"
        themeSwatches={false} fallback={colours?.[fallback] || null}
        onChange={hex => onChange(hex || fallback)} />
    </Field>
  )
}

/** Where a picture comes from: the Media library, or a typed https:// address. */
function PictureChoice({ label, url, onChange, readOnly, note }) {
  return (
    <Field group label={label} hint={note}>
      <div className="flex items-start gap-3">
        <PicturePick url={url || null} onChange={v => onChange(v || '')} scope="emails" size="wide" contain
          disabled={readOnly} label={label.toLowerCase()} testId="email-picture-pick" />
        <input value={url || ''} onChange={e => onChange(e.target.value.trim())} readOnly={readOnly}
          placeholder="or an https:// address" aria-label={label + ': address'} className={inputCls + ' flex-1 min-w-0'} />
      </div>
    </Field>
  )
}

/**
 * Write this with Pepper under a text or footer block's words: the button
 * opens the row, Write it asks for this block alone.
 * pepper: { canAsk, busy, writing (the block id Pepper is writing), wrote (block ids), ask(blockId, brief), stop() }
 */
function BlockPepper({ blockId, pepper }) {
  const [open, setOpen] = useState(false)
  const again = (pepper.wrote || []).includes(blockId)
  return (
    <div className="space-y-2">
      <Btn onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={!!pepper.busy} data-testid="email-block-pepper">
        <Sparkles className="w-4 h-4" />{(again ? 'Write it again with ' : 'Write this with ') + ASSISTANT_NAME}
      </Btn>
      {open && (
        <AskRow testId="email-block-pepper-row" writing={pepper.writing === blockId} busy={!!pepper.busy}
          placeholder="For example: mention we hold tables for 15 minutes" onStop={pepper.stop}
          onWrite={brief => pepper.ask(blockId, brief).then(ok => { if (ok) setOpen(false) })} />
      )}
    </div>
  )
}

/** Labels for the places Move to offers (moveTargets(), blockTree.js). */
export function targetLabel(target, blocks, listName) {
  if (target.parent.kind === 'top') return (target.at === 'start' ? 'Top of ' : 'End of ') + listName
  const sections = blocks.filter(b => b.type === 'columns')
  const n = sections.findIndex(b => b.id === target.container.id) + 1
  const cols = target.container.data?.columns?.length || 1
  return 'Section ' + n + (cols > 1 ? ', column ' + (target.slotIndex + 1) : '')
}

/**
 * @param block     { id, type, data }
 * @param onChange  (data) => void
 * @param ctx       { fields, kind, tokens (colours by token), readOnly, problems,
 *                    onDelete, targets, onMove, listName, blocks, where?
 *                    (words for a block shown away from its row), pepper? (the
 *                    designer's Write this with Pepper; the look passes none) }
 */
export function BlockInspector({ block, onChange, ctx }) {
  const { fields, kind, tokens, readOnly, problems } = ctx
  const d = block.data || {}
  const set = patch => onChange({ ...d, ...patch })
  const tokenList = Object.keys(TOKEN_LABELS)
  const [asking, setAsking] = useState(null)   // 'delete' | 'move' | null
  const name = (BLOCK_LABELS[block.type] || 'block').toLowerCase()
  const targets = (ctx.targets || []).filter(t => t.parent.kind === 'top' || COLUMN_TYPES.includes(block.type))

  let body = null
  let words = null   // a text or footer block's words, with Write this with Pepper under them
  // While Pepper writes the words are locked, the toolbar kept in place (RichText's busy).
  const busy = !!ctx.pepper?.busy
  switch (block.type) {
    case 'columns': {
      const cols = d.columns || []
      body = (
        <>
          <Choice label="Columns" value={cols.length} testId="email-section-columns"
            options={[{ value: 1, label: 'One' }, { value: 2, label: 'Two' }]}
            onChange={n => {
              if (n === cols.length) return
              if (n === 2) set({ columns: [...cols, { id: newId(), blocks: [] }] })
              // Back to one: the second column's blocks go to the end of the first.
              else set({ columns: [{ ...cols[0], blocks: [...(cols[0]?.blocks || []), ...cols.slice(1).flatMap(c => c.blocks || [])] }] })
            }} />
          <ColourChoice label="Background" value={d.background} onChange={v => set({ background: v })} tokens={tokenList}
            colours={tokens} allowNone fallback="none" />
          <Choice label="Space round it" value={d.padding} onChange={v => set({ padding: v })}
            options={Object.keys(PADDING).map(k => ({ value: k, label: k[0].toUpperCase() + k.slice(1) }))} />
          <p className="text-sm text-muted-foreground">Two columns sit side by side on a computer, and one under the other on phones and in some mail apps.</p>
        </>
      )
      break
    }
    case 'heading':
      body = (
        <>
          <LineInput label="Heading" value={d.text} onChange={v => set({ text: v })} fields={fields} maxLength={LIMITS.heading}
            readOnly={readOnly} testId="email-heading-text" />
          <Choice label="Size" value={d.size} onChange={v => set({ size: v })}
            options={HEADING_SIZES.map((s, i) => ({ value: s, label: ['Large', 'Medium', 'Small'][i] }))} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <ColourChoice label="Colour" value={d.colour} onChange={v => set({ colour: v })} tokens={tokenList} colours={tokens} fallback="text" />
        </>
      )
      break
    case 'text':
      words = <RichText doc={d.doc} onChange={doc => set({ doc })} fields={fields} readOnly={readOnly && !busy} busy={busy} label="Text" testId="email-rich-text" />
      body = (
        <>
          <Choice label="Size" value={d.size} onChange={v => set({ size: v })} options={[{ value: 15, label: 'Normal' }, { value: 13, label: 'Small' }]} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <Choice label="Colour" value={d.colour} onChange={v => set({ colour: v })} options={[{ value: 'text', label: 'Text' }, { value: 'muted', label: 'Muted' }]} />
        </>
      )
      break
    case 'image':
      body = (
        <>
          <PictureChoice label="Picture" url={d.src} onChange={v => set({ src: v })} readOnly={readOnly}
            note="PNG, JPEG or GIF: mail apps don't show SVG or WebP." />
          <LineInput label="Words for the picture" value={d.alt} onChange={v => set({ alt: v })} maxLength={LIMITS.alt} readOnly={readOnly}
            hint="Shown when a mail app hides pictures, and read out by screen readers." />
          <div className="flex flex-wrap items-end gap-3">
            <Choice label="Width" value={d.width === 'full' ? 'full' : 'set'}
              options={[{ value: 'full', label: 'Full width' }, { value: 'set', label: 'Set width' }]}
              onChange={v => set({ width: v === 'full' ? 'full' : (d.width === 'full' ? 300 : d.width) })} />
            {d.width !== 'full' && (
              <Field label="Pixels wide"><NumberBox value={d.width} min={IMAGE_WIDTH.min} max={IMAGE_WIDTH.max} onChange={n => n != null && set({ width: n })} /></Field>
            )}
          </div>
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <LinkInput label="Link" value={d.link} onChange={v => set({ link: v })} fields={fields} readOnly={readOnly} />
        </>
      )
      break
    case 'button':
      body = (
        <>
          <LineInput label="Words on the button" value={d.label} onChange={v => set({ label: v })} fields={fields}
            maxLength={LIMITS.buttonLabel} readOnly={readOnly} testId="email-button-label" />
          <LinkInput label="Link" value={d.link} onChange={v => set({ link: v })} fields={fields} readOnly={readOnly} testId="email-button-link" />
          <Choice label="Style" value={d.style} onChange={v => set({ style: v })}
            options={[{ value: 'filled', label: 'Filled' }, { value: 'outline', label: 'Outline' }]} />
          <ColourChoice label="Colour" value={d.colour} onChange={v => set({ colour: v })} tokens={tokenList} colours={tokens} fallback="primary" />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <Check label="Full width" checked={!!d.full_width} onChange={v => set({ full_width: v })} />
        </>
      )
      break
    case 'divider':
      body = (
        <>
          <ColourChoice label="Colour" value={d.colour} onChange={v => set({ colour: v })} tokens={tokenList} colours={tokens} fallback="border" />
          <Choice label="Thickness" value={d.thickness} onChange={v => set({ thickness: v })}
            options={[{ value: 1, label: 'Thin' }, { value: 2, label: 'Thick' }]} />
          <Choice label="Space round it" value={d.space} onChange={v => set({ space: v })}
            options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }]} />
        </>
      )
      break
    case 'spacer':
      body = (
        <Choice label="Height" value={d.height} onChange={v => set({ height: v })}
          options={SPACER_HEIGHTS.map(h => ({ value: h, label: h + ' px' }))} />
      )
      break
    case 'details': {
      const opts = kind?.detail_options || []
      body = (
        <>
          <LineInput label="Heading (optional)" value={d.heading} onChange={v => set({ heading: v })} fields={fields}
            maxLength={LIMITS.heading} readOnly={readOnly} />
          <p className="text-sm text-muted-foreground">The email's own details, filled in when it is sent.</p>
          {opts.map(o => (
            <Check key={o.key} label={o.label} checked={d.options?.[o.key] ?? !!o.default}
              onChange={v => set({ options: { ...(d.options || {}), [o.key]: v } })} testid={'email-detail-' + o.key} />
          ))}
        </>
      )
      break
    }
    case 'logo':
      body = (
        <>
          <Choice label="Size" value={d.size} onChange={v => set({ size: v })}
            options={LOGO_SIZES.map(s => ({ value: s, label: s + ' px' }))} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <PictureChoice label="A picture of its own (optional)" url={d.src} onChange={v => set({ src: v })} readOnly={readOnly}
            note="Left empty, the brand's logo from Brand & theme. PNG, JPEG or GIF. Pick a logo with its own background so it shows in dark mode." />
          <Check label="Links to the website" checked={!!d.link_to_site} onChange={v => set({ link_to_site: v })} />
        </>
      )
      break
    case 'footer':
      words = <RichText doc={d.doc} onChange={doc => set({ doc })} fields={fields} readOnly={readOnly && !busy} busy={busy} label="Footer words" testId="email-footer-text" />
      body = (
        <>
          <Check label="Legal lines" hint="From Settings > Your business." checked={!!d.legal} onChange={v => set({ legal: v })} />
          <Check label="Privacy policy link" checked={!!d.privacy_link} onChange={v => set({ privacy_link: v })} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
        </>
      )
      break
    default:
      body = <p className="text-sm text-muted-foreground">This block can't be changed here.</p>
  }

  return (
    <div className="px-3 pt-3 pb-4 space-y-4" data-testid="email-inspector" data-block-id={block.id}>
      {/* Under a section, away from its own row: say which block this is. */}
      {ctx.where && <p className="text-sm font-extrabold">{BLOCK_LABELS[block.type]} {ctx.where}</p>}
      <Problems list={problems} />
      {words && <ReadOnlyFieldset disabled={readOnly}>{words}</ReadOnlyFieldset>}
      {/* Outside the fieldset, so its Stop waiting works while the rest is locked. */}
      {words && ctx.pepper?.canAsk && <BlockPepper blockId={block.id} pepper={ctx.pepper} />}
      <ReadOnlyFieldset disabled={readOnly} className="space-y-4">
        {body}
      </ReadOnlyFieldset>
      {!readOnly && (asking === 'delete' ? (
        <div data-testid="email-block-delete-ask">
          <Ask title={'Delete the ' + name + '?'} text={(block.type === 'columns' ? 'The blocks in it go too. ' : '') + 'It is gone from the email once you save.'}
            yes="Yes, delete it" no="Keep it" testid="email-block-delete" onYes={() => { setAsking(null); ctx.onDelete() }} onNo={() => setAsking(null)} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {targets.length > 0 && <Btn onClick={() => setAsking(a => (a === 'move' ? null : 'move'))} aria-expanded={asking === 'move'}><ArrowRightLeft className="w-4 h-4" />Move to</Btn>}
            <Btn onClick={() => setAsking('delete')} data-testid="email-block-delete"><Trash2 className="w-4 h-4" />Delete</Btn>
          </div>
          {asking === 'move' && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={'Move the ' + name + ' to'}>
              {targets.map(t => (
                <Btn key={t.key + ':' + t.at} disabled={t.current} onClick={() => { setAsking(null); ctx.onMove(t) }}>
                  {targetLabel(t, ctx.blocks, ctx.listName)}{t.current ? ' (here now)' : ''}
                </Btn>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
