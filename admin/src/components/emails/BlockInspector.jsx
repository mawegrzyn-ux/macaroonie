// components/emails/BlockInspector.jsx (emails)
//
// One block's settings in the guest email designer (the email designer's
// spec 2.2 and 4.3): segmented choices, toggles, colours, the rich text
// editor, pictures from the Media library, Move to and Delete. It opens under
// the block's row in the block list (a block in a section's column: under
// its section, at the list's full width).
//
// A colour is one of the brand's colour tokens (primary, accent, text,
// muted, border, card, outer: they follow each location's Brand & theme) or
// a colour of its own (ColourPicker, #rrggbb); a section's background can
// also be none. Delete asks "Are you sure?" on the page, never in a browser
// pop-up. View only: everything is shown in a ReadOnlyFieldset, the editor
// read only, the picture without its drop and remove.
//
// A text or footer block has Write this with Pepper under its words (the
// Pepper assist spec 7.5.5), when the designer passes ctx.pepper.canAsk. It
// sits under the words, outside the fieldset: while Pepper writes nothing
// above it moves (the words' toolbar stays, greyed out: RichText's busy), the
// row stays where the person tapped, disabled, its Write it shows Pepper is
// writing... and Stop waiting sits beside it. The row closes when the answer
// is put in.

import { useEffect, useState } from 'react'
import { AlignLeft, AlignCenter, AlignRight, ArrowRightLeft, Sparkles, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ColourPicker, Swatch } from '@/components/ColourPicker'
import { PicturePick } from '@/components/media/PicturePick'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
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

