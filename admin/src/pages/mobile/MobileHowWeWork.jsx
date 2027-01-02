// src/pages/mobile/MobileHowWeWork.jsx
//
// How we work on a phone (/mobile/how-we-work; docs/PROCESS_FLOWS.md step 2):
// the stations, each with its own page, and every dish or job that has steps,
// to read or to follow one step at a time. What is open is in the address, so
// the phone's Back and a reload keep the place: ?station=, ?recipe= or ?own=
// (with the ?station= it was opened from), &step= the one being followed.
// ?name= opens the one of that name (Pepper's links), a station with
// ?tab=stations. Writing them is the office page's (pages/HowWeWork.jsx).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ListOrdered, Loader2, Search } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Btn, Chip, EmptyPage, ErrorNote, Section, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { stationHex } from '@shared/work/steps.js'
import { StationFacts } from '@/components/work/StationFacts'
import { PhoneProcess } from '@/components/work/phone/PhoneProcess'
import { SaveBar } from '@/components/work/phone/SaveBar'
import { useStepSaves } from '@/components/work/phone/useStepSaves'
import { KIND_WORDS, phoneList, timeLine } from '@/components/work/workWords'

function PhoneStation({ id, back, onOpen }) {
  const api = useApi()
  const { data, error } = useQuery({ queryKey: ['work', 'station', id], queryFn: () => api.get('/work/stations/' + id) })
  return (
    <div className="p-4 space-y-4" data-testid="phone-station">
      {back}
      {error && !data && <ErrorNote error={error} />}
      {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {data && <h2 className="rounded-xl px-4 py-4 text-xl font-bold text-white break-words" style={{ backgroundColor: stationHex(data.station.colour) }}>{data.station.name}</h2>}
      {data && <StationFacts data={data} onOpen={onOpen} />}
    </div>
  )
}

export default function MobileHowWeWork() {
  const api = useApi()
  const perm = usePermission('recipes')
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const saves = useStepSaves()
  const [recipe, own, station, step, name] = ['recipe', 'own', 'station', 'step', 'name'].map(k => params.get(k))
  const atStations = params.get('tab') === 'stations'
  const [q, setQ] = useState('')
  const { data, isLoading, error } = useQuery({ queryKey: ['work', 'list'], queryFn: () => api.get('/work'), enabled: perm.canView })

  // A name in the address is replaced by what it opens: Back would open it again.
  useEffect(() => {
    if (!name || !data) return
    const [hit, other] = data[atStations ? 'stations' : 'works'].filter(w => w.name.toLowerCase() === name.trim().toLowerCase())
    if (hit && !other) setParams(atStations ? { station: hit.id } : hit.recipe_id ? { recipe: hit.recipe_id } : { own: hit.work_id }, { replace: true })
    else { if (!atStations) setQ(name); setParams({}, { replace: true }) }
  }, [name, !!data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Each thing opens at its top, and the list where it was left. The shell's <main> is what scrolls.
  const box = useRef(null), top = useRef(0)
  const open = recipe || own || station
  const view = [recipe, own, station, step].join(':')
  const scroller = () => box.current?.closest('main')
  useLayoutEffect(() => { scroller()?.scrollTo(0, open ? 0 : top.current) }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from here: the way back is the phone's own Back, so that the two never go in circles. A link's is put in its place.
  const go = next => { if (!open) top.current = scroller()?.scrollTop || 0; setParams(next, { state: { here: true } }) }
  const leaveTo = to => (state?.here ? navigate(-1) : setParams(to, { replace: true }))
  const openWork = (w, from) => go({ ...(w.recipe_id ? { recipe: w.recipe_id } : { own: w.work_id }), ...(from ? { station: from } : {}) })

  if (perm.loaded && !perm.canView) return <p className="p-4 text-sm text-muted-foreground">How we work comes with Recipes, which isn&apos;t in your role. Ask an owner or admin if you need it.</p>
  const back = (label, to) => <Btn kind="quiet" className="-ml-3" onClick={() => leaveTo(to)} data-testid="phone-work-back"><ChevronLeft className="w-4 h-4" /> {label}</Btn>

  let body
  if (recipe || own) {
    const base = { ...(recipe ? { recipe } : { own }), ...(station ? { station } : {}) }
    const from = station && (data?.stations.find(s => s.id === station)?.name || 'The station')
    body = <PhoneProcess key={recipe || own} which={recipe ? { recipeId: recipe } : { workId: own }} at={step} station={station} perm={perm} saves={saves}
      back={back(from || 'How we work', from ? { station } : {})} onStep={id => (step ? setParams({ ...base, step: id }, { replace: true, state }) : go({ ...base, step: id }))} onAll={() => leaveTo(base)} />
  } else if (station) {
    body = <PhoneStation key={station} id={station} back={back('How we work', {})} onOpen={w => openWork(w, station)} />
  } else {
    const list = data && phoneList(data.works, q)
    const stations = data?.stations.filter(s => s.used_by || s.has_page) || []
    body = (
      <div className="p-4 space-y-5" data-testid="phone-work">
        <label className="relative block">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a dish or a job" aria-label="Find a dish or a job" className={cn(inputCls, 'pl-9')} data-testid="phone-work-search" />
        </label>
        {error && !data && <ErrorNote error={error} />}
        {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        {!!stations.length && !q.trim() && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Pick your station</h2>
            <div className="grid grid-cols-2 gap-2">
              {stations.map(s => (
                // kit-ok: a station's tile, in its own colour
                <button key={s.id} type="button" onClick={() => go({ station: s.id })} data-testid="phone-station-tile" className="min-h-[56px] px-4 py-2 rounded-xl text-left text-base font-bold text-white break-words touch-manipulation" style={{ backgroundColor: stationHex(s.colour) }}>{s.name}</button>
              ))}
            </div>
          </section>
        )}
        {list && !list.shown.length && !q.trim() && <EmptyPage icon={ListOrdered} title="No steps yet" text="Nobody has written how a dish is made. That is done in the office, on How we work." testid="phone-work-none" />}
        {list && !!list.shown.length && (
          <Section title="Dishes and jobs" bodyClass="p-0 space-y-0 divide-y">
            {list.shown.map(w => (
              // kit-ok: the whole row is one tap target
              <button key={w.recipe_id || w.work_id} type="button" onClick={() => openWork(w)} data-testid="phone-work-row" className="w-full min-h-[60px] px-4 py-2.5 flex items-center gap-3 text-left touch-manipulation hover:bg-muted">
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-medium break-words">{w.name}</span>
                  <span className="block text-sm text-muted-foreground">{[KIND_WORDS[w.kind], timeLine(w)].filter(Boolean).join(' · ')}</span>
                </span>
                {w.draft && <Chip tone="due">Draft</Chip>}
                <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </Section>
        )}
        {list && !list.shown.length && !!q.trim() && !list.without.length && <p className="text-sm text-muted-foreground" role="status">Nothing matches.</p>}
        {!!list?.without.length && <p className="text-sm text-muted-foreground" data-testid="phone-work-without">Nobody has written the steps of {list.without.slice(0, 5).join(', ')}{list.without.length > 5 ? ' and ' + (list.without.length - 5) + ' more' : ''} yet.</p>}
      </div>
    )
  }
  return <div ref={box} className="min-h-full flex flex-col" data-testid="mobile-how-we-work"><SaveBar saves={saves} /><div className="flex-1 flex flex-col [&>*]:flex-1">{body}</div></div>
}
