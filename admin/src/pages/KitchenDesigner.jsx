// src/pages/KitchenDesigner.jsx
//
// The kitchen screen designer (/pos/kitchen-designs/:id; migration 355, KDS
// designer plan wave 1, step K2): one of the group's screen designs, opened
// from Store tech > Kitchen screens > Screen designs (KitchenDesigns.jsx).
//
//   - the top row every designer has (components/layout/designer.jsx), with
//     Save as; then the settings beside the picture: its name and where it is
//     used, Start from (presets), the 16 state colours by what they colour and
//     the dish names by section (folded, each saying what it is set to), What
//     a ticket shows (the switches of LOOK_SWITCHES, with what NEVER_HIDDEN
//     keeps on), What stands out (course bands, order type edge), and the
//     warnings of lookProblems() written out, each also beside its colour.
//     Warnings never block Save.
//   - the preview on the right: the venue's test kitchen in look mode
//     (POST /pos/venues/:id/kitchen-test, framed with &look=1; the pos app's
//     pos/src/kitchen/BenchLook.jsx). It says 'kds.ready' with the venue's
//     screens and stations; the page answers 'kds.look' with the draft and
//     the preview bar's picks, to the origin the ready came from, and only
//     listens to its own frame's window.
//   - one Save (PUT /pos/kds-designs/:id with the whole design and the
//     version it was opened at; live on the screens at once). 409: someone
//     saved it since: Show theirs loads it, Save as keeps this one as a new
//     design. Leaving with changes asks first (components/layout/leaveGuard).
//   - View (pos_setup): the settings are read-only, with no Save, Discard or
//     Save as; the preview bar sits outside the fieldset so its pickers work.
//
// The rules are shared/pos/kitchenLook.js and kitchenColours.js; nothing about
// a look is worked out here.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Copy, Loader2, MonitorPlay, Palette, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ColourMenuButton } from '@/components/ColourPicker'
import { DesignerBar, useUndo } from '@/components/layout/designer'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, PageHeader, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { Fold } from '@/components/pos/shared'
import { Cards } from '@/components/pos/flowParts'
import { useScreenDesigns, usedOnWords } from '@/components/pos/KitchenDesigns'
import { KITCHEN_COLOURS, KITCHEN_COLOUR_GROUPS, SECTION_COLOURS_MAX, sectionKey } from '@shared/pos/kitchenColours.js'
import { LOOK_SWITCHES, NEVER_HIDDEN, LOOK_PRESETS, normaliseKitchenLook, applyPreset, lookProblems } from '@shared/pos/kitchenLook.js'

const NAME_MAX = 60
// A section colour to start from when a section is added (changed after).
const START_COLOURS = ['#facc15', '#fb923c', '#38bdf8', '#f472b6', '#a3e635', '#c084fc', '#2dd4bf', '#f87171']
// The preview's sizes, as the test kitchen's (pos/src/kitchen/Bench.jsx SIZES).
const SIZES = [
  { key: 'tablet', label: 'Tablet', w: 1280, h: 800 },
  { key: 'tv', label: 'TV', w: 1920, h: 1080 },
  { key: 'portrait', label: 'Portrait', w: 800, h: 1280 },
]
const VIEWS = [{ value: 'tickets', label: 'Tickets' }, { value: 'on_order', label: 'On order counts' }]
const NOTICES = {
  no_stations: 'This venue has no kitchen stations, so there is nothing to preview. Pick another venue, or add stations under Kitchen screens.',
  no_dishes: 'This venue has no dishes on its live menu, so the tickets are empty. Pick another venue.',
}

const lookKey = look => JSON.stringify(normaliseKitchenLook(look))
const sameStates = (a, b) => {
  const ka = Object.keys(a || {}), kb = Object.keys(b || {})
  return ka.length === kb.length && ka.every(k => String(b[k] || '').toLowerCase() === String(a[k]).toLowerCase())
}
const kept = d => ({ id: d.id, name: d.name, look: normaliseKitchenLook(d.look), version: d.version, is_default: d.is_default })
const timeOf = at => { try { return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) } catch { return '' } }

