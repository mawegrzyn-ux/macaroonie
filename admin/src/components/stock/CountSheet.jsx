// src/components/stock/CountSheet.jsx
//
// One stock count (inventory phase 4a, docs/INVENTORY.md 6.2), on the Stock
// page's Counts tab and on the phone (/mobile/stock-count). While it is being
// counted (draft): how far it is and whether everything typed is saved, always
// on screen; its storage areas, each with how many of its items are counted;
// then the area's items in shelf order, one a row with a big box and the unit
// beside it, several on one line where that is how it is counted (2 cases + 3
// each + 400 g); a search that also finds items outside the sheet, and the
// Office app's scanner. Done here, next goes on to the next area. Once it is
// sent in: CountReview.
//
// Each line saves by itself as it is typed (lineSaver.js) and says so; the
// sheet fetches the count again every few seconds to show the others' lines.
// Sending it in first waits for every line still waiting or saving, and stops
// when one didn't save. Expected is shown while counting unless the group
// counts blind: then nothing on the sheet gives it away. Someone with Stock
// View sees the sheet read only.
//
//   CountSheet({ countId, venueId, phone, onClose, back })   back: the button out of it, in the page's header

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, CheckCircle2, Circle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { answersNow } from '@/components/kit/rules'
import { Ask, Btn, ErrorNote, Modal, Note, pickedCls } from '@/components/kit'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { EntriesEditor, FindBox, LaterCountNote, Spinner, StockHead, matchItem, qty, useStockList, when } from '@/components/stock/shared'
import { NO_AREA, count, countName, countProgress, countsIn, leftOut, nextArea, notSaved, savesSay, sheetItems } from '@/components/stock/stockWords'
import { keyOf, useLineSaver, useLinesLeftOut } from '@/components/stock/lineSaver'

const CountReview = lazy(() => import('@/components/stock/CountReview'))
const REFRESH_MS = 8000

export default function CountSheet({ countId, venueId, phone = false, onClose, back = null }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: c, isLoading, error } = useQuery({
    queryKey: ['stock', 'count', countId], queryFn: () => api.get('/stock/counts/' + countId),
    // Sent in, it may be put back to counting or approved on another device: this one says so by itself.
    refetchInterval: q => (['draft', 'submitted'].includes(q.state.data?.status) ? REFRESH_MS : false),
  })
  // A fetch that failed once there is a sheet (no signal) leaves the sheet up: what was typed is on it.
  if (!c) return <><StockHead>{back}</StockHead>{isLoading ? <Spinner /> : <ErrorNote error={error} />}</>
  if (c.status !== 'draft') {
    return (
      <Suspense fallback={<Spinner />}>
        {c.status !== 'cancelled' && <LeftOut countId={countId} />}
        <CountReview count={c} phone={phone} back={back} onClose={onClose} onChanged={() => qc.invalidateQueries({ queryKey: ['stock'] })} />
      </Suspense>
    )
  }
  return <Counting key={c.id} c={c} venueId={venueId} phone={phone} onClose={onClose} back={back} />
}

/** Lines typed here that never got into the count before it was sent in from another device. */
function LeftOut({ countId }) {
  const lost = useLinesLeftOut(countId)
  if (!lost) return null
  return <Note tone="late" className="mb-3" testid="stock-count-left-out">{count(lost, 'line')} you typed here didn&apos;t get into this count before it was sent in. Ask someone with Manage on Stock to put it back to counting, and {lost === 1 ? 'it is' : 'they are'} still here to save.</Note>
}

/** What a line's save says: nothing until something is typed or counted on it. */
function LineState({ st, line }) {
  const says = st === 'waiting' || st === 'saving' || st === 'slow' ? <span className="text-muted-foreground">Saving</span>
    : !st?.error && line ? <span className="text-emerald-700 inline-flex items-center gap-1"><Check className="w-4 h-4" />Saved</span> : null
  return <span className="shrink-0 text-[13px] min-w-[3.5rem] text-right" data-testid="stock-line-state" data-state={typeof st === 'string' ? st : st ? 'error' : ''}>{says}</span>
}

