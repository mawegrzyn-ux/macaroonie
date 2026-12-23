// components/website-builder/PageAssist.jsx (website)
//
// Ask Pepper in the page builder (docs/WEBSITE_BUILDER.md, Pepper in the page
// editor, 22 Dec 2026): Pepper adds, moves, removes, fills and styles the
// page's blocks. The rule is shared/pageAssist.js, run on the server
// (POST /api/ai/website/assist, /api/ai/website/pages/:id/assist); the
// answer comes back as the page's blocks and goes into the builder's draft
// as one step of its history, through usePepperProposal()
// (components/ai/PepperAssist.jsx): unsaved, for the person to check, then
// Save (design rule 5), Undo, or Ctrl+Z.
//
//   usePageAssist({ blocks, setBlocks, loadKey, assistUrl, venueId, hidden })
//     -> { pepper, ask(scope, { brief, blockId }), note, say, wanted, dismiss(key), picked(key) }
//     loadKey changes wherever the builder's page is replaced from outside
//     (another record, Load the saved page): an answer still on its way is
//     dropped, as the designers' are. wanted: the pictures Pepper suggested
//     ({ key, answer, block, field, describe }), kept until the person adds
//     or dismisses each, or undoes the answer they came with.
//   PageAssistPanel   the ask (the whole page, or the block picked), the
//                     strip (what Pepper did, its notes, Undo), Pepper's own
//                     words and the pictures it suggests
//   pictureInto(block, field, url, alt) -> the block with the picture in
//                     (field: url, image_url or background), as a dropped
//                     file puts one in (PageBuilder.jsx PICTURE_PATCH)
//
// A picture Pepper suggests is never made by itself: Make it with Pepper
// shows the description to change and makes it only when the person presses
// Make the picture (POST /api/ai/images, into the Media library's Pepper
// pictures); Upload and Pick from the library put in the person's own.

import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Images, Sparkles, Upload, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, IconBtn, Note, Segmented } from '@/components/kit'
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { useAiStatus } from '@/components/ai/ChatView'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { PAGE_PICKS } from '@shared/pageAssist.js'
import { withPicture } from '@shared/blockStyle.js'
import { findBlock } from './blockTree'
import { blockLabel } from './blockLabel'
import { uploadSiteImage } from './shared'
import { Words } from './editors/parts'

const PROMPT_MIN = 10
const PROMPT_MAX = 2000
const SHAPES = [
  { value: 'landscape', label: 'Landscape' },
  { value: 'square', label: 'Square' },
  { value: 'portrait', label: 'Portrait' },
]

/** The block with a picture in its field: see the file's header. */
export function pictureInto(block, field, url, alt = '') {
  const d = block.data || {}
  if (field === 'background') return { ...block, data: { ...d, design: withPicture(d.design, url) } }
  if (field === 'url') return { ...block, data: { ...d, url, alt: d.alt || alt || '' } }
  if (field === 'image_url' && block.type === 'cta_strip') {
    return { ...block, data: { ...d, image_url: url, visual: 'image', image_alt: d.image_alt || alt || '' } }
  }
  return { ...block, data: { ...d, [field]: url } }
}

// What Pepper did, in the strip's words: blocks counted, the ones taken
// out named (up to three), and Save only when the page changed.
function didWords(changed) {
  const n = { added: 0, changed: 0, moved: 0 }
  const removed = []
  for (const c of changed || []) {
    if (c.what === 'removed') removed.push(c.title || 'a block')
    else if (c.what in n) n[c.what]++
  }
  const blocks = k => k + (k === 1 ? ' block' : ' blocks')
  const and = list => (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0])
  const parts = []
  if (n.added) parts.push('added ' + blocks(n.added))
  if (n.changed) parts.push('changed ' + blocks(n.changed))
  if (n.moved) parts.push('moved ' + blocks(n.moved))
  if (removed.length) parts.push('took out ' + (removed.length <= 3 ? and(removed) : blocks(removed.length)))
  if (!parts.length) return ASSISTANT_NAME + ' suggested pictures for the page: add them below.'
  return ASSISTANT_NAME + ' ' + and(parts) + '. Save to keep it.'
}