export default inRole('pos_setup', 'Kitchen screen design', Designer)

function Designer() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  // The preview's venue, screen, station and view, carried into the copy Save
  // as opens: the shell keys each page by its path, so the copy is a new page.
  const previewAt = useRef(null)
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  const list = useScreenDesigns()
  const designs = list.data?.designs || []
  const row = designs.find(d => d.id === id) || null

  // saved: the design as last loaded or saved here; draft: what the page shows.
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const history = useUndo(draft, setDraft, { key: id, off: !canManage })
  useEffect(() => {
    if (!row || (saved && saved.id === row.id)) return
    const s = kept(row)
    setSaved(s)
    history.quietly(() => setDraft({ name: s.name, look: s.look }))
  }, [row, saved]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!(saved && draft && (draft.name.trim() !== saved.name || lookKey(draft.look) !== lookKey(saved.look)))
  const [stale, setStale] = useState(null) // the 409's body: { updated_by, updated_at, version }
  const [nameError, setNameError] = useState(null)
  const [savedNote, setSavedNote] = useState(false)
  const [savingAs, setSavingAs] = useState(null) // the name typed for Save as

  const changed = () => {
    qc.invalidateQueries({ queryKey: ['kds-designs'] })
    qc.invalidateQueries({ queryKey: ['pos-setup'] })
  }
  const save = useMutation({
    mutationFn: () => api.put(`/pos/kds-designs/${id}`, { name: draft.name.trim(), look: normaliseKitchenLook(draft.look), version: saved.version }),
    onMutate: () => { setNameError(null); setSavedNote(false) },
    onSuccess: d => { setSaved(kept(d)); setStale(null); setSavedNote(true); changed() },
    onError: e => {
      if (e?.status === 409) setStale(e.body || {})
      else if (e?.status === 422 && e.body?.code === 'name') setNameError(e.message)
    },
  })
  // Save as: a new design, then the draft saved into it, then it opens.
  const saveAs = useMutation({
    mutationFn: async name => {
      const made = await api.post('/pos/kds-designs', { name })
      return api.put(`/pos/kds-designs/${made.id}`, { name, look: normaliseKitchenLook(draft.look), version: made.version })
    },
    onSuccess: d => {
      const s = kept(d)
      setSaved(s)
      setDraft({ name: s.name, look: s.look })
      setStale(null)
      setSavingAs(null)
      setSavedNote(true)
      changed()
      navigate(`/pos/kitchen-designs/${d.id}`, { state: { preview: previewAt.current } })
    },
  })
  async function discard() {
    setNameError(null)
    setSavedNote(false)
    save.reset()
    if (stale) {
      // Theirs: the design as it is stored now.
      const fresh = await list.refetch()
      const r = fresh.data?.designs?.find(d => d.id === id)
      setStale(null)
      if (r) { const s = kept(r); setSaved(s); history.quietly(() => setDraft({ name: s.name, look: s.look })) }
      return
    }
    setDraft({ name: saved.name, look: saved.look })
  }

  useUnsavedWork(dirty && !saveAs.isPending)
  useEffect(() => { if (dirty) setSavedNote(false) }, [dirty])

  const back = () => navigate('/pos/kitchen?part=designs')

  // Save as opens the copy as a new page before the designs list has it: while
  // the list is still fetching, a design it lacks is loading, not gone.
  if (list.isLoading || (row && !draft) || (!row && !saved && list.isFetching)) {
    return <div className="h-full p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  }
  if (!row && !saved) {
    return (
      <div className="h-full flex flex-col overflow-hidden" data-testid="kds-designer-gone">
        <PageHeader title="Kitchen screen design" />
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
          <div className="max-w-3xl">
            {list.error
              ? <ErrorNote error={list.error} />
              : <EmptyPage icon={Palette} title="This design isn't there any more" text="Someone may have deleted it. The screens that had it show the default."><Btn kind="main" onClick={back}>See the other designs</Btn></EmptyPage>}
          </div>
        </div>
      </div>
    )
  }

  const look = draft.look
  const setLook = fn => setDraft(d => ({ ...d, look: normaliseKitchenLook(fn(normaliseKitchenLook(d.look))) }))
  const problems = lookProblems(look)
  const usedOn = row?.used_on || { screens: [], venues: 0 }
  const isDefault = row ? row.is_default : saved.is_default
  // What the row at the top says went wrong: not what is said in full below.
  const saving = { ...save, isError: save.isError && !stale && !nameError }
  const startAs = () => { saveAs.reset(); setSavingAs(('Copy of ' + (draft.name.trim() || saved.name)).slice(0, NAME_MAX)) }

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="kds-designer">
      <DesignerBar name={draft.name.trim() || saved.name} back="Kitchen screens" onBack={back} backTestid="kds-designer-back" perm={perm}
        dirty={dirty} history={history} save={saving} onSave={() => save.mutate()} saveTestid="kds-designer-save" saveOff={!draft.name.trim() || saveAs.isPending}
        onDiscard={discard} discardTestid="kds-designer-discard">
        {canManage && <Btn disabled={save.isPending || saveAs.isPending} onClick={startAs} data-testid="kds-designer-save-as"><Copy className="w-4 h-4" /> Save as</Btn>}
      </DesignerBar>
      {stale && (
        <div className="shrink-0 px-4 office:px-6 pb-2">
          <Note testid="kds-designer-stale">
            <p>{(stale.updated_by || 'Someone')} saved this design at {timeOf(stale.updated_at)}, after you opened it, so yours isn&apos;t saved.</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Btn className="text-foreground" onClick={startAs}>Save mine as a new design</Btn>
              <Btn className="text-foreground" onClick={discard}>Show theirs and lose mine</Btn>
            </div>
          </Note>
        </div>
      )}
      {savingAs != null && canManage && (
        <Modal title="Save as a new design" onClose={() => { saveAs.reset(); setSavingAs(null) }} dirty={false} testid="kds-designer-save-as-form"
          footer={<>
            <Btn kind="main" busy={saveAs.isPending} disabled={!savingAs.trim()} onClick={() => saveAs.mutate(savingAs.trim())} data-testid="kds-designer-save-as-make">Save as new</Btn>
            <Btn onClick={() => { saveAs.reset(); setSavingAs(null) }}>Cancel</Btn>
          </>}>
          <Field label="Name of the new design" hint={'It has everything as it is here now. ' + saved.name + ' stays as it was last saved.'}>
            <input className={inputCls} value={savingAs} maxLength={NAME_MAX} autoFocus aria-label="New design name" onChange={e => setSavingAs(e.target.value)} data-testid="kds-designer-save-as-name"
              onKeyDown={e => { if (e.key === 'Enter' && savingAs.trim() && !saveAs.isPending) saveAs.mutate(savingAs.trim()) }} />
          </Field>
          <ErrorNote error={saveAs.error} />
        </Modal>
      )}

      <div className="flex-1 min-h-0 flex flex-col md:flex-row max-md:overflow-y-auto">
        <div className="md:w-[340px] xl:w-[400px] shrink-0 md:overflow-y-auto px-4 office:pl-6 pt-1 pb-10 space-y-4">
          {savedNote && !dirty && <p className="text-sm font-medium text-emerald-700" role="status" data-testid="kds-designer-saved">Saved. The screens that use it show it now.</p>}
          <ReadOnlyFieldset disabled={!canManage}>
            <Field label="Name" error={nameError && <span data-testid="kds-designer-name-error">{nameError}</span>}>
              <input className={inputCls} value={draft.name} maxLength={NAME_MAX} aria-label="Design name" data-testid="kds-designer-name"
                onChange={e => { setNameError(null); setDraft(d => ({ ...d, name: e.target.value })) }} />
            </Field>
          </ReadOnlyFieldset>
          <div className="space-y-1.5 text-sm">
            <p>{isDefault && <Chip tone="info" testid="kds-designer-default" className="mr-1.5">The default</Chip>}<span className="text-muted-foreground" data-testid="kds-designer-used">{usedOnWords(usedOn)}</span></p>
            {usedOn.screens.length > 0 && (
              <Fold id="kds-designer-used" title="Which screens show it" testid="kds-designer-used-show">
                <ul className="text-sm space-y-1" data-testid="kds-designer-used-list">
                  {usedOn.screens.map(s => <li key={s.id}>{s.name} at {s.venue_name}{s.own ? '' : ', as the default'}</li>)}
                </ul>
              </Fold>
            )}
          </div>
          {problems.length > 0 && (
            <div className="space-y-2" data-testid="kds-designer-problems">
              {problems.map(p => <Warning key={p.code + ':' + p.key}>{p.message}</Warning>)}
              <p className="text-sm text-muted-foreground">You can still save.</p>
            </div>
          )}
          <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
            <ColoursPanel look={look} setLook={setLook} problems={problems} sectionNames={list.data?.section_names || []} />
            <Section title="What a ticket shows">
              <Switches part="head" title="At the top" look={look} setLook={setLook} problems={problems} />
              <Switches part="body" title="Under the top" look={look} setLook={setLook} problems={problems} />
            </Section>
            <Section title="What stands out">
              <Check label="Course colour bands" testid="kds-designer-course-bands"
                hint="A course that is on its way has its own colour, from the Courses page. One on hold stays grey."
                checked={look.course_bands} onChange={v => setLook(l => ({ ...l, course_bands: v }))} />
              <Check label="Order type edge" testid="kds-designer-type-edge"
                hint="A coloured edge down the left of each ticket, in its order type's colour."
                checked={look.type_edge} onChange={v => setLook(l => ({ ...l, type_edge: v }))} />
            </Section>
          </ReadOnlyFieldset>
          <p className="text-sm text-muted-foreground">
            Allergies are always shown first, never smaller than the dish names and never faded. Words on any colour turn black or white to stay easy to read.
          </p>
        </div>
        <Preview designId={id} designs={designs} usedOn={usedOn} name={draft.name.trim() || saved.name} look={look}
          start={location.state?.preview} at={previewAt} />
      </div>
    </div>
  )
}

