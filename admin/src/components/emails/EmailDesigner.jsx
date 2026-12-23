// components/emails/EmailDesigner.jsx (emails)
//
// The guest email designer, the Emails page's Designs tab (the email
// designer's spec section 4). One designer for every email a guest gets: a
// kind's design (its subject, inbox line and blocks: shared/emailDesign.js,
// the kinds in shared/emails/) or the look round them all.
//
// Header bar: the Location picker (All locations, then each venue) and the
// Email picker (Look (every email) first, then each kinds file's group),
// Write the email with Pepper, Send test, Reset and Save. The page opens on
// ?kind=<id> (or ?kind=look) and ?venue=<id>, and keeps them in the address
// as they change.
//
// Where a design comes from (spec 4.7): All locations edits the group's
// design (its row, else the built-in). A location shows the design it uses,
// its own, the group's or the built-in; Make one for this location copies
// it into the editor, saved as the location's row. An email that is the same
// at every location (venue: false) has no Location picker. The look is the
// group's; the Location picker changes only the colours it is previewed in.
//
// Save sends the whole design, subject and inbox line (or the whole look) in
// one PUT (rule 13), and is off while designProblems() / lookProblems() find
// an error: the same checks the API runs, as you type. Reset deletes the row
// (asked twice on the page), so the group's or the built-in design shows
// again. Leaving with changes not saved (another email, location, the look,
// another tab) asks first through website's leaveGuard.jsx. Send a test
// sends what is on screen, saved or not, with the sample fields.
//
// Pepper (PepperAssist.jsx, the Pepper assist spec 7.5.5): Write the email
// with Pepper in the bar, and Write this with Pepper under a text or footer
// block's words, for Guest emails Manage on an email that can be edited here
// (not the look, not a location that uses the group's design) when Pepper can
// chat (useAiStatus().can_chat). The answer loads as unsaved changes, shown
// in the preview at once; Undo puts the words back until Save, a load, the
// next answer or Close. While Pepper writes the boxes are read only and Save is
// off; the whole email's wait shows under the bar, a block's in its own row
// (nothing above the block moves). Save stays the only save.
//
// Layout: from 1015 px the blocks on the left (420 px, 360 px when the room
// is short) with the selected block's settings under it, the preview on the
// right at its true 600 px or scaled to fit; below 1015 px one column with an
// Edit / Preview switch. View only (Guest emails View): everything can be
// opened and previewed, nothing changed, saved or sent.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Eye, Loader2, Pencil, RotateCcw, Save, Send, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useGuard, useReportUnsaved } from '@/components/website-builder/leaveGuard'
import { useAiStatus } from '@/components/ai/ChatView'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { GROUPS, KIND_LIST, kindOf } from '@shared/emails/index.js'
import {
  BLOCK_TYPES, LIMITS, defaultLook, designProblems, lookProblems, hasErrors, tokenColours,
} from '@shared/emailDesign.js'
import { BlockList } from './BlockList'
import { LookEditor } from './LookEditor'
import { EmailPreview } from './EmailPreview'
import { LineInput, Problems } from './FieldPicker'
import { Segmented } from './BlockInspector'
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { wroteWords } from './PepperAssist'
import { useUnsavedWork } from '@/components/layout/leaveGuard'

export const LOOK = 'look'

// A design's three parts, copied (never the kind's own built-in objects).
const pickDesign = x => ({ subject: x.subject ?? '', preheader: x.preheader ?? '', design: structuredClone(x.design) })

function useMedia(query) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const change = () => setOn(mq.matches)
    change()
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [query])
  return on
}

