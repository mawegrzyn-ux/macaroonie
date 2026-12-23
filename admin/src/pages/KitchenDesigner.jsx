// src/pages/KitchenDesigner.jsx
//
// The kitchen screen designer (/pos/kitchen-designs/:id; migration 355, KDS
// designer plan wave 1, step K2): one of the group's screen designs, opened
// from Store tech > Kitchen screens > Screen designs (KitchenDesigns.jsx).
//
//   - panels on the left: Colours (presets, the 16 state colours, dish names
//     by section), Ticket top and Ticket body (the switches of LOOK_SWITCHES,
//     with what NEVER_HIDDEN keeps on), Stand out (course bands, order type
//     edge), and the warnings of lookProblems() written out, each also
//     beside its colour. Warnings never block Save.
//   - the preview on the right: the venue's test kitchen in look mode
//     (POST /pos/venues/:id/kitchen-test, framed with &look=1; the pos app's
//     pos/src/kitchen/BenchLook.jsx). It says 'kds.ready' with the venue's
//     screens and stations; the page answers 'kds.look' with the draft and
//     the preview bar's picks, to the origin the ready came from, and only
//     listens to its own frame's window.
//   - one Save (PUT /pos/kds-designs/:id with the whole design and the
//     version it was opened at; live on the screens at once). 409: someone
//     saved it since; Discard loads theirs, Save as keeps this one as a new
//     design. Leaving with changes asks first through the website area's
//     leave guard (Back), and beforeunload (a reload or a closed tab).
//   - View (pos_setup): the panels are read-only, no Save, Discard or Save
//     as; the preview bar sits outside the fieldset so its pickers still work.
//
// The rules are shared/pos/kitchenLook.js and kitchenColours.js; nothing about
// a look is worked out here.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, X, AlertTriangle, Copy, Save, ChevronDown, ChevronUp, MonitorPlay } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ColourMenuButton } from '@/components/ColourPicker'
import { LeaveGuardProvider, useLeaveGuardRoot, useReportUnsaved } from '@/components/website-builder/leaveGuard'
import { Toggle, Btn, ErrorNote, inputCls } from '@/components/pos/shared'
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
const VIEWS = [{ value: 'tickets', label: 'Tickets' }, { value: 'on_order', label: 'On order' }]
const NOTICES = {
  no_stations: 'This venue has no kitchen stations, so there is nothing to preview. Pick another venue, or add stations in Store tech, Kitchen screens.',
  no_dishes: 'This venue\'s live menu has no dishes to show.',
}

const lookKey = look => JSON.stringify(normaliseKitchenLook(look))
const sameStates = (a, b) => {
  const ka = Object.keys(a || {}), kb = Object.keys(b || {})
  return ka.length === kb.length && ka.every(k => String(b[k] || '').toLowerCase() === String(a[k]).toLowerCase())
}
const kept = d => ({ id: d.id, name: d.name, look: normaliseKitchenLook(d.look), version: d.version, is_default: d.is_default })
const timeOf = at => { try { return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) } catch { return '' } }

export default function KitchenDesigner() {
  const root = useLeaveGuardRoot()
  return (
    <LeaveGuardProvider value={root.value}>
      <Designer guard={root.guard} />
      {root.question}
    </LeaveGuardProvider>
  )
}

