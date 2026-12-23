// components/emails/EmailDesigner.jsx (emails)
//
// The guest email designer: one email of the Emails page (?kind=<id>), or the
// look round them all (?kind=look). One designer for every email a guest
// gets: a kind's design is its subject, inbox line and blocks
// (shared/emailDesign.js, the kinds in shared/emails/).
//
// The bar: back to the list, the email's name (a list, to go straight to
// another), whether it is saved, Write the email with Pepper, Send a test and
// Save. The venue is in the first tile, beside whose words these are; both
// are in the address (?kind= and ?venue=).
//
// Where a design comes from (the email designer's spec 4.7): Every venue
// edits the group's design (its row, else the built-in: "the standard
// words"). A venue shows the design it uses, its own, the group's or the
// standard one; Give it its own words copies that into the editor, saved as
// the venue's row. An email that is the same at every venue (venue: false)
// has no list of venues. The look is the group's; the venue changes only the
// colours it is previewed in.
//
// Save sends the whole design, subject and inbox line (or the whole look) in
// one PUT (rule 13), and is off while designProblems() / lookProblems() find
// an error: the same checks the API runs, as you type. Going back to the
// standard (or the group's) words deletes the row, asked about first. Leaving
// with changes not saved (another email, another venue, the list) asks
// first through the office's question (layout/leaveGuard.jsx). A test sends
// what is on screen, saved or not, with the sample fields.
//
// Pepper (PepperAssist.jsx, the Pepper assist spec 7.5.5): Write the email
// with Pepper in the bar, and Write this with Pepper under a text or footer
// block's words, for Guest emails Manage on an email that can be edited here
// (not the look, not a venue that uses the group's design) when Pepper can
// chat (useAiStatus().can_chat). The answer loads as unsaved changes, shown
// in the preview at once; Undo puts the words back until Save, a load, the
// next answer or Close. While Pepper writes the boxes are read only and Save is
// off; the whole email's wait shows under the bar, a block's in its own row
// (nothing above the block moves). Save stays the only save.
//
// Layout: from 1015 px the words on the left (420 px, 360 px when the room
// is short) with the selected block's settings under it, the preview on the
// right at its true 600 px or scaled to fit; below 1015 px one column with an
// Edit / Preview switch. View only (Guest emails View): everything can be
// opened and previewed, nothing changed, saved or sent.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check as Tick, Eye, Loader2, Pencil, Send, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  Ask, Btn, Chip, ErrorNote, Field, IconBtn, Modal, Note, Pick, Section, Segmented, ViewOnly, WorkBar, inputCls,
} from '@/components/kit'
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
import { AskRow, PepperStrip, usePepperProposal } from '@/components/ai/PepperAssist'
import { wroteWords } from './PepperAssist'
import { sourceWords } from './emailWords'
import { testFailed } from './sentWords'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'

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