function savedWords(row) {
  if (!row?.updated_at) return ''
  const when = new Date(row.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return 'Saved ' + when + (row.updated_by ? ' by ' + row.updated_by : '') + '.'
}

export default function EmailDesigner({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const guard = useGuard()
  const [params, setParams] = useSearchParams()
  const wide = useMedia('(min-width: 1015px)')
  const [pane, setPane] = useState('edit')   // below 1015 px: 'edit' | 'preview'

  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const { data: ai } = useAiStatus()

  // ── What is open ──────────────────────────────────────────
  const kindParam = params.get('kind')
  const kindId = kindParam === LOOK || kindOf(kindParam) ? kindParam : KIND_LIST[0]?.id
  const isLook = kindId === LOOK
  const kind = isLook ? null : kindOf(kindId)
  const groupOnly = kind?.venue === false
  const venueParam = params.get('venue') || null
  const venueKnown = !venueParam || !venuesLoaded || venues.some(v => v.id === venueParam)
  const venueId = groupOnly || !venueKnown ? null : venueParam

  function pick(next) {
    const p = new URLSearchParams(params)
    if (next.kind !== undefined) p.set('kind', next.kind)
    if (next.venue !== undefined) { if (next.venue) p.set('venue', next.venue); else p.delete('venue') }
    setParams(p, { replace: true })
  }

  const ctxQ = useQuery({
    queryKey: ['email-context', venueId],
    queryFn: () => api.get('/email-templates/context' + (venueId ? '?venue_id=' + venueId : '')),
  })
  const ctx = ctxQ.data
  const ready = !!ctx && (ctx.venue_id ?? null) === venueId
  const designs = ctx?.designs || []
  const groupRow = kind ? designs.find(d => d.kind === kind.id && !d.venue_id) || null : null
  const venueRow = kind && venueId ? designs.find(d => d.kind === kind.id && d.venue_id === venueId) || null : null

  // ── The draft ─────────────────────────────────────────────
  const [draft, setDraft] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [own, setOwn] = useState(false)          // Make one for this location, not saved yet
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState(null)
  const [ask, setAsk] = useState(null)           // 'test' | 'reset' | 'reset-sure' | 'pepper' | null
  const [note, setNote] = useState(null)         // { kind: 'saved' | 'sent' | 'error' | 'info', text }
  const [refusal, setRefusal] = useState(null)   // the server's 422: { at, problems }
  const loaded = useRef(null)
  const loadKey = isLook ? LOOK + '|' + reload : kindId + '|' + (venueId || '') + '|' + reload

  useEffect(() => {
    if (!ready || loaded.current === loadKey) return
    loaded.current = loadKey
    let d
    if (isLook) d = { look: structuredClone(ctx.look?.look || defaultLook()) }
    else if (venueRow) d = pickDesign(venueRow)
    else d = pickDesign(groupRow || kind.builtIn)
    setDraft(d)
    setBaseline(JSON.stringify(d))
    setOwn(false)
    setSelected(null)
    setAsk(null)
    setNote(null)
    setRefusal(null)
  // Loaded once per email, location and reset; a refetch keeps the draft.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, loadKey])

  // Pepper's words: a new loadKey also drops what Pepper wrote and an answer
  // still on its way (the hook's own effect). The ask posts the draft as it
  // is on screen; the proposal comes back as the next draft, never saved.
  const pepper = usePepperProposal({
    draft, setDraft, loadKey, loaded, setNote,
    send: async (d, scope, { blockId = null, brief }) => {
      const res = await api.post('/ai/email-templates/words', {
        venue_id: venueId, kind: kind.id,
        subject: d.subject, preheader: d.preheader, design: d.design,
        scope, block_id: scope === 'block' ? blockId : null, brief,
      })
      const p = res?.proposal || {}
      return { next: { subject: p.subject ?? '', preheader: p.preheader ?? '', design: p.design }, changed: res?.changed, notes: res?.notes }
    },
  })

  const current = ready && loaded.current === loadKey && draft
  const editable = canManage && (isLook || !venueId || !!venueRow || own)
  const canAsk = canManage && editable && !!current && !isLook && !!ai?.can_chat
  // The boxes are read only while Pepper writes: its answer replaces them.
  const locked = !editable || !!pepper.writing
  const draftStr = current ? JSON.stringify(draft) : ''
  const dirty = !!current && editable && draftStr !== baseline
  useUnsavedWork(dirty)

  const brand = ctx?.brand
  const tenantId = me?.current_tenant?.id
  const problems = useMemo(() => {
    if (!current) return []
    if (isLook) return lookProblems(draft.look, { brand, tenantId })
    return designProblems(draft.design, kind, { subject: draft.subject, preheader: draft.preheader, brand, tenantId })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStr, kindId, brand, tenantId])
  const shown = refusal && refusal.at === draftStr ? refusal.problems : problems
  const errors = hasErrors(shown)
  const tokens = useMemo(() => tokenColours(brand?.colours), [brand])

  // The look is previewed round the first email, as the location has it.
  const lookKind = KIND_LIST[0]
  const lookShownWith = useMemo(() => {
    if (!lookKind) return null
    const v = venueId && designs.find(d => d.kind === lookKind.id && d.venue_id === venueId)
    const g = designs.find(d => d.kind === lookKind.id && !d.venue_id)
    return pickDesign(v || g || lookKind.builtIn)
  }, [designs, venueId, lookKind])

  const previewBody = !current ? null : isLook
    ? { venue_id: venueId, kind: lookKind.id, subject: lookShownWith.subject, preheader: lookShownWith.preheader, design: lookShownWith.design, look: draft.look }
    : { venue_id: venueId, kind: kind.id, subject: draft.subject, preheader: draft.preheader, design: draft.design, look: null }

  // ── Save, Reset, Send a test ──────────────────────────────
  const save = useMutation({
    mutationFn: ({ d }) => (isLook
      ? api.put('/email-templates/look', { look: d.look })
      : api.put('/email-templates/designs', { venue_id: venueId, kind: kind.id, subject: d.subject, preheader: d.preheader, design: d.design })),
    onSuccess: (row, { d, key }) => {
      qc.invalidateQueries({ queryKey: ['email-context'] })
      if (loaded.current !== key) return
      setBaseline(JSON.stringify(d))
      pepper.close()
      const warnings = (row?.problems || []).filter(p => p.level === 'warning').length
      setNote({ kind: 'saved', text: 'Saved.' + (warnings ? ' ' + warnings + (warnings === 1 ? ' warning' : ' warnings') + ': see the marked blocks.' : '') })
    },
    onError: (e, { d }) => {
      if (e.status === 422 && Array.isArray(e.body?.problems)) setRefusal({ at: JSON.stringify(d), problems: e.body.problems })
      setNote({ kind: 'error', text: e.body?.error || e.message || 'Not saved.' })
    },
  })
  useReportUnsaved(dirty && !save.isPending)

  const resetRow = isLook ? null : venueId ? venueRow : groupRow
  const canReset = canManage && !!current && (isLook ? !!ctx?.look : venueId ? (!!venueRow || own) : !!groupRow)
  // Make one for this location, not saved: Reset only drops the copy.
  const unsavedOwn = !isLook && !!venueId && !venueRow && own
  const resetWords = isLook ? 'Use the built-in look' : unsavedOwn ? 'Discard it' : venueId ? 'Use the group\'s design' : 'Reset to the built-in design'
  const resetAsk = isLook ? 'Use the built-in look? The group\'s look is deleted.'
    : unsavedOwn ? 'Discard this location\'s design? It isn\'t saved: the location goes on using ' + (groupRow ? 'the group\'s design.' : 'the built-in design.')
      : venueId ? 'Use the group\'s design? This location\'s own design is deleted.'
        : 'Reset to the built-in design? The group\'s design for this email is deleted.'
  const resetSure = unsavedOwn ? 'Are you sure? What you made here is lost.' : 'Are you sure? This can\'t be undone.'
  const reset = useMutation({
    mutationFn: () => (isLook
      ? api.delete('/email-templates/look')
      : resetRow ? api.delete('/email-templates/designs/' + resetRow.id) : Promise.resolve(null)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['email-context'] })
      setReload(r => r + 1)
    },
    onError: e => setNote({ kind: 'error', text: e.body?.error || e.message || 'Not reset.' }),
  })

  const [to, setTo] = useState('')
  useEffect(() => { if (!to && me?.email) setTo(me.email) }, [me?.email]) // eslint-disable-line react-hooks/exhaustive-deps
  const test = useMutation({
    mutationFn: () => api.post('/email-templates/test', { ...previewBody, to: to.trim() }),
    onSuccess: r => { setAsk(null); setNote({ kind: 'sent', text: 'Test sent to ' + r.to + ': ' + r.subject }) },
    onError: e => {
      if (e.status === 422 && Array.isArray(e.body?.problems)) setRefusal({ at: draftStr, problems: e.body.problems })
      setNote({ kind: 'error', text: e.body?.error || e.message || 'The test was not sent.' })
    },
  })

  function makeOwn() {
    setOwn(true)
    setBaseline(null)
    setNote(null)
  }

  // ── Layout ────────────────────────────────────────────────
  // The room the two panes share, watched from when their container mounts
  // (after Loading, and again when the layout changes at 1015 px).
  const [room, setRoom] = useState(1200)
  const watching = useRef(null)
  const body = useCallback(el => {
    watching.current?.disconnect()
    watching.current = null
    if (!el) return
    const measure = () => setRoom(el.clientWidth || 1200)
    measure()
    watching.current = new ResizeObserver(measure)
    watching.current.observe(el)
  }, [])
  const listWidth = room >= 1040 ? 420 : 360

  const source = !kind ? null
    : groupOnly ? { words: 'This email (' + kind.label + ') is the same at every location.', row: groupRow }
    : !venueId ? { words: groupRow ? 'The group\'s design: every location without its own design uses it.' : 'The built-in design: every location without its own design uses it. Change it and save to make it the group\'s.', row: groupRow }
    : venueRow ? { words: 'This location\'s own design.', row: venueRow }
    : own ? { words: 'This location\'s own design, not saved yet.' }
    : { words: groupRow ? 'This location uses the group\'s design.' : 'This location uses the built-in design.', inherits: true }

  const edit = !current ? null : (
    <div className="space-y-3 p-3" data-testid="email-editor">
      {isLook ? (
        <>
          <Card>
            <p className="text-sm">{ctx?.look ? 'The group\'s look.' : 'The built-in look.'} <span className="text-muted-foreground">{savedWords(ctx?.look)}</span></p>
            <p className="text-xs text-muted-foreground mt-1">The preview shows it round the {lookKind?.label?.toLowerCase()} email.</p>
          </Card>
          <LookEditor look={draft.look} onChange={look => setDraft(d => ({ ...d, look }))}
            ctx={{ tokens, readOnly: !editable, problems: shown }} />
        </>
      ) : (
        <>
          <Card testId="email-source">
            <p className="text-sm" data-source={venueRow ? 'venue' : own ? 'own' : groupRow ? 'group' : 'built_in'}>
              {source.words} <span className="text-muted-foreground">{savedWords(source.row)}</span>
            </p>
            {source.inherits && canManage && (
              <button type="button" onClick={makeOwn} data-testid="email-make-own"
                className="mt-2 min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
                Make one for this location
              </button>
            )}
          </Card>
          <div className="bg-background border rounded-xl overflow-hidden">
            <div className="px-4 py-2 section-head"><h3 className="text-sm font-semibold">Subject and inbox line</h3></div>
            <ReadOnlyFieldset disabled={locked} className="p-3 space-y-3">
              <LineInput label="Subject" value={draft.subject} onChange={v => setDraft(d => ({ ...d, subject: v }))}
                fields={kind.fields} only={kind.subject_fields} maxLength={LIMITS.subject} readOnly={locked}
                problems={shown.filter(p => p.where === 'subject')} testId="email-subject" />
              <LineInput label="Inbox line (preheader)" value={draft.preheader} onChange={v => setDraft(d => ({ ...d, preheader: v }))}
                fields={kind.fields} maxLength={LIMITS.preheader} readOnly={locked}
                hint="Shown after the subject in most inboxes."
                problems={shown.filter(p => p.where === 'preheader')} testId="email-preheader" />
            </ReadOnlyFieldset>
          </div>
          <div className="bg-background border rounded-xl overflow-hidden">
            <div className="px-4 py-2 section-head"><h3 className="text-sm font-semibold">Blocks</h3></div>
            <Problems list={shown.filter(p => p.where === 'blocks' && !p.block)} className="px-3 pb-1" />
            <BlockList blocks={draft.design.blocks} listName="the email" types={BLOCK_TYPES}
              onChange={blocks => setDraft(d => ({ ...d, design: { ...d.design, blocks } }))}
              selectedId={selected} onSelect={setSelected} testId="email-blocks"
              ctx={{
                fields: kind.fields, kind, tokens, readOnly: locked, problems: shown.filter(p => p.where === 'blocks'),
                // A text or footer block's Write this with Pepper (BlockInspector).
                pepper: {
                  canAsk,
                  busy: !!pepper.writing,
                  writing: pepper.writing?.scope === 'block' ? pepper.writing.blockId : null,
                  wrote: (pepper.done?.changed || []).filter(c => c.block).map(c => c.block),
                  ask: (blockId, brief) => pepper.ask('block', { blockId, brief }),
                  stop: pepper.stop,
                },
              }} />
          </div>
        </>
      )}
    </div>
  )

  const preview = !current ? null : (
    <div className="p-3">
      <EmailPreview body={previewBody} blocked={hasErrors(problems)} problems={problems} />
    </div>
  )

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="email-designer">
      {/* Header bar */}
      <div className="bg-background border-b px-3 py-2 flex flex-wrap items-end gap-2 shrink-0">
        <label className="w-full sm:w-auto">
          <span className="block text-[11px] text-muted-foreground mb-0.5">Location</span>
          <select value={venueId || ''} disabled={groupOnly} data-testid="email-location"
            title={groupOnly ? 'This email is the same at every location' : undefined}
            onChange={e => { const v = e.target.value || null; if (isLook) pick({ venue: v }); else guard(() => pick({ venue: v })) }}
            className="w-full sm:w-56 h-12 border rounded-md px-2 text-sm bg-background touch-manipulation disabled:opacity-60">
            <option value="">All locations</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="w-full sm:w-auto">
          <span className="block text-[11px] text-muted-foreground mb-0.5">Email</span>
          <select value={kindId || ''} data-testid="email-kind"
            onChange={e => { const k = e.target.value; guard(() => pick({ kind: k })) }}
            className="w-full sm:w-64 h-12 border rounded-md px-2 text-sm bg-background touch-manipulation">
            <option value={LOOK}>Look (every email)</option>
            {GROUPS.map(g => (
              <optgroup key={g.area} label={g.label}>
                {g.kinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="flex-1" />
        {canManage && current && (
          <div className="flex flex-wrap gap-2">
            {canAsk && (
              <button type="button" onClick={() => setAsk(a => (a === 'pepper' ? null : 'pepper'))} aria-expanded={ask === 'pepper'}
                data-testid="email-pepper-open"
                className="h-12 px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
                <Sparkles className="w-4 h-4" />{'Write the email with ' + ASSISTANT_NAME}
              </button>
            )}
            <button type="button" onClick={() => setAsk(a => (a === 'test' ? null : 'test'))} aria-expanded={ask === 'test'}
              data-testid="email-test-open"
              className="h-12 px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
              <Send className="w-4 h-4" />Send test
            </button>
            {canReset && (
              <button type="button" onClick={() => setAsk(a => (a === 'reset' || a === 'reset-sure' ? null : 'reset'))}
                aria-expanded={ask === 'reset' || ask === 'reset-sure'} data-testid="email-reset"
                className="h-12 px-3 rounded-md border text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
                <RotateCcw className="w-4 h-4" />Reset
              </button>
            )}
            {editable && (
              <button type="button" onClick={() => save.mutate({ d: draft, key: loadKey })} data-testid="email-save"
                disabled={!dirty || errors || save.isPending || !!pepper.writing}
                title={pepper.writing ? ASSISTANT_NAME + ' is writing' : errors ? 'Put the problems right to save' : !dirty ? 'No changes to save' : undefined}
                className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
                {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save
              </button>
            )}
          </div>
        )}
      </div>

      {/* Questions and answers under the bar */}
      {((ask && (ask !== 'pepper' || canAsk)) || note || (dirty && errors) || pepper.writing?.scope === 'email' || pepper.done) && (
        <div className="bg-background border-b px-3 py-2 space-y-2 shrink-0">
          {ask === 'pepper' && canAsk && (
            <div className="space-y-2" data-testid="email-pepper-ask">
              <p className="text-xs text-muted-foreground">
                {ASSISTANT_NAME} rewrites the subject, the inbox line and the words in every heading, text, button and
                footer. Pictures, links, the details and the look stay as they are.
              </p>
              <AskRow testId="email-pepper-row" writing={pepper.writing?.scope === 'email'} busy={!!pepper.writing}
                placeholder="For example: a warm welcome for our new Sunday brunch; mention parking at the back"
                onWrite={brief => pepper.ask('email', { brief }).then(ok => { if (ok) setAsk(a => (a === 'pepper' ? null : a)) })} />
            </div>
          )}
          {ask === 'test' && (
            <div className="flex flex-wrap items-center gap-2" data-testid="email-test-row">
              <input type="email" value={to} onChange={e => setTo(e.target.value)} aria-label="Send the test to"
                placeholder="name@example.com"
                className="flex-1 min-w-[200px] h-12 border rounded-md px-3 text-sm bg-background touch-manipulation" />
              <button type="button" onClick={() => test.mutate()} disabled={!to.trim() || errors || test.isPending} data-testid="email-test-send"
                className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
                {test.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}Send
              </button>
              <p className="w-full text-[11px] text-muted-foreground">
                Sends what is on screen, saved or not, with example details. The subject starts [TEST].
              </p>
            </div>
          )}
          {(ask === 'reset' || ask === 'reset-sure') && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-2" role="alert" data-testid="email-reset-ask">
              <p className="text-sm">{ask === 'reset' ? resetAsk : resetSure}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setAsk(null)}
                  className="min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">Keep it</button>
                <button type="button" disabled={reset.isPending} data-testid={ask === 'reset' ? 'email-reset-1' : 'email-reset-2'}
                  onClick={() => (ask === 'reset' ? setAsk('reset-sure') : reset.mutate())}
                  className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
                  {reset.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                  {ask === 'reset' ? resetWords : 'Yes, ' + resetWords.charAt(0).toLowerCase() + resetWords.slice(1)}
                </button>
              </div>
            </div>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="email-pepper" waitScope="email" summary={wroteWords} />
          {dirty && errors && <p className="text-xs text-destructive">Put the problems marked below right to save.</p>}
          {note && (
            <p className={cn('text-sm', note.kind === 'error' ? 'text-destructive' : note.kind === 'info' ? 'text-muted-foreground' : 'text-emerald-700')}
              role="status" data-testid="email-note">
              {note.text}
            </p>
          )}
        </div>
      )}

      {!wide && current && (
        <div className="bg-background border-b px-3 py-2 shrink-0">
          <Segmented value={pane} onChange={setPane} testId="email-pane"
            options={[{ value: 'edit', label: 'Edit', icon: Pencil, text: true }, { value: 'preview', label: 'Preview', icon: Eye, text: true }]} />
        </div>
      )}

      {ctxQ.isError ? (
        <p className="p-6 text-sm text-destructive">The emails could not be loaded: {ctxQ.error?.body?.error || ctxQ.error?.message}</p>
      ) : !current ? (
        <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />Loading...
        </div>
      ) : wide ? (
        <div ref={body} className="flex-1 min-h-0 flex">
          <div className="shrink-0 overflow-y-auto border-r bg-page" style={{ width: listWidth }}>{edit}</div>
          <div className="flex-1 min-w-0 overflow-y-auto bg-ground">{preview}</div>
        </div>
      ) : (
        <div ref={body} className="flex-1 min-h-0 overflow-y-auto bg-page">{pane === 'edit' ? edit : preview}</div>
      )}
    </div>
  )
}

function Card({ children, testId }) {
  return <div className="bg-background border rounded-xl px-4 py-3" data-testid={testId}>{children}</div>
}
