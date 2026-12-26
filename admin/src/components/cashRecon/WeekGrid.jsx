// src/components/cashRecon/WeekGrid.jsx
//
// The cash-up's week as a grid: a column a day, a row a figure, typed into
// where it stands and saved cell by cell. SpreadsheetView is the grid alone,
// for the cash-up page (pages/CashRecon.jsx, which has the week and the tools
// above it) and the Cash dashboard's widget. The sums are reconCalc()'s.
//
//   hold(fn)    given, it is handed what saves the cells still held here:
//               Send in the week runs it first

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { AlertTriangle, ChevronRight, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Note, inputCls } from '@/components/kit'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { CashReadOnly, ScEffectBadge, SourceTag, StatusBadge, fmt, parseNum, reconCalc, savedCellVal, todayStr } from './parts'
import { amountKeys, balanceWords } from './cashWords'
import { saveFailedWords } from './submitWords'

const COL = 'w-[104px] min-w-[104px] border-r border-border/60'
const NAME = 'sticky left-0 bg-background px-3 text-left border-r border-border/60 min-w-[170px] max-w-[230px] z-10'
const CELL = 'px-2.5 py-2 text-sm text-right tabular-nums'
const dash = n => (n !== 0 ? fmt(n) : '—')

export function SpreadsheetView({ venueId, weekStart, onSelectDay, onSelectWages, hold }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canUse } = usePermission('cash_recon')

  const { data: config } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled: !!venueId,
  })
  const { data: detail, isLoading } = useQuery({
    queryKey: ['cash-recon-week-detail', venueId, weekStart],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week-detail/${weekStart}`),
    enabled: !!venueId && !!weekStart,
    staleTime: 0,
  })

  const [overrides, setOverrides] = useState({})  // cells typed and not yet in the week read back
  const [editCell, setEditCell] = useState(null)  // { date, cat, id }
  const [editVal, setEditVal] = useState('')
  const [saving, setSaving] = useState({})        // { date: bool }
  const [notSaved, setNotSaved] = useState({})    // { date: why its last save was refused }
  const held = Object.keys(notSaved).some(d => notSaved[d] && overrides[d])
  useUnsavedWork(held)
  const leave = useLeaveQuestion() // for the ways out of the grid that empty it

  useEffect(() => { setOverrides({}); setEditCell(null); setNotSaved({}) }, [weekStart])

  // A cell's value: what was typed here, else what is saved, else ''.
  function getCellVal(date, cat, id) {
    const typed = overrides[date]?.[cat]?.[id]
    return typed != null ? typed : savedCellVal(detail, date, cat, id)
  }

  const {
    visibleDates, activeSources, activeSc, activeChannels, otherSources,
    dayTotal, dayExpenses, dayCardExpenses, dayWages, variance,
    weekTotal, weekDayTotal, weekExpenses, weekCardExpenses, weekVariance, weekUnassignedWages,
  } = reconCalc({ config, detail, weekStart, getCellVal })

  const sentIn = date => detail?.days?.[date]?.status === 'submitted'

  function startEdit(date, cat, id) {
    if (!canUse || sentIn(date)) return
    setEditCell({ date, cat, id })
    setEditVal(getCellVal(date, cat, id))
  }

  async function commitEdit(date, cat, id, typed) {
    setEditCell(null)
    const val = typed.trim() === '' ? '' : String(parseNum(typed))
    if (val === getCellVal(date, cat, id) && !notSaved[date]) return // looked at, not changed
    const next = { ...overrides, [date]: { ...(overrides[date] ?? {}), [cat]: { ...(overrides[date]?.[cat] ?? {}), [id]: val } } }
    setOverrides(next)
    await saveDay(date, next)
  }

  // Null, or why it was refused: what was typed then stays in its cell, in red.
  async function saveDay(date, ovr = overrides) {
    let why = null
    setSaving(p => ({ ...p, [date]: true }))
    try {
      const day = detail?.days?.[date]
      const getV = (cat, id) => parseNum(ovr[date]?.[cat]?.[id] ?? getCellVal(date, cat, id))

      const income = activeSources.map(s => {
        const gross = getV('income', s.id)
        const vr = parseNum(s.vat_rate ?? 0) / 100
        let vat = 0, net = gross
        if (vr > 0) {
          if (s.vat_inclusive) { vat = gross - gross / (1 + vr); net = gross / (1 + vr) }
          else { vat = gross * vr }
        }
        const iNotes = day?.income.find(r => r.source_id === s.id)?.notes ?? ''
        return { source_id: s.id, gross_amount: gross, vat_amount: +(vat.toFixed(2)), net_amount: +(net.toFixed(2)), notes: iNotes }
      })
      const sc = activeSc.map(s => ({
        source_id: s.id, amount: getV('sc', s.id), notes: day?.sc.find(r => r.source_id === s.id)?.notes ?? '',
      }))
      const takings = activeChannels.map(c => ({
        channel_id: c.id, amount: getV('takings', c.id), notes: day?.takings.find(r => r.channel_id === c.id)?.notes ?? '',
      }))
      // Without their items: an expense saved without them keeps the ones it has.
      const expenses = (day?.expenses ?? []).map(e => ({
        id: e.id, description: e.description, category: e.category ?? null,
        category_id: e.category_id ?? null, amount: parseFloat(e.amount ?? 0),
        vat_amount: parseFloat(e.vat_amount ?? 0), paid_by_card: !!e.paid_by_card, notes: e.notes ?? null,
      }))

      await api.put(`/venues/${venueId}/cash-recon/daily/${date}`, { income, sc, takings, expenses })
      qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
      // What Send in the week would send (WeekSubmitButton reads the week route).
      qc.invalidateQueries({ queryKey: ['cash-recon-week', venueId, weekStart] })
    } catch (e) {
      why = saveFailedWords(e)
      // Sent in meanwhile: the figure can't be kept, so the grid shows what is there.
      if (e?.status === 422) {
        setOverrides(p => ({ ...p, [date]: undefined }))
        qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      }
    }
    setSaving(p => ({ ...p, [date]: false }))
    setNotSaved(p => ({ ...p, [date]: why }))
    return why
  }

  const openDay = date => onSelectDay && leave(() => onSelectDay(date))
  const openWages = () => onSelectWages && leave(onSelectWages)

  // Before the week is sent in: save the cells edited here and not saved yet,
  // each day's whole payload as saveDay() builds it. One that can't be saved
  // stops it, or the week would go without the figure.
  async function flush() {
    for (const date of Object.keys(overrides).filter(d => overrides[d])) {
      if (sentIn(date)) continue
      const why = await saveDay(date, overrides)
      if (why) throw new Error(format(parseISO(date), 'EEE d MMM') + ': ' + why)
    }
    setOverrides({}); setNotSaved({})
  }
  // The page above calls it, always the latest: it reads this render's cells.
  useEffect(() => { hold?.({ flush, clear: () => { setOverrides({}); setNotSaved({}) } }) })

  if (isLoading && !detail) {
    return <div className="flex items-center justify-center h-full"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  }

  // ── What a row is made of ───────────────────────────────────────────────
  // Called as functions, not as components: a component made in here would be a
  // new one at every key typed, and the box would lose the cursor.

  function figure({ date, cat, id, name }) {
    const locked = sentIn(date) || !canUse
    const dayName = format(parseISO(date), 'EEEE')
    if (editCell?.date === date && editCell?.cat === cat && editCell?.id === id) {
      return (
        <td key={date} className={cn(COL, 'p-0.5')}>
          <input autoFocus type="text" inputMode="decimal" value={editVal} aria-label={name + ', ' + dayName}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setEditVal(amountKeys(e.target.value))}
            onBlur={() => commitEdit(date, cat, id, editVal)}
            onKeyDown={e => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') { e.stopPropagation(); setEditCell(null) }
            }}
            className={cn(inputCls, 'h-11 px-2 text-right tabular-nums border-2 border-foreground')} />
        </td>
      )
    }
    const num = parseNum(getCellVal(date, cat, id))
    const refused = notSaved[date] && overrides[date]?.[cat]?.[id] != null
    if (locked) return <td key={date} className={cn(COL, CELL, 'text-muted-foreground')}>{dash(num)}</td>
    return (
      <td key={date} className={cn(COL, 'p-0')}>
        {/* kit-ok: a cell of the grid */}
        <button type="button" onClick={() => startEdit(date, cat, id)} data-cell={date + '|' + cat + '|' + id}
          aria-label={name + ', ' + dayName + ': ' + (num ? fmt(num) : 'nothing yet')}
          className={cn('w-full min-h-[48px] px-2.5 text-sm text-right tabular-nums touch-manipulation hover:bg-muted',
            num === 0 && 'text-muted-foreground', refused && 'bg-red-50 text-red-800 font-semibold')}>
          {dash(num)}
        </button>
      </td>
    )
  }

  const total = (label, day, week, note) => (
    <tr className="border-b border-border bg-muted/40">
      <th scope="row" className={cn(NAME, 'py-2 text-sm font-bold bg-muted')}>{label}{note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}</th>
      {visibleDates.map(d => <td key={d} className={cn(COL, CELL, 'font-semibold')}>{dash(day(d))}</td>)}
      <td className={cn(CELL, 'font-bold')}>{fmt(week)}</td>
    </tr>
  )

  const heading = (label, says) => (
    <tr className="border-y border-border">
      <th scope="colgroup" colSpan={visibleDates.length + 2} className="p-0 text-left bg-background">
        <span className="sticky left-0 inline-block px-3 pt-4 pb-1.5 text-base font-bold">{label} <span className="text-sm font-normal text-muted-foreground">{says}</span></span>
      </th>
    </tr>
  )

  /** A row that is filled in elsewhere: a tap goes there. */
  const elsewhere = (label, day, week, open, extra) => (
    <tr className="border-b border-border/40">
      <th scope="row" className={cn(NAME, 'py-1 text-sm font-medium')}>{label}{extra}</th>
      {visibleDates.map(d => (
        <td key={d} className={cn(COL, 'p-0')}>
          {/* kit-ok: a cell of the grid */}
          <button type="button" onClick={() => open(d)} aria-label={label + ', ' + format(parseISO(d), 'EEEE') + ': ' + dash(day(d)) + '. Open it'}
            className="w-full min-h-[48px] px-2.5 text-sm text-right tabular-nums touch-manipulation hover:bg-muted">
            {dash(day(d))}
          </button>
        </td>
      ))}
      <td className={cn(CELL, 'font-semibold')}>{week}</td>
    </tr>
  )

  const noDay = weekUnassignedWages()
  const wagesDiffer = parseNum(detail?.wages_total) !== parseNum(detail?.wages_cash_total)
  const over = v => ({ short: 'text-red-700', over: 'text-amber-800', balanced: 'text-emerald-700' }[balanceWords(v).state])

  return (
    <CashReadOnly.Provider value={!canUse}>
      <div className="h-full overflow-auto bg-background">
        {!canUse && <ReadOnlyNotice what="the cash-up" className="mx-3 mt-1 mb-3 w-fit" />}
        {Object.entries(notSaved).filter(([, why]) => why).map(([date, why]) => (
          <Note key={date} tone="late" testid="cash-grid-not-saved" className="mx-3 mb-3 w-fit"><span role="alert">{format(parseISO(date), 'EEE d MMM')}: {why}</span></Note>
        ))}
        {!visibleDates.length ? <p className="px-4 py-6 text-sm text-muted-foreground">The venue is closed all week, so there is nothing to cash up. Opening days are set on Booking hours.</p> : (
          <table className="w-max border-collapse">
            <thead className="sticky top-0 z-20 bg-background shadow-[0_1px_0_hsl(var(--border))]">
              <tr>
                <td className={cn(NAME, 'z-30')} />
                {visibleDates.map(date => (
                  <th key={date} scope="col" className={cn(COL, 'p-0 align-top', date === todayStr() && 'bg-accent/60')}>
                    {/* kit-ok: the head of the grid's column, which opens its day */}
                    <button type="button" onClick={() => openDay(date)} data-day={date}
                      aria-label={'Open ' + format(parseISO(date), 'EEEE d MMMM')}
                      className="w-full px-1 py-2 flex flex-col items-center gap-1 text-center touch-manipulation hover:bg-muted">
                      <span className="text-sm font-bold inline-flex items-center">{format(parseISO(date), 'EEE d')}<ChevronRight className="w-3.5 h-3.5 ml-0.5 text-muted-foreground" /></span>
                      {saving[date] ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /> : <StatusBadge status={detail?.days?.[date]?.status ?? 'none'} />}
                      {(dayTotal(date, 'income') !== 0 || dayTotal(date, 'takings') !== 0) && balanceWords(variance(date)).state !== 'balanced' && (
                        <span className={cn('text-sm font-bold tabular-nums', over(variance(date)))} data-off={date}>{balanceWords(variance(date)).text}</span>
                      )}
                    </button>
                  </th>
                ))}
                <th scope="col" className="w-[112px] min-w-[112px] px-2.5 py-2 text-right text-sm font-bold align-top sticky right-0 bg-background border-l">The week</th>
              </tr>
            </thead>
            <tbody>
              {heading('Income', 'what the tills and apps say you sold')}
              {activeSources.map(s => (
                <tr key={s.id} className="border-b border-border/40">
                  <th scope="row" className={cn(NAME, 'py-1 text-sm font-medium')}>{s.name} <SourceTag source={s} /></th>
                  {visibleDates.map(date => figure({ date, cat: 'income', id: s.id, name: s.name }))}
                  <td className={cn(CELL, 'font-semibold')}>{dash(weekTotal('income', s.id))}</td>
                </tr>
              ))}
              {total('Total income', d => dayTotal(d, 'income'), weekDayTotal('income'))}
              {otherSources.length > 0 && total('Other money in', d => dayTotal(d, 'other'), weekDayTotal('other'), 'Counted, but not sales')}

              {activeSc.length > 0 && <>
                {heading('Service charges and tips')}
                {activeSc.map(s => (
                  <tr key={s.id} className="border-b border-border/40">
                    <th scope="row" className={cn(NAME, 'py-1 text-sm font-medium')}>
                      {s.name}
                      <ScEffectBadge effect={s.takings_effect} label="takings" colourClass="text-amber-800" />
                      <ScEffectBadge effect={s.income_effect} label="income" colourClass="text-emerald-700" />
                    </th>
                    {visibleDates.map(date => figure({ date, cat: 'sc', id: s.id, name: s.name }))}
                    <td className={cn(CELL, 'font-semibold')}>{dash(weekTotal('sc', s.id))}</td>
                  </tr>
                ))}
                {total('Total', d => dayTotal(d, 'sc'), weekDayTotal('sc'))}
              </>}

              {heading('Takings', 'what you counted')}
              {activeChannels.map(c => (
                <tr key={c.id} className="border-b border-border/40">
                  <th scope="row" className={cn(NAME, 'py-1 text-sm font-medium')}>{c.name}{c.counts_as_cash === false && <span className="text-xs font-normal text-muted-foreground"> (not cash)</span>}</th>
                  {visibleDates.map(date => figure({ date, cat: 'takings', id: c.id, name: c.name }))}
                  <td className={cn(CELL, 'font-semibold')}>{dash(weekTotal('takings', c.id))}</td>
                </tr>
              ))}
              {total('Total takings', d => dayTotal(d, 'takings'), weekDayTotal('takings'))}

              {heading('Paid out of the till', 'before the cash was counted')}
              {elsewhere('Petty cash', dayExpenses, fmt(weekExpenses()), openDay)}
              {weekCardExpenses() > 0 && elsewhere('Paid by card', dayCardExpenses, fmt(weekCardExpenses()), openDay, <span className="block text-xs font-normal text-muted-foreground">Not from the till, left out</span>)}
              {elsewhere('Wages in cash', dayWages, <>
                {detail?.wages_cash_total ? fmt(detail.wages_cash_total) : '—'}
                {noDay > 0.004 && <span className="block text-xs font-normal text-amber-800">{fmt(noDay)} has no day</span>}
              </>, openWages, wagesDiffer && (
                <span className="flex items-start gap-1 text-xs font-normal text-amber-800"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{fmt(parseNum(detail?.wages_total))} wages in all</span>
              ))}
              {noDay > 0.004 && (
                <tr><td /><td colSpan={visibleDates.length + 1} className="px-2.5 py-1 text-xs text-amber-800">{fmt(noDay)} of the wages has no Paid on day, so it counts in the week and in no day. Set the day in Wages.</td></tr>
              )}

              <tr className="border-y-2 border-foreground">
                <th scope="row" className={cn(NAME, 'py-3 text-base font-bold')}>Variance<span className="block text-xs font-normal text-muted-foreground">Short or over</span></th>
                {visibleDates.map(d => {
                  const v = variance(d)
                  const none = !v && !detail?.days?.[d]?.status && !overrides[d]
                  return <td key={d} className={cn(COL, CELL, 'font-bold', !none && over(v))} data-variance={d}>{none ? '—' : balanceWords(v).text}</td>
                })}
                <td className={cn(CELL, 'font-bold', over(weekVariance()))}>{balanceWords(weekVariance()).text}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </CashReadOnly.Provider>
  )
}