/** perm: usePermission('email_templates')'s answer. onBack: to the list of emails. */
export default function EmailDesigner({ perm, onBack }) {
  const { canManage } = perm
  const api = useApi()
  const qc = useQueryClient()
  const guard = useLeaveQuestion()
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
  const [own, setOwn] = useState(false)          // its own words asked for, not saved yet
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState(null)
  const [ask, setAsk] = useState(null)           // 'test' | 'reset' | 'pepper' | null
  const [note, setNote] = useState(null)         // { kind: 'saved' | 'sent' | 'error' | 'info', text }; here: a save of what is open failed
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
  // Loaded once per email, venue and reset; a refetch keeps the draft.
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

  // The look is previewed round the first email, as the venue has it.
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
      setNote({ kind: 'saved', warnings })
    },
    onError: (e, { d, key, name: of }) => {
      // Another email is open by now: say which one it was.
      const here = loaded.current === key
      if (here && e.status === 422 && Array.isArray(e.body?.problems)) setRefusal({ at: JSON.stringify(d), problems: e.body.problems })
      setNote({ kind: 'error', here, text: (here ? 'Not saved. ' : of + ' was not saved. ') + (e.body?.error || e.message || 'Try again.') })
    },
  })

  const resetRow = isLook ? null : venueId ? venueRow : groupRow
  const canReset = canManage && !!current && (isLook ? !!ctx?.look : venueId ? (!!venueRow || own) : !!groupRow)
  // A venue's own words, not saved yet: going back only drops the copy.
  const unsavedOwn = !isLook && !!venueId && !venueRow && own
  const venueName = venues.find(v => v.id === venueId)?.name || 'this venue'
  const back = isLook ? 'the standard look' : venueId && groupRow ? "your group's words" : 'the standard words'
  const resetWords = unsavedOwn ? 'Drop them' : 'Go back to ' + back
  const resetAsk = unsavedOwn
    ? { title: 'Drop the words you made for ' + venueName + '?', text: 'They aren\'t saved. ' + venueName + ' goes on sending ' + back + '.', yes: 'Yes, drop them' }
    : { title: 'Go back to ' + back + '?',
      text: (isLook ? 'Your own look is deleted, on every email.' : (venueId ? venueName + "'s own words are" : 'Your own words for this email are') + ' deleted.') + ' This can\'t be undone.',
      yes: 'Yes, go back to ' + back }
  const reset = useMutation({
    mutationFn: () => (isLook
      ? api.delete('/email-templates/look')
      : resetRow ? api.delete('/email-templates/designs/' + resetRow.id) : Promise.resolve(null)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['email-context'] })
      setReload(r => r + 1)
    },
  })

  const [to, setTo] = useState('')
  useEffect(() => { if (!to && me?.email) setTo(me.email) }, [me?.email]) // eslint-disable-line react-hooks/exhaustive-deps
  const test = useMutation({
    mutationFn: () => api.post('/email-templates/test', { ...previewBody, to: to.trim() }),
    onSuccess: r => { setAsk(null); setNote({ kind: 'sent', text: 'Test sent to ' + r.to + '. Its subject is ' + r.subject }) },
    onError: e => { if (e.status === 422 && Array.isArray(e.body?.problems)) setRefusal({ at: draftStr, problems: e.body.problems }) },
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

  const name = isLook ? 'The look of every email' : kind.label
  const inherits = !isLook && !!venueId && !venueRow && !own
  const says = isLook ? (ctx?.look ? 'Your own look, round every email guests get.' : 'The standard look, round every email guests get. Change it and save, and it is yours.')
    : sourceWords({ groupRow, venueRow, own, venueName: venueId ? venueName : null, groupOnly })
  const savedRow = isLook ? ctx?.look : inherits || own ? null : venueRow || groupRow
  // Unsaved, or saved and not touched since: "Saved" never sits beside a changed box.
  const justSaved = note?.kind === 'saved' && !dirty
  // "Not saved" goes once there is nothing left to save.
  const said = note && note.kind !== 'saved' && !(note.here && !dirty) ? note : null
  const lookAgain = note?.kind === 'saved' && note.warnings > 0 && !dirty

  // Whose words these are, and where they go.
  const source = !current ? null : (
    <Section testid="email-source" title={isLook ? 'The look' : 'Whose words'} bodyClass="p-4 space-y-3">
      {!groupOnly && venues.length > 0 && (
        <Field label={isLook ? 'Shown in the colours of' : 'Sent at'}>
          <Pick value={venueId || ''} label={isLook ? 'Shown in the colours of' : 'Sent at'} className="w-full" data-testid="email-location"
            onChange={v => { const next = () => pick({ venue: v || null }); if (isLook) next(); else guard(next) }}
            options={[{ value: '', label: isLook ? 'Your group' : 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
        </Field>
      )}
      <p className="text-sm" data-source={isLook ? undefined : venueRow ? 'venue' : own ? 'own' : groupRow ? 'group' : 'built_in'}>
        {says} {savedRow && <span className="text-muted-foreground">{savedWords(savedRow)}</span>}
      </p>
      {inherits && canManage && <Btn kind="next" onClick={makeOwn} data-testid="email-make-own" className="max-w-full"><span className="truncate">Give {venueName} its own words</span></Btn>}
      {canReset && (ask === 'reset'
        ? (
          <div data-testid="email-reset-ask">
            <Ask {...resetAsk} no={isLook ? 'Keep it' : 'Keep them'} busy={reset.isPending} error={reset.error} testid="email-reset"
              onYes={() => (unsavedOwn ? setReload(r => r + 1) : reset.mutate())} onNo={() => { reset.reset(); setAsk(null) }} />
          </div>
        ) : <Btn onClick={() => setAsk('reset')} data-testid="email-reset" className="max-w-full h-auto min-h-[48px] py-2 whitespace-normal text-left">{resetWords}</Btn>)}
    </Section>
  )

  const edit = !current ? null : (
    <div className="space-y-3 p-3 sm:p-4" data-testid="email-editor">
      {source}
      {isLook ? (
        <LookEditor look={draft.look} onChange={look => setDraft(d => ({ ...d, look }))}
          ctx={{ tokens, readOnly: !editable, problems: shown }} />
      ) : (
        <>
          <Section title="In the inbox" bodyClass="p-4 space-y-0">
            <ReadOnlyFieldset disabled={locked} className="space-y-4">
              <LineInput label="Subject" value={draft.subject} onChange={v => setDraft(d => ({ ...d, subject: v }))}
                fields={kind.fields} only={kind.subject_fields} maxLength={LIMITS.subject} readOnly={locked}
                problems={shown.filter(p => p.where === 'subject')} testId="email-subject" />
              <LineInput label="Inbox line" value={draft.preheader} onChange={v => setDraft(d => ({ ...d, preheader: v }))}
                fields={kind.fields} maxLength={LIMITS.preheader} readOnly={locked}
                hint="The quiet line most inboxes show after the subject."
                problems={shown.filter(p => p.where === 'preheader')} testId="email-preheader" />
            </ReadOnlyFieldset>
          </Section>
          <Section title="In the email" hint={editable ? 'Tap a part to change it. Drag it to move it.' : undefined} bodyClass="p-2 space-y-0">
            <Problems list={shown.filter(p => p.where === 'blocks' && !p.block)} className="px-2 pb-2" />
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
          </Section>
        </>
      )}
    </div>
  )

  const preview = !current ? null : (
    <div className="p-3 sm:p-4">
      <EmailPreview body={previewBody} blocked={hasErrors(problems)} problems={problems}
        about={isLook ? 'The look, shown round ' + lookKind?.label + '.' : null} />
    </div>
  )

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="email-designer">
      <WorkBar className="flex-wrap border-b" title={(
        <span className="inline-flex items-center gap-1">
          <IconBtn icon={ArrowLeft} label="All emails" onClick={() => guard(onBack)} data-testid="email-all" className="-ml-3" />
          <Pick value={kindId || ''} label="Email" data-testid="email-kind" onChange={k => guard(() => pick({ kind: k }))}
            className="max-w-[15rem] xl:max-w-[17rem] truncate border-transparent bg-transparent pl-1 font-extrabold office:!text-[1.25rem] hover:bg-accent">
            {GROUPS.map(g => (
              <optgroup key={g.area} label={g.label}>
                {g.kinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
              </optgroup>
            ))}
            <optgroup label="Round every email"><option value={LOOK}>The look</option></optgroup>
          </Pick>
        </span>
      )}>
        <span role="status">
          {dirty ? <Chip tone="due">Not saved yet</Chip>
            : justSaved && <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700" data-testid="email-note"><Tick className="w-4 h-4" />Saved</span>}
        </span>
        <ViewOnly perm={perm} />
        <span className="flex-1" />
        {canManage && current && (
          <>
            {canAsk && (
              <Btn onClick={() => setAsk(a => (a === 'pepper' ? null : 'pepper'))} aria-expanded={ask === 'pepper'} data-testid="email-pepper-open"
                aria-label={'Write the email with ' + ASSISTANT_NAME}>
                <Sparkles className="w-4 h-4" /><span><span className="hidden xl:inline">Write with </span>{ASSISTANT_NAME}</span>
              </Btn>
            )}
            <Btn onClick={() => { test.reset(); setAsk('test') }} data-testid="email-test-open"><Send className="w-4 h-4" />Send a test</Btn>
            {editable && (
              <Btn kind={dirty ? 'main' : 'plain'} busy={save.isPending} disabled={!dirty || errors || !!pepper.writing} data-testid="email-save"
                onClick={() => save.mutate({ d: draft, key: loadKey, name })}
                title={pepper.writing ? ASSISTANT_NAME + ' is writing' : errors ? 'Put the problems right to save' : !dirty ? 'No changes to save' : undefined}>
                Save changes
              </Btn>
            )}
          </>
        )}
      </WorkBar>

      {/* What is being asked, and what came of it, under the bar */}
      {((ask === 'pepper' && canAsk) || said || lookAgain || (dirty && errors) || pepper.writing?.scope === 'email' || pepper.done) && (
        <div className="border-b px-4 sm:px-6 py-3 space-y-2 shrink-0">
          {ask === 'pepper' && canAsk && (
            <div className="space-y-2" data-testid="email-pepper-ask">
              <p className="text-sm text-muted-foreground">
                {ASSISTANT_NAME} rewrites the subject, the inbox line and the words in every heading, text, button and
                footer. Pictures, links, the details and the look stay as they are.
              </p>
              <AskRow testId="email-pepper-row" writing={pepper.writing?.scope === 'email'} busy={!!pepper.writing}
                placeholder="For example: a warm welcome for our new Sunday brunch; mention parking at the back"
                onWrite={brief => pepper.ask('email', { brief }).then(ok => { if (ok) setAsk(a => (a === 'pepper' ? null : a)) })} />
            </div>
          )}
          <PepperStrip key={pepper.done?.id ?? 'pepper'} pepper={pepper} wide={wide} testId="email-pepper" waitScope="email" summary={wroteWords} />
          {dirty && errors && <Note tone="late" testid="email-errors">This can&apos;t be saved yet. Put right what is marked in red.</Note>}
          {lookAgain && (
            <Note testid="email-warnings">Saved. {note.warnings === 1 ? 'One thing is' : note.warnings + ' things are'} worth a look: the parts marked in amber.</Note>
          )}
          {said && <Note tone={said.kind === 'error' ? 'late' : said.kind === 'info' ? 'info' : 'done'} testid="email-note"><span role="status">{said.text}</span></Note>}
        </div>
      )}

      {!wide && current && (
        <div className="border-b px-3 py-2 shrink-0">
          <Segmented value={pane} onChange={setPane} testid="email-pane" label="Edit or preview"
            options={[{ value: 'edit', label: 'Change it', icon: Pencil }, { value: 'preview', label: 'See it', icon: Eye }]} />
        </div>
      )}

      {ctxQ.isError ? (
        <div className="p-6"><ErrorNote error={ctxQ.error} /></div>
      ) : !current ? (
        <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
      ) : wide ? (
        <div ref={body} className="flex-1 min-h-0 flex">
          <div className="shrink-0 overflow-y-auto border-r bg-page" style={{ width: listWidth }}>{edit}</div>
          <div className="flex-1 min-w-0 overflow-y-auto bg-ground">{preview}</div>
        </div>
      ) : (
        <div ref={body} className={'flex-1 min-h-0 overflow-y-auto ' + (pane === 'edit' ? 'bg-page' : 'bg-ground')}>{pane === 'edit' ? edit : preview}</div>
      )}

      {ask === 'test' && (
        <Modal title="Send a test" onClose={() => setAsk(null)} dirty={false} testid="email-test-row"
          footer={<>
            <Btn kind="main" busy={test.isPending} disabled={!to.trim() || errors} onClick={() => test.mutate()} data-testid="email-test-send">Send the test</Btn>
            <Btn onClick={() => setAsk(null)}>Cancel</Btn>
          </>}>
          <Field label="To"><input type="email" inputMode="email" value={to} onChange={e => setTo(e.target.value)} aria-label="Send the test to" placeholder="name@example.com" className={inputCls} /></Field>
          <p className="text-sm text-muted-foreground">
            It goes as it is on screen{dirty ? ', with the changes you haven\'t saved,' : ''} and with a made-up guest. Its subject starts with [TEST].
          </p>
          {errors && <Note tone="late">Put right what is marked in red first.</Note>}
          <ErrorNote error={test.error && testFailed(test.error)} />
        </Modal>
      )}
    </div>
  )
}