/** One item to count: its name and what is known about it, the box and its unit, and whether it is saved. */
function Line({ item, line, entries, st, expected, others, has, areaName, onEntries, onRetry, onDrop, disabled, off }) {
  const facts = [off && 'not on this sheet', item.code, expected != null && 'expected ' + qty(expected, item.base_unit), !st && line?.counted_by && 'counted by ' + line.counted_by].filter(Boolean).join(', ')
  return (
    <div className="px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-x-4 gap-y-2" data-testid="stock-count-line" data-item={item.name}>
      <div className="flex-1 min-w-0 flex gap-2">
        {has ? <CheckCircle2 className="w-5 h-5 mt-0.5 shrink-0 text-emerald-700" aria-label="Counted" /> : <Circle className="w-5 h-5 mt-0.5 shrink-0 text-muted-foreground/50" aria-label="Not counted yet" />}
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold leading-snug">{item.name}</p>
          {facts && <p className="text-[13px] text-muted-foreground">{facts[0].toUpperCase() + facts.slice(1)}</p>}
          {others.length > 0 && (
            <p className="text-[13px]" data-testid="stock-line-others">
              {others.map(o => qty(o.qty_base, item.base_unit) + ' counted ' + (o.area_id ? 'in ' + areaName(o.area_id) : 'outside the areas')).join(', ')}. What you type here is added to it.
            </p>
          )}
          {st?.error && (
            <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-red-700">
              <span role="alert">Not saved. {st.error}</span>
              <Btn kind="quiet" className="h-12 font-semibold" onClick={onRetry}>Try again</Btn>
              {st.refused && <Btn kind="quiet" className="h-12" onClick={onDrop} data-testid="stock-line-drop">Leave it out</Btn>}
            </div>
          )}
        </div>
        <LineState st={st} line={line} />
      </div>
      <EntriesEditor item={item} entries={entries} onChange={onEntries} disabled={disabled} />
    </div>
  )
}