/** Pepper's asks for a page (see the file's header). */
export function usePageAssist({ blocks, setBlocks, loadKey, assistUrl, venueId = null, hidden = [] }) {
  const api = useApi()
  const [note, setNote] = useState(null)
  const [say, setSay] = useState(null)
  const [wanted, setWanted] = useState([])
  const loaded = useRef(loadKey)
  loaded.current = loadKey
  const answers = useRef(0)
  // Each ask has a number: its answer is kept under it (results), so a late
  // answer to an ask stopped or overtaken never speaks for the latest one.
  const asks = useRef(0)
  const results = useRef(new Map())
  const stoppedAsk = useRef(0)                       // the ask Stop waiting was pressed on
  const [picturesBusy, setPicturesBusy] = useState(0) // pictures being made or uploaded: no ask meanwhile

  useEffect(() => { setWanted([]); setSay(null); setNote(null) }, [loadKey])

  const pepper = usePepperProposal({
    draft: blocks,
    setDraft: next => setBlocks(next),
    loadKey,
    loaded,
    setNote,
    send: async (draft, scope, opts) => {
      try {
        const res = await api.post(assistUrl, {
          ...(venueId ? { venue_id: venueId } : {}),
          blocks: draft, scope, block_id: opts.blockId || null, brief: opts.brief, hidden,
        })
        results.current.set(opts.ask, res)
        return { next: res.proposal.blocks, changed: res.changed, notes: res.notes }
      } catch (e) {
        // An answer that changed nothing: Pepper's words, then why each change was left out.
        const notes = Array.isArray(e?.body?.notes) ? e.body.notes : []
        if (notes.length && e.body) e.body = { ...e.body, error: [e.body.error, ...notes].filter(Boolean).join(' ') }
        throw e
      }
    },
  })

  async function ask(scope, opts) {
    setSay(null)
    const mine = ++asks.current
    const key = loaded.current
    const ok = await pepper.ask(scope, { ...opts, ask: mine })
    const res = results.current.get(mine)
    results.current.delete(mine)
    if (ok && res) {
      const answer = ++answers.current
      setSay(res.say || null)
      setWanted(w => [...w, ...(res.pictures || []).map((p, i) => ({ ...p, key: answer + ':' + i, answer }))])
    } else if (!ok && res && mine === asks.current && stoppedAsk.current !== mine && loaded.current === key) {
      // The answer came back but the page had changed while Pepper worked.
      setNote({ kind: 'error', text: 'You changed the page while ' + ASSISTANT_NAME + ' was working, so its answer wasn\'t put in. Ask again.' })
    }
    return ok
  }

  function stop() {
    stoppedAsk.current = asks.current
    pepper.stop()
  }

  function undo() {
    const answer = answers.current
    pepper.undo()
    setSay(null)
    setWanted(w => w.filter(x => x.answer !== answer))
  }

  return {
    pepper: { ...pepper, undo, stop },
    picturesBusy,
    pictureWork: d => setPicturesBusy(n => Math.max(0, n + d)),
    ask,
    note,
    say,
    wanted,
    dismiss: key => setWanted(w => w.filter(x => x.key !== key)),
    close: () => { pepper.close(); setSay(null) },
  }
}

/**
 * The ask, the strip and the pictures (see the file's header). blocks: the
 * page now; selected: the block picked on it (null for none); onPicture(item, url, alt)
 * puts a picture into its block; wide: 1015 px or wider.
 */
