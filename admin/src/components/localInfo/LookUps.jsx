// src/components/localInfo/LookUps.jsx
//
// What Pepper looks up for a venue (a "capture" in the API and the database):
// the list, each one a sentence with how it stands; one open at a time
// (LookUp.jsx); and the form that adds or changes one (LookUpForm.jsx). All in
// one drawer. The venue is the page's; when the page shows every venue it is
// picked here.
//
// What is under way (looking, learning) is kept here, not in the one that is
// open, so going back to the list and in again still shows it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, CloudSun, Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Chip, Drawer, EmptyPage, ErrorNote, Field, Note, Pick } from '@/components/kit'
import { KINDS, iconFor, iconLabel } from '@shared/localInfo.js'
import { LocalInfoIcon } from './icons'
import { useOneTap } from './shared'
import { LookUp } from './LookUp'
import { LookUpForm, draftOf, newDraft } from './LookUpForm'
import { clearedWords, learnResult, lookUpName, lookUpSentence, lookUpState, lookedWords } from './localInfoWords'

const ITEMS = ['local-info-items'], SOURCES = ['local-info-sources']

export function LookUps({ venues, venueId: pageVenueId, startVenueId, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { tap } = useOneTap()
  const [picked, setPicked] = useState(startVenueId || venues[0]?.id || '')
  const venueId = pageVenueId || picked
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null)               // { first, draft }: one being added or changed
  const [notice, setNotice] = useState(null)           // { id: whose, or null for the list, text }

  const q = useQuery({
    queryKey: ['local-info-sources', venueId],
    queryFn: () => api.get(`/local-info/venues/${venueId}/sources`),
    enabled: !!venueId,
    refetchInterval: 4000,
  })
  // The weather first, then as the kinds are listed everywhere else.
  const sources = useMemo(() => [...(q.data?.sources || [])].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)), [q.data])
  const tz = q.data?.venue?.timezone || 'Europe/London'
  const s = sources.find(x => x.id === openId) || null

  // When a running look-up finishes, its findings are on the page: refetch them.
  const runningRef = useRef(0)
  useEffect(() => {
    const running = sources.filter(x => x.running).length
    if (running < runningRef.current) {
      qc.invalidateQueries({ queryKey: ITEMS })
      qc.invalidateQueries({ queryKey: ['local-info-clear'] })
    }
    runningRef.current = running
  }, [sources, qc])

  const again = () => qc.invalidateQueries({ queryKey: SOURCES })
  const itemsAgain = () => qc.invalidateQueries({ queryKey: ITEMS })
  const save = useMutation({
    mutationFn: draft => {
      const body = {
        kind: draft.kind, place: draft.place.trim(), frequency: draft.frequency,
        every_hours: draft.frequency === 'hours' ? Number(draft.every_hours) || 4 : null,
        site: draft.kind === 'weather' ? null : (draft.site.trim() || null),
        query: draft.kind === 'weather' ? null : (draft.query.trim() || null),
        enabled: draft.enabled,
        learn_auto: draft.learn_auto !== false,
        icon: draft.kind === 'weather' ? null : (draft.icon || null),
      }
      return draft.id ? api.patch(`/local-info/sources/${draft.id}`, body) : api.post(`/local-info/venues/${venueId}/sources`, body)
    },
    // What it found carries its icon: a changed icon or kind redraws them.
    onSuccess: async (_, draft) => {
      itemsAgain()
      await again()
      setForm(null)
      setNotice(draft.id ? { id: draft.id, text: 'Saved.' }
        : { id: null, text: 'Added. Pepper looks for the first time in the next few minutes, and what it finds shows on the calendar.' })
    },
  })
  const remove = useMutation({
    mutationFn: x => api.delete(`/local-info/sources/${x.id}`),
    onSuccess: async (_, x) => {
      itemsAgain()
      await again()
      setOpenId(o => (o === x.id ? null : o))
      setNotice({ id: null, text: lookUpName(x) + ' is deleted, with everything it found.' })
    },
  })
  const toggle = useMutation({ mutationFn: x => api.patch(`/local-info/sources/${x.id}`, { enabled: !x.enabled }), onSuccess: again })
  const run = useMutation({ mutationFn: x => api.post(`/local-info/sources/${x.id}/run`), onSuccess: again })
  const learn = useMutation({
    mutationFn: x => api.post(`/local-info/sources/${x.id}/learn`),
    onSuccess: async (res, x) => { await again(); setNotice({ id: x.id, text: learnResult(res) }) },
  })
  const forget = useMutation({
    mutationFn: x => api.delete(`/local-info/sources/${x.id}/learned`),
    onSuccess: async (_, x) => { await again(); setNotice({ id: x.id, text: 'Forgotten. It searches with your own words only, until new flags come in.' }) },
  })
  const act = { run, toggle, learn, forget, remove }

  // An answer or an error belongs to the moment: moving on clears it.
  const clean = () => { setNotice(null); for (const m of [save, ...Object.values(act)]) if (!m.isPending) m.reset() }
  const open = id => { clean(); setOpenId(id) }
  const start = source => { clean(); const first = source ? draftOf(source) : newDraft(sources); setForm({ first, draft: first }) }

  const dirty = !!form && Object.keys(form.first).some(k => form.draft[k] !== form.first[k])
  useUnsavedWork(dirty)
  const venueName = venues.find(v => v.id === venueId)?.name || ''
  const back = form
    ? <Btn disabled={save.isPending} data-testid="li-cap-back" onClick={() => leave(() => { save.reset(); setForm(null) })}>{form.draft.id ? 'Cancel' : 'Back'}</Btn>
    : s ? <Btn data-testid="li-cap-back" onClick={() => open(null)}><ArrowLeft className="w-4 h-4" /> Everything Pepper looks up</Btn> : null
  const addButton = (
    <Btn kind="main" data-testid="li-cap-add" disabled={!venueId || !q.data} onClick={() => start(null)}>
      <Plus className="w-4 h-4" /> {sources.length ? 'Add something to look up' : 'Choose what to look up'}
    </Btn>
  )
  const footer = form ? (
    <>
      {save.error && <div className="basis-full" data-testid="li-cap-error"><ErrorNote error={save.error} /></div>}
      <Btn kind="main" data-testid="li-cap-save" disabled={!form.draft.place.trim() || !dirty} busy={save.isPending} onClick={tap(() => save.mutate(form.draft))}>
        {form.draft.id ? 'Save changes' : 'Add it'}
      </Btn>
      {back}
    </>
  ) : s ? back : sources.length ? addButton : null

  return (
    <Drawer title={form ? (form.draft.id ? 'Change what it looks up' : 'Add something to look up') : s ? lookUpName(s) : 'What Pepper looks up for you'}
      subtitle={venueName} onClose={onClose} dirty={dirty} footer={footer}>
      {form ? (
        // Held still while it saves, so nothing typed after Save is lost.
        <fieldset disabled={save.isPending} className="space-y-5" data-testid="li-cap-form">
          <LookUpForm draft={form.draft} onChange={p => setForm(f => ({ ...f, draft: { ...f.draft, ...p } }))}
            newKind={!!form.draft.id && form.draft.kind !== form.first.kind} />
        </fieldset>
      ) : s ? (
        <>
          {notice?.id === s.id && <Note tone="done" testid="li-cap-notice">{notice.text}</Note>}
          <LookUp key={s.id} s={s} tz={tz} act={act} onAct={() => setNotice(null)} onChange={() => start(s)}
            onCleared={res => { setNotice({ id: s.id, text: clearedWords(res) }); itemsAgain(); again() }} />
        </>
      ) : (
        <div className="space-y-4" data-testid="li-captures-modal">
          {!pageVenueId && venues.length > 1 && (
            <Field label="Venue">
              <Pick value={venueId} label="Venue" data-testid="li-cap-venue" className="w-full" onChange={v => { clean(); setPicked(v) }}
                options={venues.map(v => ({ value: v.id, label: v.name }))} />
            </Field>
          )}
          {notice && !notice.id && <Note tone="done" testid="li-cap-notice">{notice.text}</Note>}
          {q.error && <div data-testid="li-cap-error"><ErrorNote error={q.error} /></div>}
          {q.isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
            : !q.data ? null : !sources.length ? (
              <EmptyPage icon={CloudSun} title={'Nothing is looked up for ' + venueName + ' yet'}
                text="Start with the weather: it only needs the place. Then traffic, events and incidents nearby, which Pepper searches the web for.">
                {addButton}
              </EmptyPage>
            ) : (
              <>
                <div className="rounded-xl border bg-background divide-y overflow-hidden">
                  {sources.map(x => {
                    const state = lookUpState(x)
                    return (
                      // kit-ok: a whole row that opens one thing Pepper looks up
                      <button key={x.id} type="button" onClick={() => open(x.id)} data-testid="li-cap-row" data-kind={x.kind}
                        className="w-full flex items-center gap-3 px-4 py-3 min-h-[64px] text-left hover:bg-muted touch-manipulation">
                        <span data-testid="li-cap-row-icon" data-icon={iconFor(x) || 'weather'} title={x.kind === 'weather' ? 'Each day shows its weather' : iconLabel(iconFor(x))}
                          className={cn('inline-flex items-center justify-center w-10 h-10 rounded-full bg-muted shrink-0', !x.enabled && 'opacity-50')}>
                          <LocalInfoIcon source={x} className="w-5 h-5" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold break-words">{lookUpSentence(x)}</span>
                          <span className="block text-sm text-muted-foreground">{lookedWords(x, tz)}</span>
                        </span>
                        {state && <Chip tone={state.tone}>{state.label}</Chip>}
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </button>
                    )
                  })}
                </div>
                <p className="text-sm text-muted-foreground">
                  The weather comes from the forecast service. For the rest Pepper searches the web. What they find shows on the calendar; hide anything you don&apos;t want there.
                </p>
              </>
            )}
        </div>
      )}
    </Drawer>
  )
}