/** Choices in a row of 48 px buttons. options: [{ value, label, icon? }]. */
export function Segmented({ label, value, options, onChange, testId, className }) {
  return (
    <div className={className} data-testid={testId}>
      {label && <p className="text-xs font-medium mb-1">{label}</p>}
      <div className="inline-flex flex-wrap rounded-md border overflow-hidden" role="group" aria-label={label}>
        {options.map(o => {
          const Icon = o.icon
          const on = String(value) === String(o.value)
          return (
            <button key={String(o.value)} type="button" onClick={() => onChange(o.value)} aria-pressed={on}
              title={o.title || o.label} aria-label={Icon && !o.text ? o.label : undefined}
              className={cn('min-h-[48px] min-w-[48px] px-3 text-sm inline-flex items-center justify-center gap-1.5 border-r last:border-r-0 touch-manipulation',
                on ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent')}>
              {Icon && <Icon className="w-4 h-4" />}
              {(!Icon || o.text) && o.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A setting that is on or off, with its words. */
export function ToggleRow({ label, hint, value, onChange, testId }) {
  return (
    <button type="button" role="switch" aria-checked={!!value} onClick={() => onChange(!value)} data-testid={testId}
      className="w-full flex items-center gap-3 text-left min-h-[48px] touch-manipulation">
      <span className="flex-1 min-w-0">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </span>
      <span className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors', value ? 'bg-primary' : 'bg-muted-foreground/30')}>
        <span className={cn('inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform', value ? 'translate-x-6' : 'translate-x-1')} />
      </span>
    </button>
  )
}

const ALIGN_OPTIONS = [
  { value: 'left', label: 'Left', icon: AlignLeft },
  { value: 'center', label: 'Centre', icon: AlignCenter },
  { value: 'right', label: 'Right', icon: AlignRight },
]

function AlignChoice({ value, onChange }) {
  return <Segmented label="Line up" value={value} options={ALIGN_OPTIONS} onChange={onChange} />
}

/**
 * A colour: the brand's tokens as swatches (their colours at this location),
 * none when `allowNone`, then a colour of its own.
 */
function ColourChoice({ label, value, onChange, tokens, colours, allowNone = false, fallback }) {
  const own = /^#[0-9a-f]{6}$/i.test(value || '') ? value : null
  return (
    <div>
      <p className="text-xs font-medium mb-1">{label}</p>
      <div className="flex flex-wrap gap-1 mb-2" role="group" aria-label={label + ': brand colours'}>
        {allowNone && (
          <button type="button" onClick={() => onChange('none')} aria-pressed={value === 'none' || value === 'transparent'}
            className={cn('h-12 px-3 rounded-md border text-sm touch-manipulation',
              value === 'none' || value === 'transparent' ? 'ring-2 ring-primary ring-offset-1' : 'hover:bg-accent')}>
            None
          </button>
        )}
        {tokens.map(t => (
          <span key={t} className="inline-flex flex-col items-center">
            <Swatch hex={colours?.[t] || '#ffffff'} label={TOKEN_LABELS[t]} active={value === t} onClick={() => onChange(t)} size="touch" />
            <span className="text-[10px] text-muted-foreground mt-0.5">{TOKEN_LABELS[t]}</span>
          </span>
        ))}
      </div>
      <ColourPicker label="Or a colour of its own" value={own} optional placeholder="Brand colour" size="touch"
        themeSwatches={false} fallback={colours?.[fallback] || null}
        onChange={hex => onChange(hex || fallback)} />
    </div>
  )
}

/** A whole number box that lets the box be empty while typing (general.md). */
function NumberBox({ label, value, min, max, onChange }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  return (
    <label className="block">
      <span className="text-xs font-medium block mb-1">{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} value={text}
        onChange={e => {
          setText(e.target.value)
          const n = Math.round(Number(e.target.value))
          if (e.target.value !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(n)
        }}
        onBlur={() => setText(String(value))}
        className="w-28 h-12 border rounded-md px-3 text-sm bg-background touch-manipulation" />
    </label>
  )
}

/** Where a picture comes from: the Media library, or a typed https:// address. */
function PictureChoice({ label, url, onChange, readOnly, note }) {
  return (
    <div>
      <p className="text-xs font-medium mb-1">{label}</p>
      <div className="flex items-start gap-3">
        <PicturePick url={url || null} onChange={v => onChange(v || '')} scope="emails" size="wide" contain
          disabled={readOnly} label={label.toLowerCase()} testId="email-picture-pick" />
        <input value={url || ''} onChange={e => onChange(e.target.value.trim())} readOnly={readOnly}
          placeholder="or an https:// address" aria-label={label + ': address'}
          className="flex-1 min-w-0 h-12 border rounded-md px-3 text-sm bg-background touch-manipulation" />
      </div>
      {note && <p className="text-[11px] text-muted-foreground mt-1">{note}</p>}
    </div>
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
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={!!pepper.busy} data-testid="email-block-pepper"
        className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation disabled:opacity-50">
        <Sparkles className="w-4 h-4" />{(again ? 'Write it again with ' : 'Write this with ') + ASSISTANT_NAME}
      </button>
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
 *                    onDelete, targets, onMove, listName, blocks, pepper? (the
 *                    designer's Write this with Pepper; the look passes none) }
 */
export function BlockInspector({ block, onChange, ctx }) {
  const { fields, kind, tokens, readOnly, problems } = ctx
  const d = block.data || {}
  const set = patch => onChange({ ...d, ...patch })
  const tokenList = Object.keys(TOKEN_LABELS)
  const [asking, setAsking] = useState(null)   // 'delete' | 'move' | null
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
          <Segmented label="Columns" value={cols.length} testId="email-section-columns"
            options={[{ value: 1, label: 'One' }, { value: 2, label: 'Two' }]}
            onChange={n => {
              if (n === cols.length) return
              if (n === 2) set({ columns: [...cols, { id: newId(), blocks: [] }] })
              // Back to one: the second column's blocks go to the end of the first.
              else set({ columns: [{ ...cols[0], blocks: [...(cols[0]?.blocks || []), ...cols.slice(1).flatMap(c => c.blocks || [])] }] })
            }} />
          <ColourChoice label="Background" value={d.background} onChange={v => set({ background: v })} tokens={tokenList}
            colours={tokens} allowNone fallback="none" />
          <Segmented label="Space round it" value={d.padding} onChange={v => set({ padding: v })}
            options={Object.keys(PADDING).map(k => ({ value: k, label: k[0].toUpperCase() + k.slice(1) }))} />
          <p className="text-[11px] text-muted-foreground">Two columns sit side by side on wide screens and one under the other on phones and in some mail apps.</p>
        </>
      )
      break
    }
    case 'heading':
      body = (
        <>
          <LineInput label="Heading" value={d.text} onChange={v => set({ text: v })} fields={fields} maxLength={LIMITS.heading}
            readOnly={readOnly} testId="email-heading-text" />
          <Segmented label="Size" value={d.size} onChange={v => set({ size: v })}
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
          <Segmented label="Size" value={d.size} onChange={v => set({ size: v })} options={[{ value: 15, label: 'Normal' }, { value: 13, label: 'Small' }]} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <Segmented label="Colour" value={d.colour} onChange={v => set({ colour: v })} options={[{ value: 'text', label: 'Text' }, { value: 'muted', label: 'Muted' }]} />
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
            <Segmented label="Width" value={d.width === 'full' ? 'full' : 'set'}
              options={[{ value: 'full', label: 'Full width' }, { value: 'set', label: 'Set width' }]}
              onChange={v => set({ width: v === 'full' ? 'full' : (d.width === 'full' ? 300 : d.width) })} />
            {d.width !== 'full' && (
              <NumberBox label="Pixels" value={d.width} min={IMAGE_WIDTH.min} max={IMAGE_WIDTH.max} onChange={n => set({ width: n })} />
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
          <Segmented label="Style" value={d.style} onChange={v => set({ style: v })}
            options={[{ value: 'filled', label: 'Filled' }, { value: 'outline', label: 'Outline' }]} />
          <ColourChoice label="Colour" value={d.colour} onChange={v => set({ colour: v })} tokens={tokenList} colours={tokens} fallback="primary" />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <ToggleRow label="Full width" value={d.full_width} onChange={v => set({ full_width: v })} />
        </>
      )
      break
    case 'divider':
      body = (
        <>
          <ColourChoice label="Colour" value={d.colour} onChange={v => set({ colour: v })} tokens={tokenList} colours={tokens} fallback="border" />
          <Segmented label="Thickness" value={d.thickness} onChange={v => set({ thickness: v })}
            options={[{ value: 1, label: 'Thin' }, { value: 2, label: 'Thick' }]} />
          <Segmented label="Space round it" value={d.space} onChange={v => set({ space: v })}
            options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }]} />
        </>
      )
      break
    case 'spacer':
      body = (
        <Segmented label="Height" value={d.height} onChange={v => set({ height: v })}
          options={SPACER_HEIGHTS.map(h => ({ value: h, label: h + ' px' }))} />
      )
      break
    case 'details': {
      const opts = kind?.detail_options || []
      body = (
        <>
          <LineInput label="Heading (optional)" value={d.heading} onChange={v => set({ heading: v })} fields={fields}
            maxLength={LIMITS.heading} readOnly={readOnly} />
          <p className="text-[11px] text-muted-foreground">The email's own details, filled in when it is sent.</p>
          {opts.map(o => (
            <ToggleRow key={o.key} label={o.label} value={d.options?.[o.key] ?? !!o.default}
              onChange={v => set({ options: { ...(d.options || {}), [o.key]: v } })} testId={'email-detail-' + o.key} />
          ))}
        </>
      )
      break
    }
    case 'logo':
      body = (
        <>
          <Segmented label="Size" value={d.size} onChange={v => set({ size: v })}
            options={LOGO_SIZES.map(s => ({ value: s, label: s + ' px' }))} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
          <PictureChoice label="A picture of its own (optional)" url={d.src} onChange={v => set({ src: v })} readOnly={readOnly}
            note="Left empty, the brand's logo from Brand & theme. PNG, JPEG or GIF. Pick a logo with its own background so it shows in dark mode." />
          <ToggleRow label="Links to the website" value={d.link_to_site} onChange={v => set({ link_to_site: v })} />
        </>
      )
      break
    case 'footer':
      words = <RichText doc={d.doc} onChange={doc => set({ doc })} fields={fields} readOnly={readOnly && !busy} busy={busy} label="Footer words" testId="email-footer-text" />
      body = (
        <>
          <ToggleRow label="Legal lines" hint="From Settings > Your business." value={d.legal} onChange={v => set({ legal: v })} />
          <ToggleRow label="Privacy policy link" value={d.privacy_link} onChange={v => set({ privacy_link: v })} />
          <AlignChoice value={d.align} onChange={v => set({ align: v })} />
        </>
      )
      break
    default:
      body = <p className="text-sm text-muted-foreground">This block can't be changed here.</p>
  }

  return (
    <div className="border-t border-b bg-muted/20 px-3 py-3 space-y-3" data-testid="email-inspector" data-block-id={block.id}>
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{BLOCK_LABELS[block.type]} settings</p>
      <Problems list={problems} />
      {words && <ReadOnlyFieldset disabled={readOnly}>{words}</ReadOnlyFieldset>}
      {/* Outside the fieldset, so its Stop waiting works while the rest is locked. */}
      {words && ctx.pepper?.canAsk && <BlockPepper blockId={block.id} pepper={ctx.pepper} />}
      <ReadOnlyFieldset disabled={readOnly} className="space-y-3">
        {body}
      </ReadOnlyFieldset>
      {!readOnly && (
        <div className="pt-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            {targets.length > 0 && (
              <button type="button" onClick={() => setAsking(a => (a === 'move' ? null : 'move'))} aria-expanded={asking === 'move'}
                className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
                <ArrowRightLeft className="w-4 h-4" />Move to
              </button>
            )}
            <button type="button" onClick={() => setAsking(a => (a === 'delete' ? null : 'delete'))} aria-expanded={asking === 'delete'}
              data-testid="email-block-delete"
              className="min-h-[48px] px-3 rounded-md border border-destructive/40 text-destructive text-sm inline-flex items-center gap-1.5 hover:bg-destructive/5 touch-manipulation">
              <Trash2 className="w-4 h-4" />Delete
            </button>
          </div>
          {asking === 'move' && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Move the block to">
              {targets.map(t => (
                <button key={t.key + ':' + t.at} type="button" disabled={t.current}
                  onClick={() => { setAsking(null); ctx.onMove(t) }}
                  className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent disabled:opacity-50 touch-manipulation">
                  {targetLabel(t, ctx.blocks, ctx.listName)}{t.current ? ' (here now)' : ''}
                </button>
              ))}
            </div>
          )}
          {asking === 'delete' && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-2" role="alert" data-testid="email-block-delete-ask">
              <p className="text-sm">
                Are you sure? This deletes the {BLOCK_LABELS[block.type].toLowerCase()}
                {block.type === 'columns' ? ' and the blocks in it' : ''}. It isn't saved until you press Save.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setAsking(null)}
                  className="min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">Keep it</button>
                <button type="button" onClick={() => { setAsking(null); ctx.onDelete() }} data-testid="email-block-delete-yes"
                  className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">Yes, delete it</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