function Counting({ c, venueId, phone, onClose, back }) {
  const api = useApi()
  const qc = useQueryClient()
  const cacheKey = ['stock', 'count', c.id]
  const saver = useLineSaver(c.id)
  // It opens on the first area nobody has finished.
  const [areaId, setAreaId] = useState(() => (c.areas.find(a => !a.done) || c.areas[0])?.id || (c.other.length ? 'other' : 'all'))
  const [search, setSearch] = useState('')
  const [missing, setMissing] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  // While the lines still waiting or saving are sent before the count is; `stopped` when one of them failed.
  const [flushing, setFlushing] = useState(false)
  const [stopped, setStopped] = useState(false)
  const askedAt = useRef(0)
  const top = useRef(null)
  const chips = useRef(null)
  const canCount = !!c.can_count
  const lost = saver.failed.length
  // A line the server doesn't have is only here, one with no answer yet too: leaving the page asks first.
  useUnsavedWork(lost > 0 || saver.slow)
  useEffect(() => { if (!lost) setStopped(false) }, [lost])
  // On a phone the areas run off the side: the one being counted is always in sight.
  useEffect(() => { chips.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [areaId])
  const stockList = useStockList(venueId, !!search.trim())
  const lineOf = useMemo(() => new Map(c.lines.map(l => [keyOf(l.item_id, l.area_id), l])), [c.lines])
  const progress = countProgress(c)
  const area = c.areas.find(a => a.id === areaId) || null
  const sheetIds = areaId === 'all' ? sheetItems(c) : areaId === 'other' ? c.other : area?.item_ids || []
  const lineArea = areaId === 'all' || areaId === 'other' ? null : areaId
  const shown = sheetIds.map(id => c.items[id]).filter(Boolean).filter(i => matchItem(i, search))
  // Found by the search but not on this part of the sheet: counted here all the same.
  const elsewhere = search.trim() && !shown.length
    ? (stockList.data?.items || []).filter(i => matchItem(i, search)).slice(0, 10).map(i => ({ ...i, id: i.item_id }))
    : []
  const areaName = id => c.areas.find(a => a.id === id)?.name || 'another area'
  // The buttons at the foot change places with the area, under the finger that tapped one of them.
  const movedAt = useRef(0)
  const goTo = (id, find = '') => { movedAt.current = Date.now(); setAreaId(id); setSearch(find); top.current?.scrollIntoView({ block: 'start' }) }
  // Where a line that didn't save is: its area, or the part of the sheet its item is on.
  const showLine = about => goTo(about.area_id ? (c.areas.some(a => a.id === about.area_id) ? about.area_id : 'all') : c.other.includes(about.item_id) ? 'other' : 'all', about.name)

  const areaDone = useMutation({
    mutationFn: ({ id, done }) => api.post(`/stock/counts/${c.id}/areas/${id}`, { done }),
    onSuccess: async (out, { id, done }) => {
      await qc.cancelQueries({ queryKey: cacheKey })
      movedAt.current = Date.now()
      qc.setQueryData(cacheKey, x => x && { ...x, areas: x.areas.map(a => ({ ...a, done: out?.areas_done?.[a.id] || null })) })
      const next = done && nextArea(qc.getQueryData(cacheKey) || c, id)
      if (next) goTo(next.id)
    },
  })
  const submit = useMutation({
    mutationFn: body => api.post(`/stock/counts/${c.id}/submit`, body || {}),
    onSuccess: out => { setMissing(null); qc.setQueryData(cacheKey, out); qc.invalidateQueries({ queryKey: ['stock'] }) },
    onError: err => { if (err.body?.code === 'not_counted') askAbout(err.body.items || []) },
  })
  const cancel = useMutation({
    mutationFn: () => api.post(`/stock/counts/${c.id}/cancel`, {}),
    onSuccess: () => { saver.forget(); qc.invalidateQueries({ queryKey: ['stock'] }); onClose?.() },
  })
  const askAbout = items => { askedAt.current = Date.now(); setMissing(items) }
  // Every line still waiting or saving goes first, and sending the count in waits for their answers:
  // a count that got there first would leave a late line refused (409), dropped from the count or, on
  // a full count, confirmed as zero. A line that didn't save stops it (its error is on the line).
  const linesSaved = async () => {
    setFlushing(true)
    try {
      const saved = await saver.flush()
      setStopped(!saved)
      return saved
    } finally { setFlushing(false) }
  }
  // A full count asks about what nobody counted before it is sent (the API refuses with the same list,
  // 422 not_counted), by the same rule, notCounted(), over the lines as they are once saved.
  const sendIn = async () => {
    // The second tap of a double tap on the last area's done, which this button takes the place of.
    if (areaDone.isPending || !answersNow(movedAt.current, Date.now())) return
    if (!(await linesSaved())) return
    const left = leftOut(c, (qc.getQueryData(cacheKey) || c).lines)
    if (left.length) askAbout(left)
    else submit.mutate({})
  }
  const noneAndSend = async () => {
    if (!answersNow(askedAt.current, Date.now())) return   // the second tap of a double tap on Send in
    if (!(await linesSaved())) { setMissing(null); return }
    submit.mutate({ all_zero: true })
  }
  const sending = submit.isPending || flushing
  const saves = savesSay({ busy: saver.busy, failed: lost, saved: c.lines.length })
  const left = notSaved(saver.failed, areaName)
  const next = area && nextArea(c, area.id)
  // One filled button: the next area while there is one, then sending the count in.
  const lastStep = !area || (!next && !!area.done)
  const facts = countName(c) + ' as at ' + when(c.counted_at) + (c.started_by ? ', started by ' + c.started_by : '') + '.'
  const chip = (id, name, p, done) => (
    <Btn key={id} aria-pressed={areaId === id} onClick={() => goTo(id)} data-testid="stock-count-area" data-area={name}
      className={cn('whitespace-nowrap', areaId === id && pickedCls)}>
      {done && <CheckCircle2 className="w-4 h-4" />}{id === 'other' ? NO_AREA : name}<span className="text-[13px] tabular-nums opacity-80">{p.done} of {p.of}</span>
    </Btn>
  )
  return (
    <div className={cn('space-y-3', phone && canCount && 'pb-40')} data-testid="stock-count-sheet" data-count={c.id} ref={top}>
      <StockHead says={facts}>{back}</StockHead>
      {phone && <p className="text-sm text-muted-foreground">{facts}</p>}
      {!canCount && phone && <ReadOnlyNotice what="this count" />}
      <LaterCountNote later={c.later_count} />
      {c.blind && canCount && <Note tone="info" testid="stock-count-blind">Count what is there. What was expected shows once the count is sent in.</Note>}

      {/* How far it is, and whether everything typed is saved: always on screen. */}
      <div className={cn('sticky z-10 bg-page py-2 space-y-1.5', phone ? 'top-0 -mx-3 px-3' : '-top-1')} data-testid="stock-count-progress">
        <div className="flex items-center gap-3 min-h-[28px]">
          <p className="flex-1 text-sm"><strong className="text-base tabular-nums">{progress.done} of {progress.of}</strong> counted</p>
          {canCount && (
            <span className={cn('text-sm inline-flex items-center gap-1', { late: 'text-red-700 font-semibold', done: 'text-emerald-700', busy: 'text-muted-foreground', none: 'text-muted-foreground' }[saves.tone])}
              role="status" data-testid="stock-count-autosave" data-tone={saves.tone}>
              {saves.tone === 'done' && <Check className="w-4 h-4" />}{saves.text}
            </span>
          )}
          {lost > 0 && <Btn className="h-12" onClick={() => saver.flush()} data-testid="stock-count-retry">Try again</Btn>}
        </div>
        <div className="h-2 rounded-full bg-foreground/10 overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: (progress.of ? Math.round(100 * progress.done / progress.of) : 0) + '%' }} />
        </div>
      </div>

      {c.areas.length > 0 && (
        <div className={cn('flex gap-2', phone ? 'overflow-x-auto pb-1 -mx-3 px-3' : 'flex-wrap')} data-testid="stock-count-areas" ref={chips}>
          {c.areas.map(a => chip(a.id, a.name, progress.areas[a.id], !!a.done))}
          {c.other.length > 0 && chip('other', 'other', progress.other)}
          <Btn aria-pressed={areaId === 'all'} onClick={() => goTo('all')} className={cn('whitespace-nowrap', areaId === 'all' && pickedCls)}>Everything</Btn>
        </div>
      )}
      <FindBox value={search} onChange={setSearch} placeholder="Find an item, or scan its barcode" testid="stock-count-search" scanTestid="stock-count-scan" />

      <div className="rounded-xl border bg-background divide-y" data-testid="stock-count-lines" data-count-lines="">
        {[...shown, ...elsewhere].map(item => {
          const k = keyOf(item.id, lineArea)
          const line = lineOf.get(k)
          const others = c.lines.filter(l => l.item_id === item.id && keyOf(l.item_id, l.area_id) !== k)
          return (
            <Line key={k} item={item} line={line} st={saver.state[k]} off={elsewhere.includes(item)} disabled={!canCount} areaName={areaName}
              entries={saver.typed[k] ?? (line?.entries?.length ? line.entries.map(e => ({ qty: e.qty, unit: e.unit })) : null)}
              expected={c.blind ? null : c.expected?.[item.id]}
              others={others} has={!!line || others.some(l => countsIn(l, lineArea))}
              onEntries={e => { if (canCount) saver.save(item, lineArea, e) }} onRetry={() => saver.flush()} onDrop={() => saver.drop(k)} />
          )
        })}
        {!shown.length && !elsewhere.length && (
          <p className="p-4 text-sm text-muted-foreground">{search ? 'No item matches.' : area ? 'No items are kept in this area yet. Find one above, or add them on the Stock page, Settings.' : 'Nothing here.'}</p>
        )}
      </div>

      {canCount && (
        <>
          <div className={cn('bg-background border-t flex flex-wrap items-center gap-2 z-20', phone ? 'fixed bottom-0 inset-x-0 px-3 pt-3' : 'sticky -bottom-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3')}
            style={phone ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' } : undefined}>
            {stopped && lost > 0 && (
              <div className="w-full max-h-[40vh] overflow-y-auto text-sm text-red-700" data-testid="stock-count-unsaved">
                <p role="alert">{left.says}</p>
                {left.refused.map(x => (
                  <div key={x.key} className="flex flex-wrap items-center gap-x-2" data-testid="stock-count-refused">
                    <span className="flex-1 min-w-[12rem]">{x.text}</span>
                    <Btn kind="quiet" className="h-12 font-semibold" onClick={() => showLine(x.about)}>Show it</Btn>
                    <Btn kind="quiet" className="h-12" onClick={() => saver.drop(x.key)}>Leave it out</Btn>
                  </div>
                ))}
              </div>
            )}
            {submit.error && submit.error.body?.code !== 'not_counted' && <div className="w-full"><ErrorNote error={submit.error} /></div>}
            {areaDone.error && <div className="w-full"><ErrorNote error={areaDone.error} /></div>}
            {area && (
              <Btn kind={lastStep || area.done ? 'plain' : 'main'} busy={areaDone.isPending} className={cn(phone && !area.done && 'flex-1 min-w-0 !shrink px-3')} data-testid="stock-count-area-done"
                onClick={() => areaDone.mutate({ id: area.id, done: !area.done })}>
                {area.done ? 'Not done yet' : next ? <><span className="truncate">Done, next: {next.name}</span><ArrowRight className="w-4 h-4 shrink-0" /></> : <><CheckCircle2 className="w-4 h-4 shrink-0" /><span className="truncate">{area.name} done</span></>}
              </Btn>
            )}
            {area?.done && next && <Btn kind="main" onClick={() => goTo(next.id)} className={cn(phone && 'flex-1 min-w-0 !shrink px-3')}><span className="truncate">Next: {next.name}</span><ArrowRight className="w-4 h-4 shrink-0" /></Btn>}
            <Btn kind={lastStep ? 'main' : 'plain'} busy={sending} className={cn(phone ? (area ? 'px-3' : 'flex-1') : 'ml-auto')} onClick={sendIn} data-testid="stock-count-submit">Send in the count</Btn>
          </div>
          {cancelling ? (
            <Ask testid="stock-count-cancel" title="Cancel this count?" text="What has been counted so far is dropped. On hand stays as it is." yes="Yes, cancel the count" no="Keep it"
              busy={cancel.isPending} error={cancel.error} onYes={() => cancel.mutate()} onNo={() => setCancelling(false)} />
          ) : (
            <Btn kind="quiet" className="text-muted-foreground" onClick={() => setCancelling(true)} data-testid="stock-count-cancel">Cancel this count</Btn>
          )}
        </>
      )}

      {missing && (
        <Modal title={missing.length === 1 ? '1 item has no count' : missing.length + ' items have no count'} onClose={() => setMissing(null)} dirty={false}
          footer={<>
            <Btn kind="main" busy={sending} onClick={noneAndSend} data-testid="stock-count-zero-all">{missing.length === 1 ? 'There is none. Send it in' : 'There is none of these. Send it in'}</Btn>
            <Btn onClick={() => setMissing(null)}>Go back and count</Btn>
          </>}>
          <p className="text-sm">A full count covers everything at the venue. Is there really none of {missing.length === 1 ? 'this' : 'these'}? If so, {missing.length === 1 ? 'it is' : 'they are'} counted as zero.</p>
          <ul className="text-sm divide-y rounded-xl border" data-testid="stock-count-missing">
            {missing.map(i => <li key={i.id} className="px-3 py-2.5">{i.name}</li>)}
          </ul>
          <ErrorNote error={submit.error?.body?.code === 'not_counted' ? null : submit.error} />
        </Modal>
      )}
    </div>
  )
}