export function PageAssistPanel({ assist, blocks, open, onClose, selected, onPicture, wide = true, emptyPage = false }) {
  const [scope, setScope] = useState('page')
  const { pepper, note, say } = assist
  // A suggestion for a block no longer on the page (undone, deleted) goes.
  const wanted = wantedWithTitles(assist.wanted, blocks)
  const writing = !!pepper.writing
  const blockScope = scope === 'block' && !!selected
  useEffect(() => { if (!selected) setScope('page') }, [selected])

  const panel = useRef(null)
  // Opened from the bar with the page scrolled down: brought into view.
  useEffect(() => { if (open) panel.current?.scrollIntoView({ block: 'nearest' }) }, [open])

  if (!open && !pepper.done && !writing && !note && !wanted.length) return null
  return (
    <section ref={panel} aria-label={'Ask ' + ASSISTANT_NAME} style={{ scrollMarginTop: 170, scrollMarginBottom: 20 }}
      className="rounded-xl bg-muted px-4 py-3 space-y-3" data-testid="page-pepper">
      {open && (
        <div className="space-y-3">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0 pt-1.5">
              <h2 className="text-base font-extrabold">{emptyPage ? 'What is this page for?' : 'What should ' + ASSISTANT_NAME + ' do?'}</h2>
              <p className="text-sm text-muted-foreground">
                {emptyPage ? ASSISTANT_NAME + ' writes a first version. ' : 'Add a part, write or shorten words, change how it looks. '}
                Nothing is kept until you save, and you can undo it.
              </p>
            </div>
            <IconBtn icon={X} label="Close" onClick={onClose} data-testid="page-pepper-close-ask" />
          </div>
          {selected && (
            <Segmented label="What to change" value={scope} onChange={setScope} disabled={writing}
              options={[['page', 'The whole page'], ['block', 'Only ' + clipped(blockLabel(selected).name)]].map(([value, label]) => ({ value, label, testid: 'page-pepper-scope-' + value }))} />
          )}
          <AskRow testId="page-pepper-row" picks={PAGE_PICKS} writing={writing} busy={writing || assist.picturesBusy > 0}
            placeholder={emptyPage
              ? 'For example: our story, with a picture of the kitchen team and a button to book'
              : 'For example: add our opening hours under the welcome banner, on a darker background'}
            onWrite={brief => assist.ask(blockScope ? 'block' : 'page', { brief, blockId: blockScope ? selected.id : null })
              .then(ok => { if (ok) onClose() })} />
        </div>
      )}
      <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="page-pepper" waitScope={pepper.writing?.scope}
        summary={didWords} saveLine={null} undoLabel={'Undo ' + ASSISTANT_NAME + '\'s changes'} />
      {say && pepper.done && (
        <p className="text-sm" data-testid="page-pepper-say">
          <Sparkles className="inline w-4 h-4 mr-1 align-[-3px]" />{say}
        </p>
      )}
      {note && <div role="status"><Note tone={note.kind === 'error' ? 'late' : 'info'} testid="page-pepper-note">{note.text}</Note></div>}
      {wanted.length > 0 && <PicturesWanted items={wanted} assist={assist} onPicture={onPicture} writing={writing} />}
    </section>
  )
}

const clipped = name => (name.length > 28 ? name.slice(0, 27).trim() + '\u2026' : name)

// The pictures Pepper suggests, each with its three ways in.
function PicturesWanted({ items, assist, onPicture, writing }) {
  const { data: ai } = useAiStatus()
  const canMake = (ai?.image_makers || []).length > 0
  return (
    <div className="space-y-2" data-testid="page-pepper-pictures">
      <h3 className="text-base font-extrabold">Pictures {ASSISTANT_NAME} suggests</h3>
      {!canMake && (
        <p className="text-sm text-muted-foreground">
          Making pictures with {ASSISTANT_NAME} isn&apos;t set up for your group: upload one, or pick one from Media.
        </p>
      )}
      {items.map(item => (
        <WantedPicture key={item.key} item={item} canMake={canMake} assist={assist} onPicture={onPicture} writing={writing} />
      ))}
    </div>
  )
}

