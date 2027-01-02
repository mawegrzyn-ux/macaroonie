// src/pages/HowWeWork.jsx
//
// How we work (/how-we-work, module recipes; docs/PROCESS_FLOWS.md step 1):
// the steps of every recipe and of the group's own processes, and the stations
// they happen at. The open one is in the address (?recipe=, ?own=, ?own=new),
// so a link opens it; ?tab=stations is the stations, with &station= one's own
// page (beside ?recipe=, where Back goes); ?name= (Pepper's links,
// never an id: rule 19) opens the one of that name (with ?tab=stations, the
// station's page), or the list searched for it. ?tab=draft is Pepper's first
// drafts of many recipes in one go.
// API: routes/work.js.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Plus, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, ErrorNote, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import StationPage from '@/components/work/StationPage'
import DraftMany from '@/components/work/DraftMany'
import Stations from '@/components/work/Stations'
import WorkEditor from '@/components/work/WorkEditor'
import { NO_FILTERS, WorkList } from '@/components/work/WorkList'
import { askAny, draftable, listSentence } from '@/components/work/workWords'
import { ASSISTANT_NAME } from '@shared/assistant.js'

export default function HowWeWork() {
  const api = useApi()
  const perm = usePermission('recipes')
  const ask = useAsk()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const recipeId = params.get('recipe'), own = params.get('own'), name = params.get('name'), station = params.get('station')
  const tab = ['stations', 'draft'].includes(params.get('tab')) ? params.get('tab') : 'steps'
  const go = (changes, how) => setParams(changes, how)
  // The list as it was left, for the way back from a dish.
  const [filters, setFilters] = useState(NO_FILTERS)
  const scroller = useRef(null), top = useRef(0)
  const carried = useRef(null)   // { id, draft }: typed while a new process was being saved
  const open = changes => { top.current = scroller.current?.scrollTop || 0; carried.current = null; go(changes) }
  const { data, isLoading, error } = useQuery({ queryKey: ['work', 'list'], queryFn: () => api.get('/work') })

  // A name in the address is replaced by what it opens: Back would open it again.
  const named = name && data?.[tab === 'stations' ? 'stations' : 'works'].filter(w => w.name.toLowerCase() === name.trim().toLowerCase())
  useEffect(() => {
    if (!named) return
    const [w, other] = named
    if (tab === 'stations') go({ tab, ...(w ? { station: w.id } : {}) }, { replace: true })
    else if (w && !other) go(w.recipe_id ? { recipe: w.recipe_id } : { own: w.work_id }, { replace: true })
    else setFilters({ ...NO_FILTERS, q: name })
  }, [named?.length, name]) // eslint-disable-line react-hooks/exhaustive-deps
  const listed = !recipeId && !own && tab === 'steps' && !!data
  useLayoutEffect(() => { if (listed && scroller.current) scroller.current.scrollTop = top.current }, [listed])

  if (recipeId || own) {
    const which = recipeId ? { recipeId } : own === 'new' ? {} : { workId: own }
    return <WorkEditor key={recipeId || own} which={which} perm={perm} carried={carried.current?.id === own ? carried.current.draft : null}
      onClose={() => go(station ? { tab: 'stations', station } : {})} onMade={(id, draft) => { carried.current = draft && { id, draft }; go({ own: id }, { replace: true }) }} onStations={() => go({ tab: 'stations' })} />
  }
  const openWork = (w, from) => open({ ...(w.recipe_id ? { recipe: w.recipe_id } : { own: w.work_id }), ...(from ? { station: from } : {}) })
  if (tab === 'stations' && station) return <StationPage key={station} id={station} perm={perm} onClose={() => go({ tab })} onOpen={w => leave(() => openWork(w, station))} />
  if (tab === 'draft') {
    return <DraftMany perm={perm} onClose={() => go({})} onDrafts={() => { top.current = 0; setFilters({ ...NO_FILTERS, state: 'draft' }); go({}) }} onOpen={w => openWork(w)} onStations={() => go({ tab: 'stations' })} />
  }
  const toDraft = data && perm.canManage && ask?.canAskAi && data.stations.length ? draftable(data.works).ready.length : 0
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="how-we-work">
      <PageHeader title="How we work" says={data ? listSentence(data) : ' '}>
        <ViewOnly perm={perm} />
        {perm.canManage && ask?.canAskAi && <Btn onClick={() => ask.askPepper(askAny)}><Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME}</Btn>}
        {perm.canManage && <Btn onClick={() => leave(() => open({ own: 'new' }))} data-testid="work-new"><Plus className="w-4 h-4" /> New process</Btn>}
      </PageHeader>
      <div className="px-4 sm:px-6 pb-3 shrink-0">
        <Tabs value={tab} tabs={[{ key: 'steps', label: 'Steps' }, { key: 'stations', label: 'Stations' }]} onChange={t => leave(() => go(t === 'stations' ? { tab: t } : {}))} />
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10">
        {tab === 'stations' ? <Stations perm={perm} onOpen={id => leave(() => go({ tab, station: id }))} /> : (
          <div className="max-w-5xl space-y-4">
            {error && <ErrorNote error={error} />}
            {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
            {data && !data.stations.length && perm.canManage && <Btn kind="main" onClick={() => go({ tab: 'stations' })} data-testid="work-to-stations">Name your stations</Btn>}
            {!!toDraft && (
              <div className="rounded-xl border bg-background px-4 py-3 flex flex-wrap items-center gap-3" data-testid="work-draft-many">
                <p className="flex-1 min-w-[14rem] text-sm">{toDraft === 1 ? 'One recipe has no steps yet.' : toDraft + ' recipes have no steps yet.'} {ASSISTANT_NAME} can write {toDraft === 1 ? 'a first draft' : 'first drafts'} from what is on {toDraft === 1 ? 'it' : 'them'}, for you to check.</p>
                <Btn onClick={() => go({ tab: 'draft' })} data-testid="work-draft-open"><Sparkles className="w-4 h-4" /> Draft them</Btn>
              </div>
            )}
            {data && !(name && named?.length === 1) && <WorkList works={data.works} stations={data.stations} filters={filters} onFilters={setFilters} onOpen={w => openWork(w)} />}
          </div>
        )}
      </div>
    </div>
  )
}