function Designer({ guard }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  // The preview's venue, screen, station and view, carried into the copy Save
  // as opens: the shell keys each page by its path, so the copy is a new page.
  const previewAt = useRef(null)
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('pos_setup')
  const list = useScreenDesigns()
  const designs = list.data?.designs || []
  const row = designs.find(d => d.id === id) || null

  // saved: the design as last loaded or saved here; draft: what the page shows.
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  useEffect(() => {
    if (!row || (saved && saved.id === row.id)) return
    const s = kept(row)
    setSaved(s)
    setDraft({ name: s.name, look: s.look })
  }, [row, saved])

  const dirty = !!(saved && draft && (draft.name.trim() !== saved.name || lookKey(draft.look) !== lookKey(saved.look)))
  const [stale, setStale] = useState(null) // the 409's body: { updated_by, updated_at, version }
  const [nameError, setNameError] = useState(null)
  const [savedNote, setSavedNote] = useState(false)
  const [savingAs, setSavingAs] = useState(null) // the name typed for Save as
  const [showUsed, setShowUsed] = useState(false)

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
      if (r) { const s = kept(r); setSaved(s); setDraft({ name: s.name, look: s.look }) }
      return
    }
    setDraft({ name: saved.name, look: saved.look })
  }

  useReportUnsaved(dirty && !save.isPending && !saveAs.isPending)
  useEffect(() => {
    if (!dirty) return undefined
    const ask = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])
  useEffect(() => { if (dirty) setSavedNote(false) }, [dirty])

  const back = () => guard(() => navigate('/pos/kitchen'))

  // Save as opens the copy as a new page before the designs list has it: while
  // the list is still fetching, a design it lacks is loading, not gone.
  if (list.isLoading || (row && !draft) || (!row && !saved && list.isFetching)) {
    return <div className="h-full flex items-center justify-center bg-page"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  }
  if (!row && !saved) {
    return (
      <div className="h-full overflow-y-auto bg-page p-6">
        <div className="max-w-lg mx-auto rounded-xl border bg-background p-5 space-y-3" data-testid="kds-designer-gone">
          {list.error
            ? <ErrorNote error={list.error} />
            : <p className="text-sm font-semibold">This kitchen screen design isn&apos;t there any more.</p>}
          <Link to="/pos/kitchen" className="inline-flex items-center gap-2 min-h-[48px] px-4 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted">
            <ArrowLeft className="w-4 h-4" /> Back to Kitchen screens
          </Link>
        </div>
      </div>
    )
  }

  const look = draft.look
  const setLook = fn => setDraft(d => ({ ...d, look: normaliseKitchenLook(fn(normaliseKitchenLook(d.look))) }))
  const problems = lookProblems(look)
  const usedOn = row?.used_on || { screens: [], venues: 0 }
  const isDefault = row ? row.is_default : saved.is_default
  const otherError = save.error && !stale && !nameError ? save.error : null

  return (
    <div className="h-full flex flex-col overflow-hidden bg-ground" data-testid="kds-designer">
      <div className="shrink-0 border-b bg-background px-4 py-2 max-lg:notouch:pl-14 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={back} data-testid="kds-designer-back"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground min-h-[48px] px-2 touch-manipulation">
            <ArrowLeft className="w-4 h-4" /> Kitchen screens
          </button>
          <div className="flex-1 min-w-[200px]">
            <input className={cn(inputCls, 'h-12 font-semibold', nameError && 'border-red-500')} value={draft.name} maxLength={NAME_MAX}
              readOnly={!canManage} aria-label="Design name" data-testid="kds-designer-name"
              onChange={e => { setNameError(null); setDraft(d => ({ ...d, name: e.target.value })) }} />
          </div>
          {canManage ? (
            <>
              {(dirty || stale) && <Btn className="h-12" onClick={discard} data-testid="kds-designer-discard">Discard</Btn>}
              <Btn className="h-12" disabled={save.isPending || saveAs.isPending} data-testid="kds-designer-save-as"
                onClick={() => { saveAs.reset(); setSavingAs(savingAs == null ? ('Copy of ' + (draft.name.trim() || saved.name)).slice(0, NAME_MAX) : null) }}>
                <Copy className="w-4 h-4" /> Save as
              </Btn>
              <Btn variant="primary" className="h-12" disabled={!dirty || !draft.name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="kds-designer-save">
                {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {dirty ? 'Save' : 'Saved'}
              </Btn>
            </>
          ) : <span className="text-xs text-muted-foreground px-2">View only</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {isDefault && <span className="font-semibold text-primary" data-testid="kds-designer-default">The group&apos;s default</span>}
          <span data-testid="kds-designer-used">{usedOnWords(usedOn)}</span>
          {usedOn.screens.length > 0 && (
            <button type="button" onClick={() => setShowUsed(v => !v)} aria-expanded={showUsed} data-testid="kds-designer-used-show"
              className="inline-flex items-center gap-1 min-h-[48px] px-2 font-medium text-foreground touch-manipulation">
              {showUsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} {showUsed ? 'Hide' : 'Show'}
            </button>
          )}
          {savedNote && !dirty && <span className="text-emerald-700 font-medium" data-testid="kds-designer-saved">Saved: live on the screens now.</span>}
        </div>
        {showUsed && (
          <ul className="text-xs space-y-0.5 pb-1" data-testid="kds-designer-used-list">
            {usedOn.screens.map(s => (
              <li key={s.id}>{s.name} at {s.venue_name}{s.own ? '' : ' (shows the default)'}</li>
            ))}
          </ul>
        )}
        {stale && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2 text-sm" data-testid="kds-designer-stale">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{(stale.updated_by || 'Someone')} saved this design at {timeOf(stale.updated_at)}. Discard to see theirs, or Save as to keep yours.</span>
          </div>
        )}
        {nameError && <p className="text-xs text-red-700" data-testid="kds-designer-name-error">{nameError}</p>}
        <ErrorNote error={otherError} />
        {savingAs != null && canManage && (
          <form className="flex flex-wrap items-center gap-2" data-testid="kds-designer-save-as-form"
            onSubmit={e => { e.preventDefault(); if (savingAs.trim() && !saveAs.isPending) saveAs.mutate(savingAs.trim()) }}>
            <span className="text-sm font-medium">Save these changes as a new design called</span>
            <input className={cn(inputCls, 'flex-1 min-w-[180px] h-12')} value={savingAs} maxLength={NAME_MAX} autoFocus aria-label="New design name"
              onChange={e => setSavingAs(e.target.value)} data-testid="kds-designer-save-as-name" />
            <Btn type="submit" variant="primary" className="h-12" disabled={!savingAs.trim() || saveAs.isPending} data-testid="kds-designer-save-as-make">
              {saveAs.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save as new
            </Btn>
            <Btn className="h-12" onClick={() => { saveAs.reset(); setSavingAs(null) }}>Cancel</Btn>
            <div className="w-full"><ErrorNote error={saveAs.error} /></div>
          </form>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row max-md:overflow-y-auto">
        <div className="md:w-[360px] xl:w-[400px] shrink-0 md:border-r md:overflow-y-auto">
          <div className="p-4 space-y-4">
            {!canManage && <ReadOnlyNotice what="kitchen screen designs" />}
            <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
              <ColoursPanel look={look} setLook={setLook} problems={problems} sectionNames={list.data?.section_names || []} />
              <SwitchesPanel title="Ticket top" part="head" look={look} setLook={setLook} problems={problems} />
              <SwitchesPanel title="Ticket body" part="body" look={look} setLook={setLook} problems={problems} />
              <Panel title="Stand out">
                <Toggle label="Course colour bands" testid="kds-designer-course-bands"
                  hint="A fired course's header in the course's own colour (set on the menu's courses). A held course stays grey."
                  checked={look.course_bands} onChange={v => setLook(l => ({ ...l, course_bands: v }))} />
                <Toggle label="Order type edge" testid="kds-designer-type-edge"
                  hint="A coloured edge down the left of each ticket, in its order type's badge colour."
                  checked={look.type_edge} onChange={v => setLook(l => ({ ...l, type_edge: v }))} />
              </Panel>
            </ReadOnlyFieldset>
            <Panel title="Things to check" testId="kds-designer-problems">
              {problems.length
                ? problems.map(p => <Warning key={p.code + ':' + p.key}>{p.message}</Warning>)
                : <p className="text-sm text-muted-foreground">Nothing to check: every colour reads well.</p>}
              <p className="text-xs text-muted-foreground">
                These are warnings: Save still works. Allergies are always shown first, never smaller than dish names and never faded,
                and the words on any colour turn black or white to stay readable.
              </p>
            </Panel>
          </div>
        </div>
        <Preview designId={id} designs={designs} usedOn={usedOn} name={draft.name.trim() || saved.name} look={look}
          start={location.state?.preview} at={previewAt} />
      </div>
    </div>
  )
}

function Panel({ title, children, testId }) {
  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid={testId}>
      <div className="px-4 py-3 section-head"><h2 className="text-sm font-semibold">{title}</h2></div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  )
}

function Warning({ children, testId }) {
  return (
    <p className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid={testId || 'kds-designer-warning'}>
      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" /> <span>{children}</span>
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
        <p className="text-xs text-muted-foreground">{value ? <span className="font-mono">{value}</span> : 'Standard'}{hint ? ' · ' + hint : ''}</p>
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
  return (
    <Panel title="Colours" testId="kds-designer-colours">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Start from</p>
        <div className="grid gap-2" role="group" aria-label="Presets">
          {LOOK_PRESETS.map(p => {
            const on = sameStates(states, p.states)
            return (
              <button key={p.key} type="button" onClick={() => setLook(l => applyPreset(l, p.key))} aria-pressed={on} data-testid={'kds-preset-' + p.key}
                className={cn('min-h-[48px] px-3 py-2 rounded-lg border text-left touch-manipulation',
                  on ? 'border-primary bg-primary/5' : 'bg-background hover:bg-muted')}>
                <span className="block text-sm font-medium">{p.label}</span>
                <span className="block text-xs text-muted-foreground">{p.hint}</span>
              </button>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-1">A preset sets the colours below. Dish names by section and the switches stay as they are.</p>
      </div>
      {KITCHEN_COLOUR_GROUPS.map(g => (
        <div key={g.key}>
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">{g.label}</p>
          {KITCHEN_COLOURS.filter(x => x.group === g.key).map(x => {
            const w = warningFor('option', x.key)
            return (
              <div key={x.key}>
                <ColourRow label={x.label} hint={x.hint} value={states[x.key] || null} standard={x.words ? x.ink : x.bg}
                  onChange={v => setState(x.key, v)} testId={'kds-colour-' + x.key} />
                {w && <Warning testId={'kds-colour-warning-' + x.key}>{w.message}</Warning>}
              </div>
            )
          })}
        </div>
      ))}
      <div data-testid="kds-designer-sections">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">Dish names by section</p>
        <p className="text-xs text-muted-foreground mb-2">
          Dishes from a menu section show their name (and meal deal parts theirs) in its colour, on every state but voided.
          Sections go by name, so one colour covers that section in every menu at every venue.
        </p>
        {sections.map((s, i) => {
          const w = warningFor('section_name', s.name)
          return (
            <div key={s.name} data-testid="kds-designer-section">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <ColourRow label={s.name} hint={onMenus.has(sectionKey(s.name)) ? null : 'no menu section with this name'}
                    value={s.colour} standard={s.colour} clearable={false} testId={'kds-section-' + i}
                    onChange={v => v && setSections(list => list.map((x, j) => (j === i ? { ...x, colour: v } : x)))} />
                </div>
                <button type="button" onClick={() => setSections(list => list.filter((_, j) => j !== i))} aria-label={'Remove ' + s.name}
                  className="w-12 h-12 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted touch-manipulation shrink-0"><X className="w-4 h-4" /></button>
              </div>
              {w && <Warning testId={'kds-section-warning-' + i}>{w.message}</Warning>}
            </div>
          )
        })}
        {sections.length < SECTION_COLOURS_MAX && (
          <select className={cn(inputCls, 'mt-2 h-12')} value="" onChange={e => addSection(e.target.value)}
            aria-label="Colour a section's dishes" data-testid="kds-designer-add-section" disabled={!free.length}>
            <option value="">{free.length ? 'Colour a section\'s dishes...' : names.length ? 'Every section has a colour' : 'No menu sections yet'}</option>
            {free.map(n => <option key={n.key} value={n.key}>{n.name}</option>)}
          </select>
        )}
      </div>
    </Panel>
  )
}

function SwitchesPanel({ title, part, look, setLook, problems }) {
  const hidden = problems.find(p => p.code === 'number_hidden')
  return (
    <Panel title={title} testId={'kds-designer-' + part}>
      {LOOK_SWITCHES[part].map(s => (
        <div key={s.key}>
          <Toggle label={s.label} hint={s.hint} checked={look[part][s.key]} testid={'kds-switch-' + part + '-' + s.key}
            onChange={v => setLook(l => ({ ...l, [part]: { ...l[part], [s.key]: v } }))} />
          {part === 'head' && s.key === 'server' && (
            <p className="text-xs text-muted-foreground pl-8">Not in the preview: the test bench has no staff.</p>
          )}
          {part === 'head' && s.key === 'number' && hidden && <Warning testId="kds-switch-warning-number">{hidden.message}</Warning>}
        </div>
      ))}
      <p className="text-xs text-muted-foreground" data-testid={'kds-designer-always-' + part}>
        Always shown: {NEVER_HIDDEN[part].join(', ')}.
      </p>
    </Panel>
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

  const pick = 'h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation min-w-0'
  return (
    <div className="flex-1 min-w-0 md:overflow-y-auto p-4 space-y-3" data-testid="kds-designer-preview">
      <div className="rounded-xl border bg-background p-3 flex flex-wrap items-end gap-3" data-testid="kds-preview-bar">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground min-w-[150px] flex-1">
          Venue
          <select className={pick} value={venueId || ''} onChange={e => setVenuePick(e.target.value)} data-testid="kds-preview-venue">
            {ordered.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground min-w-[150px] flex-1">
          Try on
          <select className={pick} value={tryOn} onChange={e => setTryPick(e.target.value)} data-testid="kds-preview-try">
            {screens.length > 0 && (
              <optgroup label="This venue's screens">
                {screens.map(s => <option key={s.id} value={'screen:' + s.id}>{s.name}{s.on ? ' (on this design)' : ''}</option>)}
              </optgroup>
            )}
            <optgroup label="A station's screen">
              {SIZES.map(z => <option key={z.key} value={'size:' + z.key}>{z.label}</option>)}
            </optgroup>
          </select>
        </label>
        {tryOn.startsWith('size:') && stations.length > 0 && (
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground min-w-[130px] flex-1">
            Station
            <select className={pick} value={stationId || ''} onChange={e => setStationPick(e.target.value)} data-testid="kds-preview-station">
              {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        <div className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          View
          <div className="inline-flex rounded-lg border bg-muted p-0.5" role="radiogroup" aria-label="View">
            {VIEWS.map(v => (
              <button key={v.value} type="button" role="radio" aria-checked={view === v.value} onClick={() => setView(v.value)}
                data-testid={'kds-preview-view-' + v.value}
                className={cn('min-h-[48px] px-3 rounded-md text-sm touch-manipulation', view === v.value ? 'bg-background shadow-sm font-medium text-foreground' : 'text-muted-foreground')}>
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {info?.notice && NOTICES[info.notice] && (
        <p className="text-sm rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2" data-testid="kds-preview-notice">{NOTICES[info.notice]}</p>
      )}
      <ErrorNote error={link.error} />
      {!venues.length && <p className="text-sm text-muted-foreground">Add a venue to see the preview.</p>}
      {url && (
        <div className="relative mx-auto rounded-xl overflow-hidden border bg-black"
          style={{ aspectRatio: `${size.w} / ${size.h}`, width: `min(100%, calc(75vh * ${size.w} / ${size.h}))` }}>
          <iframe ref={frame} key={url} src={url} title="Kitchen screen preview" data-testid="kds-preview-frame"
            className="absolute inset-0 w-full h-full border-0" />
          {!info && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80 text-sm p-4 text-center pointer-events-none">
              {slow
                ? <><MonitorPlay className="w-6 h-6" /><span data-testid="kds-preview-slow">The preview hasn&apos;t answered. Check that the kitchen screen address opens on this computer, then reload the page.</span></>
                : <Loader2 className="w-6 h-6 animate-spin" />}
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Three made-up orders on the venue&apos;s live menu: a late table order with an allergy, a note, options and a voided dish;
        a GloriaFood order; and a rush with a remade dish. Nothing here reaches the kitchen.
      </p>
    </div>
  )
}