// writing: Pepper is answering another ask, so nothing goes onto the page now.
function WantedPicture({ item, canMake, assist, onPicture, writing = false }) {
  const api = useApi()
  const file = useRef(null)
  const [making, setMaking] = useState(false)      // the description shown to change, before Make the picture
  const [prompt, setPrompt] = useState(item.describe)
  const [shape, setShape] = useState('landscape')
  const [busy, setBusy] = useState(null)           // 'make' | 'upload'
  const [error, setError] = useState(null)
  const [library, setLibrary] = useState(false)

  function put(url, alt) {
    onPicture(item, url, alt)
    assist.dismiss(item.key)
  }

  async function make() {
    setBusy('make')
    setError(null)
    assist.pictureWork(1)
    try {
      const res = await api.post('/ai/images', { prompt: prompt.trim(), shape, alt_text: item.describe.slice(0, 300) })
      put(res.item.url, res.item.alt_text || item.describe)
    } catch (e) {
      setError(e?.body?.error || e?.message || 'The picture couldn\'t be made. Try again.')
    } finally {
      setBusy(null)
      assist.pictureWork(-1)
    }
  }

  async function upload(f) {
    if (!f) return
    setBusy('upload')
    setError(null)
    assist.pictureWork(1)
    try {
      const res = await uploadSiteImage(api, f)
      put(res.url, '')
    } catch (e) {
      setError(e?.body?.error || e?.message || 'The picture couldn\'t be uploaded. Try again.')
    } finally {
      setBusy(null)
      assist.pictureWork(-1)
      if (file.current) file.current.value = ''
    }
  }

  const ready = prompt.trim().length >= PROMPT_MIN
  return (
    <div className="rounded-xl bg-background p-3 space-y-3" data-testid="page-pepper-picture">
      <div className="flex items-start gap-2">
        <ImagePlus className="w-5 h-5 mt-0.5 shrink-0" />
        <p className="flex-1 min-w-0 text-sm">
          <span className="font-bold">{item.title || 'A picture'}:</span> {item.describe}
        </p>
        <IconBtn icon={X} label="Not now" onClick={() => assist.dismiss(item.key)} disabled={!!busy} className="-mt-3 -mr-2" />
      </div>
      {making ? (
        <div className="space-y-3">
          <Words label="What the picture shows" rows={3} value={prompt} maxLength={PROMPT_MAX} readOnly={!!busy}
            onChange={v => setPrompt(v.slice(0, PROMPT_MAX))} testid="page-pepper-picture-prompt" />
          <Segmented label="Shape" value={shape} onChange={setShape} disabled={!!busy} options={SHAPES} />
          <p className="text-sm text-muted-foreground">
            {ASSISTANT_NAME} makes one picture and keeps it in Media too, under {ASSISTANT_NAME} pictures. It counts towards your group&apos;s pictures for the day.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="next" busy={busy === 'make'} onClick={make} disabled={!ready || !!busy || writing} data-testid="page-pepper-picture-make">
              {busy !== 'make' && <Sparkles className="w-4 h-4" />}{busy === 'make' ? 'Making the picture' : 'Make the picture'}
            </Btn>
            <Btn kind="quiet" onClick={() => setMaking(false)} disabled={!!busy}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canMake && (
            <Btn onClick={() => setMaking(true)} disabled={!!busy || writing} data-testid="page-pepper-picture-ask">
              <Sparkles className="w-4 h-4" /> {ASSISTANT_NAME} makes it
            </Btn>
          )}
          <Btn busy={busy === 'upload'} onClick={() => file.current?.click()} disabled={!!busy || writing} data-testid="page-pepper-picture-upload">
            {busy !== 'upload' && <Upload className="w-4 h-4" />} Upload one
          </Btn>
          <Btn onClick={() => setLibrary(true)} disabled={!!busy || writing} data-testid="page-pepper-picture-library">
            <Images className="w-4 h-4" /> Pick from Media
          </Btn>
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files?.[0])} />
        </div>
      )}
      {error && <ErrorNote error={{ message: error }} />}
      {library && (
        <MediaLibraryModal open mode="picker" kind="image" onClose={() => setLibrary(false)}
          onPick={(url, picked) => { setLibrary(false); put(url, picked?.alt_text || '') }} />
      )}
    </div>
  )
}

/** The block's title for a suggested picture (the builder's own label). */
export function wantedWithTitles(wanted, blocks) {
  return wanted
    .map(w => {
      const b = findBlock(blocks, w.block)?.block
      return b ? { ...w, title: blockLabel(b).name } : null
    })
    .filter(Boolean)
}