function Warning({ children, testId }) {
  return (
    <p className="flex items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid={testId || 'kds-designer-warning'}>
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> <span>{children}</span>
    </p>
  )
}

/** One colour: the chip shows the colour in use (set, or the standard one); tap to change. */
function ColourRow({ label, hint, value, standard, onChange, clearable = true, testId }) {
  const shown = value || standard
  return (
    <div className="flex items-center gap-3 min-h-[52px]" data-testid={testId}>
      <ColourMenuButton title={label + ': colour'} onPick={onChange} onClear={value && clearable ? () => onChange(null) : undefined} clearLabel="Standard colour"
        className="w-12 h-12 p-1 rounded-lg border bg-background">
        <span className="block w-full h-full rounded-md border border-black/10" style={{ background: shown }} data-testid={testId ? testId + '-chip' : undefined} />
      </ColourMenuButton>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-sm text-muted-foreground">{hint}{value ? <span className="block font-mono">{value}</span> : ''}</p>
      </div>
    </div>
  )
}

function ColoursPanel({ look, setLook, problems, sectionNames }) {
  const states = look.colours.states
  const sections = look.colours.sections
  const setState = (key, v) => setLook(l => {
    const next = { ...l.colours.states }
    if (v) next[key] = v
    else delete next[key]
    return { ...l, colours: { ...l.colours, states: next } }
  })
  const names = useMemo(() => {
    const out = new Map()
    for (const n of sectionNames) {
      const k = sectionKey(n)
      if (k && !out.has(k)) out.set(k, String(n).trim().replace(/\s+/g, ' '))
    }
    return [...out.entries()].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [sectionNames])
  const onMenus = new Set(names.map(n => n.key))
  const taken = new Set(sections.map(s => sectionKey(s.name)))
  const free = names.filter(n => !taken.has(n.key))
  const setSections = fn => setLook(l => ({ ...l, colours: { ...l.colours, sections: fn(l.colours.sections) } }))
  const addSection = key => {
    const n = names.find(x => x.key === key)
    if (n) setSections(list => [...list, { name: n.name, colour: START_COLOURS[list.length % START_COLOURS.length] }])
  }
  const warningFor = (code, key) => problems.find(p => p.code === code && p.key === key)
  const preset = LOOK_PRESETS.find(p => sameStates(states, p.states))
  const list = names => (!names.length ? 'All standard.' : 'Your own colour for ' + (names.length > 2 ? names.length + ' of them' : names.join(' and ')) + '.')
  return (
    <Section title="Colours" testid="kds-designer-colours">
      <Field group label="Start from" hint="It sets every colour of the tickets. Dish names by section stay as they are.">
        <Cards className="sm:grid-cols-1" value={preset?.key} onChange={k => setLook(l => applyPreset(l, k))} label="Presets"
          options={LOOK_PRESETS.map(p => ({ value: p.key, label: p.label, hint: p.hint, testid: 'kds-preset-' + p.key }))} />
      </Field>
      {KITCHEN_COLOUR_GROUPS.map(g => {
        const own = KITCHEN_COLOURS.filter(x => x.group === g.key)
        const warned = own.some(x => warningFor('option', x.key))
        return (
          <Fold key={g.key} id={'kds-colours-' + g.key} title={g.label} testid={'kds-colours-' + g.key} says={warned ? 'One is hard to read.' : list(own.filter(x => states[x.key]).map(x => x.label))}>
            {own.map(x => {
              const w = warningFor('option', x.key)
              return (
                <div key={x.key}>
                  <ColourRow label={x.label} hint={x.hint} value={states[x.key] || null} standard={x.words ? x.ink : x.bg}
                    onChange={v => setState(x.key, v)} testId={'kds-colour-' + x.key} />
                  {w && <Warning testId={'kds-colour-warning-' + x.key}>{w.message}</Warning>}
                </div>
              )
            })}
          </Fold>
        )
      })}
      <Fold id="kds-colours-sections" title="Dish names by section" testid="kds-designer-sections"
        says={sections.length ? (sections.length > 3 ? sections.length + ' sections have a colour.' : sections.map(s => s.name).join(', ') + '.') : 'None has a colour.'}>
        <p className="text-sm text-muted-foreground">
          Dishes from a section show their name in its colour. It goes by the section&apos;s name, so one colour covers it in every menu at every venue.
        </p>
        {sections.map((s, i) => {
          const w = warningFor('section_name', s.name)
          return (
            <div key={s.name} data-testid="kds-designer-section">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <ColourRow label={s.name} hint={onMenus.has(sectionKey(s.name)) ? null : 'No menu has a section of this name now.'}
                    value={s.colour} standard={s.colour} clearable={false} testId={'kds-section-' + i}
                    onChange={v => v && setSections(list => list.map((x, j) => (j === i ? { ...x, colour: v } : x)))} />
                </div>
                <IconBtn icon={X} label={'Remove ' + s.name} onClick={() => setSections(list => list.filter((_, j) => j !== i))} />
              </div>
              {w && <Warning testId={'kds-section-warning-' + i}>{w.message}</Warning>}
            </div>
          )
        })}
        {sections.length < SECTION_COLOURS_MAX && (
          <Pick className="w-full" value="" onChange={addSection} label="Colour a section's dishes" data-testid="kds-designer-add-section" disabled={!free.length}>
            <option value="">{free.length ? 'Colour a section\'s dishes' : names.length ? 'Every section has a colour' : 'No menu sections yet'}</option>
            {free.map(n => <option key={n.key} value={n.key}>{n.name}</option>)}
          </Pick>
        )}
      </Fold>
    </Section>
  )
}

/** One part of a ticket: what it shows, each on or off, and what is always there. */
function Switches({ title, part, look, setLook, problems }) {
  const hidden = problems.find(p => p.code === 'number_hidden')
  return (
    <div data-testid={'kds-designer-' + part}>
      <p className="text-sm font-semibold">{title}</p>
      {LOOK_SWITCHES[part].map(s => (
        <div key={s.key}>
          <Check label={s.label} hint={s.hint + (part === 'head' && s.key === 'server' ? ' Not in the picture: the test kitchen has no staff.' : '')} checked={look[part][s.key]} testid={'kds-switch-' + part + '-' + s.key}
            onChange={v => setLook(l => ({ ...l, [part]: { ...l[part], [s.key]: v } }))} />
          {part === 'head' && s.key === 'number' && hidden && <Warning testId="kds-switch-warning-number">{hidden.message}</Warning>}
        </div>
      ))}
      <p className="text-sm text-muted-foreground pt-1" data-testid={'kds-designer-always-' + part}>
        Always there: {NEVER_HIDDEN[part].join(', ')}.
      </p>
    </div>
  )
}

// ── The preview ─────────────────────────────────────────────────────────
//
// The preview bar's pickers sit outside the panels' fieldset, so a View user
// can still change the venue, the screen, the station and the view.

function Preview({ designId, designs, usedOn, name, look, start, at }) {
  const api = useApi()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  // Venues with screens on this design first.
  const ordered = useMemo(() => {
    const on = new Set(usedOn.screens.map(s => s.venue_id))
    return [...venues].sort((a, b) => (on.has(b.id) ? 1 : 0) - (on.has(a.id) ? 1 : 0))
  }, [venues, usedOn])
  const [venuePick, setVenuePick] = useState(start?.venue || null)
  const venueId = ordered.some(v => v.id === venuePick) ? venuePick : (ordered[0]?.id || null)
  // The venue is fixed once first resolved, so a change of the venues' order
  // (Used on) never moves the preview.
  useEffect(() => { if (!venuePick && venueId) setVenuePick(venueId) }, [venueId, venuePick])
  const link = useQuery({
    queryKey: ['kitchen-test-link', venueId],
    queryFn: () => api.post(`/pos/venues/${venueId}/kitchen-test`, {}),
    enabled: !!venueId,
    staleTime: 6 * 3600_000,
    refetchOnWindowFocus: false,
  })
  const url = link.data?.url ? link.data.url + '&look=1' : null

  // Messages go to the frame's own origin, as its 'kds.ready' came from it
  // (only our frame's window is listened to).
  const frame = useRef(null)
  const frameOrigin = useRef(null)
  const [info, setInfo] = useState(null) // the frame's kds.ready
  useEffect(() => {
    function onMessage(e) {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.type !== 'kds.ready') return
      frameOrigin.current = e.origin
      setInfo({
        venue: e.data.venue || null,
        screens: Array.isArray(e.data.screens) ? e.data.screens : [],
        stations: Array.isArray(e.data.stations) ? e.data.stations : [],
        notice: e.data.notice || null,
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  // A frame that never says it's ready (the kitchen screen address doesn't
  // open, or refuses to be framed) gets a note instead of a spinner for ever.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setInfo(null)
    setSlow(false)
    if (!url) return undefined
    const t = setTimeout(() => setSlow(true), 15000)
    return () => clearTimeout(t)
  }, [url])

  // Try on: the venue's screens that draw this design first, then the sizes.
  const ids = useMemo(() => new Set(designs.map(d => d.id)), [designs])
  const defaultId = designs.find(d => d.is_default)?.id || null
  const screens = useMemo(() => {
    const draws = s => (s.kds_design_id && ids.has(s.kds_design_id) ? s.kds_design_id : defaultId)
    const list = (info?.screens || []).map(s => ({ ...s, on: draws(s) === designId }))
    return list.sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0))
  }, [info, ids, defaultId, designId])
  const [tryPick, setTryPick] = useState(start?.try || null)
  const [stationPick, setStationPick] = useState(start?.station || null)
  const [view, setView] = useState(start?.view || 'tickets')
  // Another venue resets the screen and station; the first venue doesn't, so
  // what Save as carried over stays.
  const lastVenue = useRef(null)
  useEffect(() => {
    if (venueId && lastVenue.current && lastVenue.current !== venueId) { setTryPick(null); setStationPick(null) }
    if (venueId) lastVenue.current = venueId
  }, [venueId])
  const tryOn = (tryPick && (tryPick.startsWith('size:') || screens.some(s => 'screen:' + s.id === tryPick)))
    ? tryPick
    : (screens.length ? 'screen:' + screens[0].id : 'size:tablet')
  const stations = info?.stations || []
  const stationId = stations.some(s => s.id === stationPick) ? stationPick : (stations[0]?.id || null)
  const size = tryOn.startsWith('size:') ? SIZES.find(z => 'size:' + z.key === tryOn) : SIZES[0]
  const tryMsg = tryOn.startsWith('screen:') ? { screen_id: tryOn.slice(7) } : { size: size.key, station_id: stationId }
  // What Save as carries over: until the frame says which screens there are,
  // the picks as asked.
  useEffect(() => {
    if (at) at.current = { venue: venueId, try: info ? tryOn : tryPick, station: info ? stationId : stationPick, view }
  }, [at, venueId, info, tryOn, tryPick, stationId, stationPick, view])

  useEffect(() => {
    if (!info || !frameOrigin.current) return
    frame.current?.contentWindow?.postMessage({ type: 'kds.look', name, look, try: tryMsg, view }, frameOrigin.current)
  }, [info, name, look, tryOn, stationId, view]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex-1 min-w-0 md:overflow-y-auto bg-ground md:rounded-tl-2xl p-4 space-y-3" data-testid="kds-designer-preview">
      <div className="flex flex-wrap items-end gap-3" data-testid="kds-preview-bar">
        <Field label="At" className="flex-1 min-w-[140px]">
          <Pick className="w-full" value={venueId || ''} onChange={setVenuePick} data-testid="kds-preview-venue">
            {ordered.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Pick>
        </Field>
        <Field label="On" className="flex-1 min-w-[140px]">
          <Pick className="w-full" value={tryOn} onChange={setTryPick} data-testid="kds-preview-try">
            {screens.length > 0 && (
              <optgroup label="This venue's screens">
                {screens.map(s => <option key={s.id} value={'screen:' + s.id}>{s.name}{s.on ? ' (has this design)' : ''}</option>)}
              </optgroup>
            )}
            <optgroup label="Any screen">
              {SIZES.map(z => <option key={z.key} value={'size:' + z.key}>{z.label}</option>)}
            </optgroup>
          </Pick>
        </Field>
        {tryOn.startsWith('size:') && stations.length > 0 && (
          <Field label="Station" className="flex-1 min-w-[130px]">
            <Pick className="w-full" value={stationId || ''} onChange={setStationPick} data-testid="kds-preview-station">
              {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Pick>
          </Field>
        )}
        <Field group label="Showing">
          <Segmented value={view} onChange={setView} label="Showing" className="office:bg-background" options={VIEWS.map(v => ({ ...v, testid: 'kds-preview-view-' + v.value }))} />
        </Field>
      </div>
      {info?.notice && NOTICES[info.notice] && (
        <Note testid="kds-preview-notice">{NOTICES[info.notice]}</Note>
      )}
      <ErrorNote error={link.error} />
      {!venues.length && <p className="text-sm text-muted-foreground">Add a venue to see the preview.</p>}
      {url && (
        <div className="relative rounded-xl overflow-hidden border bg-black"
          style={{ aspectRatio: `${size.w} / ${size.h}`, width: `min(100%, calc(75vh * ${size.w} / ${size.h}))` }}>
          <iframe ref={frame} key={url} src={url} title="Kitchen screen preview" data-testid="kds-preview-frame"
            className="absolute inset-0 w-full h-full border-0" />
          {!info && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80 text-sm p-4 text-center pointer-events-none">
              {slow
                ? <><MonitorPlay className="w-6 h-6" /><span data-testid="kds-preview-slow">The picture hasn&apos;t come up. Check that the kitchen screen address opens on this computer, then reload the page.</span></>
                : <Loader2 className="w-6 h-6 animate-spin" />}
            </div>
          )}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Three made-up orders from the venue&apos;s own menu, with an allergy, a note, a voided dish and a rush among them. Nothing here reaches the kitchen.
      </p>
    </div>
  )
}
