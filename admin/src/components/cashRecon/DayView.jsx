// src/components/cashRecon/DayView.jsx
//
// One day's cash-up: what the tills say was sold, what was counted, what was
// paid out of the till, and beside them whether it balances. It saves as it is
// typed (0.8 s after a box is left) and is sent in at the end.
//
// Used by the cash-up page, the phone's Cash-up and the form sheet Pepper and
// Home open. Those two draw their own header: hideHeader, and onStateChange
// hands them the status and what to press.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ArrowLeft, Loader2, Lock, Send } from 'lucide-react'
import { DAY_SUBMITTED, cashDay, reconSetup } from '@shared/cashRecon.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Ask, Btn, ErrorNote, Note, PageHeader, Section } from '@/components/kit'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { FilledMark, filledClass, useFormFill } from '@/components/forms/fill'
import { GloriaFoodOrdersButton } from '@/components/cashRecon/GloriaFood'
import { DeliveryAppsDayNote, DeliveryAppsOrdersButton } from '@/components/cashRecon/DeliveryApps'
import { RetrieveButton } from '@/components/cashRecon/Retrieve'
import { AmountInput, CashReadOnly, NoteButton, SaveIndicator, StatusBadge, fmt, getMonday, parseNum } from './parts'
import { balanceWords, daySentence } from './cashWords'

const intoView = el => el?.scrollIntoView({ block: 'nearest' })
import { DAY_SUBMITTED_YOURS, saveFailedWords } from './submitWords'
import { ExpensesSection } from './Expenses'

/** Net and VAT of an income figure, by its source's rate. */
function vatOf(source, amount) {
  const rate = parseNum(source.vat_rate) / 100
  if (!rate) return { net: amount, vat: 0 }
  return source.vat_inclusive
    ? { net: amount / (1 + rate), vat: amount - amount / (1 + rate) }
    : { net: amount, vat: amount * rate }
}
const twoPlaces = n => Math.round(n * 100) / 100

export function DayView({ venueId, date, onBack, hideHeader, onStateChange }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canUse, canManage, isOwnerOrAdmin } = usePermission('cash_recon')
  // Opening a day again also stays owner / admin on the API.
  const canUnsubmit = canManage && isOwnerOrAdmin

  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveErr, setSaveErr] = useState(false) // or why the last save was refused, saveFailedWords()
  const leave = useLeaveQuestion()
  const saveTimerRef = useRef(null)
  const waiting = useRef(null)                      // { date, data }: typed and not sent to be saved yet
  const onItsWay = useRef(Promise.resolve(true))    // the save on its way, so the next follows it

  const { data: config, isLoading: configLoading, error: configError } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled: !!venueId,
  })
  const { data: daily, isLoading: dailyLoading, error: dailyError } = useQuery({
    queryKey: ['cash-recon-daily', venueId, date],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/daily/${date}`),
    enabled: !!venueId && !!date,
    // Never the copy from the last time the day was open: the form fills from
    // it and saves every box, so figures saved since would be wiped.
    gcTime: 0,
  })
  // Cash wages paid out of the till on this day (same query as the week grid).
  const weekOfDay = date ? getMonday(parseISO(date)) : null
  const { data: weekDetail } = useQuery({
    queryKey: ['cash-recon-week-detail', venueId, weekOfDay],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week-detail/${weekOfDay}`),
    enabled: !!venueId && !!weekOfDay,
    staleTime: 0,
  })
  const wagesPaidToday = parseNum(weekDetail?.wages_cash_by_date?.[date] ?? 0)
  // The week's wage entries, to list who was paid today and flag cash paid
  // with no Paid on day (that only counts in the week's variance).
  const { data: weekWages } = useQuery({
    queryKey: ['cash-recon-wages', venueId, weekOfDay],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/wages/${weekOfDay}`),
    enabled: !!venueId && !!weekOfDay,
  })
  const wageEntries = weekWages?.entries ?? []
  const paidTodayEntries = wageEntries.filter(e => e.paid_date === date && parseNum(e.cash_amount) > 0)
  const paidNoDay = wageEntries.filter(e => !e.paid_date && parseNum(e.cash_amount) > 0).reduce((s, e) => s + parseNum(e.cash_amount), 0)

  // What is on the screen, filled from the day when it is read:
  // { income | sc | takings: { id: '12.50' } } and their notes.
  const [values, setValues] = useState({ income: {}, sc: {}, takings: {} })
  const [notes, setNotes] = useState({ income: {}, sc: {}, takings: {} })
  const [expenses, setExpenses] = useState([])
  useEffect(() => {
    if (!daily) return
    // A nought is an empty box: the day keeps one for every line once it is saved.
    const pick = (rows, key, col) => Object.fromEntries((rows ?? []).map(r => [r[key], (col === 'notes' || parseNum(r[col])) ? r[col] ?? '' : '']))
    setValues({
      income: pick(daily.income_entries, 'source_id', 'gross_amount'),
      sc: pick(daily.sc_entries, 'source_id', 'amount'),
      takings: pick(daily.takings_entries, 'channel_id', 'amount'),
    })
    setNotes({
      income: pick(daily.income_entries, 'source_id', 'notes'),
      sc: pick(daily.sc_entries, 'source_id', 'notes'),
      takings: pick(daily.takings_entries, 'channel_id', 'notes'),
    })
    setExpenses(daily.expenses ?? [])
  }, [daily])

  const setup = useMemo(() => reconSetup(config), [config])
  const active = useMemo(() => ({
    income: (config?.income_sources ?? []).filter(s => s.is_active),
    sc: (config?.sc_sources ?? []).filter(s => s.is_active),
    takings: (config?.payment_channels ?? []).filter(s => s.is_active),
  }), [config])

  // Pepper's amounts in a form sheet it filled (open_form's cash_up values,
  // components/forms/fill.jsx): shown in their boxes and marked, but kept out
  // of every save and of the figures until the person presses OK (or types
  // over one), so a Send in never sends an amount nobody checked.
  const fill = useFormFill()
  const [saveSoon, setSaveSoon] = useState(0)
  const pepperKey = (kind, id) => 'amounts:' + kind + ':' + id
  const pepperAmount = (kind, id) => {
    if (!fill || !canUse || daily?.status === 'submitted') return null
    const a = (fill.values?.amounts ?? []).find(x => x.kind === kind && x.id === id)
    return a && fill.filled(pepperKey(kind, id)) ? a : null
  }
  const setValue = (kind, id, v) => { setSaved(false); setValues(p => ({ ...p, [kind]: { ...p[kind], [id]: v } })) }
  const setNote = (kind, id, v) => setNotes(p => ({ ...p, [kind]: { ...p[kind], [id]: v } }))
  function acceptAmount(kind, id) {
    const a = pepperAmount(kind, id)
    if (!a) return
    setValue(kind, id, String(a.amount))
    if (a.notes && !notes[kind][id]) setNote(kind, id, a.notes)
    setSaveSoon(n => n + 1)
  }
  // An accepted amount and a note are saved once their state is in (the payload reads it).
  useEffect(() => {
    if (saveSoon) triggerSave()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveSoon])

  // The day's figures, by the same rule as the week grid (shared/cashRecon.js):
  // income leaves out what isn't counted and what isn't sales (other money in,
  // still expected in the till), the service charge adjustment applies each
  // source's effect on Takings and Income, only expenses paid from the till
  // count, and expenses and wages paid today come out of the till before the
  // cash is counted, so they are added back. Positive = over, negative = short.
  const figures = useMemo(() => cashDay(setup, {
    amount: (kind, id) => parseNum(values[kind]?.[id] ?? 0),
    expenses: expenses.filter(e => !e.paid_by_card).reduce((sum, e) => sum + parseNum(e.amount ?? 0), 0),
    wagesPaid: wagesPaidToday,
  }), [setup, values, expenses, wagesPaidToday])
  const hasOther = setup.other.length > 0
  const [kept, setKept] = useState(false)
  const started = !!daily?.status || kept || figures.variance !== 0 || figures.expected !== 0

  function buildPayload() {
    return {
      income: active.income.map(s => {
        const gross = parseNum(values.income[s.id] ?? 0)
        const { net, vat } = vatOf(s, gross)
        return { source_id: s.id, gross_amount: gross, vat_amount: twoPlaces(vat), net_amount: twoPlaces(net), notes: notes.income[s.id] ?? '' }
      }),
      sc: active.sc.map(s => ({ source_id: s.id, amount: parseNum(values.sc[s.id] ?? 0), notes: notes.sc[s.id] ?? '' })),
      takings: active.takings.map(c => ({ channel_id: c.id, amount: parseNum(values.takings[c.id] ?? 0), notes: notes.takings[c.id] ?? '' })),
      // Without their items, which save by themselves: this day's copy may be older.
      expenses: expenses.map(({ items, ...e }) => e),
    }
  }

  // Saves 0.8 s after a box is left, what it held then: built now, so a day
  // changed meanwhile never saves its figures into the one before.
  function triggerSave() {
    waiting.current = { date, data: buildPayload() }
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(saveNow, 800)
  }
  // Saves what waits, after any save on its way; true once nothing is left to
  // save. The week, a fill from another till and leaving the day all call it
  // first: a save that landed after them wrote old figures over new ones.
  function saveNow() {
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = null
    onItsWay.current = onItsWay.current.then(async () => {
      if (!waiting.current) return true
      const { date: day, data } = waiting.current
      waiting.current = null
      setSaving(true); setSaved(false); setSaveErr(false)
      try {
        await api.put(`/venues/${venueId}/cash-recon/daily/${day}`, data)
        weekChanged()
        setSaved(true); setKept(true)
        return true
      } catch (e) {
        setSaveErr(saveFailedWords(e))
        // Sent in meanwhile: read the day again, so the form shows the saved
        // figures and locks. Any other time what was typed stays, marked.
        if (e?.status === 422) qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, day] })
        return false
      } finally {
        setSaving(false)
      }
    })
    return onItsWay.current
  }
  const weekChanged = () => {
    qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
    qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId] })
  }
  // Left by the menu or a link: what waits is saved at once.
  const lastSave = useRef(saveNow)
  lastSave.current = saveNow
  useEffect(() => () => { if (waiting.current) lastSave.current() }, [])

  const submitMutation = useMutation({
    mutationFn: async action => {
      clearTimeout(saveTimerRef.current) // the save below takes its place
      saveTimerRef.current = null
      // Only save first when sending in: a day that is sent in can't be saved.
      // Refused, the figures are on the screen and nowhere else: leaving asks.
      if (action === 'submit') {
        waiting.current = null
        const data = buildPayload()
        await onItsWay.current
        try { await api.put(`/venues/${venueId}/cash-recon/daily/${date}`, data) } catch (e) { setSaveErr(saveFailedWords(e)); throw e }
      }
      return api.post(`/venues/${venueId}/cash-recon/daily/${date}/${action}`)
    },
    onSuccess: () => {
      setSaveErr(false)
      qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
      weekChanged()
    },
  })

  // A day saved since it was opened has a report, though it was read without one.
  const currentStatus = daily?.status ?? (kept ? 'draft' : 'none')
  // The API refuses changes to a day that is sent in: its boxes are read-only,
  // with a line saying why and what to do.
  const isSubmitted = currentStatus === 'submitted'
  // What the last save refused is on the screen and nowhere else.
  useUnsavedWork(!!saveErr && !isSubmitted)
  // A venue that sends in once a week (migration 259): the day is saved, and
  // sent in with its week (the week, the phone's Cash-up list, Pepper).
  const weekly = config?.venue_settings?.submit_mode === 'weekly'
  // Sending in saves the form first, so it waits until the day has loaded: one
  // before then would save an empty day over the real figures. (The form is
  // filled from the day in an effect above, which runs before the one that
  // tells the host, so Send in never shows ahead of the figures.)
  const ready = config !== undefined && daily !== undefined
  const refused = submitMutation.error
  // Petty cash typed and not added would be lost with the day locked.
  const [typing, setTyping] = useState(false)
  const [holds, setHolds] = useState(false)
  useEffect(() => { if (!typing) setHolds(false) }, [typing])
  // Only an owner or admin can open a day again, so one that doesn't balance asks.
  const [asking, setAsking] = useState(false)
  const off = balanceWords(figures.variance)
  const sentAt = useRef(0)
  const send = () => { setAsking(false); sentAt.current = Date.now(); submitMutation.mutate('submit') }
  const sendIn = () => { if (typing) setHolds(true); else if (off.state === 'balanced') send(); else setAsking(true) }
  // Open it again takes Send in's place: the second tap of a double tap doesn't press it.
  const openAgain = () => { if (Date.now() - sentAt.current > 700) submitMutation.mutate('unsubmit') }
  const toWeek = async () => { if (await saveNow()) leave(onBack) }
  // Before a fill: what a save refused goes too.
  const settle = () => { if (saveErr) waiting.current = { date, data: buildPayload() }; return saveNow() }

  useEffect(() => {
    onStateChange?.({
      status: currentStatus, ready, saving, saved, saveErr, isSubmitted, weekly,
      canSubmit: canUse && ready && !weekly,
      canUnsubmit,
      submitPending: submitMutation.isPending,
      submit: sendIn,
      unsubmit: openAgain,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStatus, ready, saving, saved, saveErr, isSubmitted, weekly, canUse, canUnsubmit, submitMutation.isPending, typing, onStateChange])

  if (configError || dailyError) return <div className="p-6"><ErrorNote error={configError || dailyError} /></div>
  if (configLoading || dailyLoading || !ready) {
    return <div className="flex items-center justify-center h-full"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  }

  /** A figure: its name and what it is, its note, and its box with Pepper's amount in it while that waits for OK. */
  function row(kind, item, extra) {
    const p = pepperAmount(kind, item.id)
    const k = pepperKey(kind, item.id)
    return (
      <div key={item.id} className="flex flex-wrap items-center gap-x-2 gap-y-1" data-figure-row={kind + ':' + item.id}>
        <div className="flex-1 min-w-[8rem]">
          <p className="text-base font-medium leading-snug">{item.name}</p>
          {item.tooltip && <p className="text-sm text-muted-foreground">{item.tooltip}</p>}
          {extra}
        </div>
        <NoteButton label={item.name} value={notes[kind][item.id] ?? ''} onSave={v => { setNote(kind, item.id, v); setSaveSoon(n => n + 1) }} />
        <div className="w-32 shrink-0">
          <AmountInput label={item.name} notSaved={!!saveErr} value={p ? String(p.amount) : String(values[kind][item.id] ?? '')}
            onChange={v => { if (p) fill.clear(k); setValue(kind, item.id, v) }}
            onBlur={triggerSave} className={filledClass(fill, k, !!p)} />
          <FilledMark fill={fill} k={k} has={!!p} className="mt-1 flex-wrap" onAccept={() => acceptAmount(kind, item.id)} />
        </div>
      </div>
    )
  }
  const foot = (label, amount, note, key) => (
    <div key={label} className="flex items-baseline justify-between gap-3 pt-3 border-t font-semibold" data-figure={key}>
      <span>{label}{note && <span className="block text-sm font-normal text-muted-foreground">{note}</span>}</span>
      <span className="tabular-nums text-base">{fmt(amount)}</span>
    </div>
  )
  const setIn = where => <p className="text-sm text-muted-foreground">Nothing to fill in here yet. {canManage ? 'Add ' + where + ' in the cash-up\'s settings.' : 'Someone who manages the cash-up adds ' + where + '.'}</p>

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {!hideHeader && (
        <PageHeader title={format(parseISO(date), 'EEEE d MMMM')} says={<span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1"><StatusBadge status={currentStatus} />{daySentence(figures, { started })}<SaveIndicator saving={saving} saved={saved} error={saveErr} /></span>}>
          <Btn onClick={toWeek}><ArrowLeft className="w-4 h-4" /> The week</Btn>
          <GloriaFoodOrdersButton venueId={venueId} date={date} />
          <DeliveryAppsOrdersButton venueId={venueId} date={date} />
          {!isSubmitted && <RetrieveButton venueId={venueId} dates={[date]} before={settle} />}
          {canUse && !isSubmitted && weekly && <span className="text-sm text-muted-foreground max-w-[14rem]" data-testid="cash-day-weekly-note">Saved as you go. The whole week is sent in from the week.</span>}
          {canUse && !isSubmitted && !weekly && (
            <Btn kind="main" busy={submitMutation.isPending} onClick={sendIn} data-testid="cash-day-submit"><Send className="w-4 h-4" /> Send in the day</Btn>
          )}
          {canUnsubmit && isSubmitted && <Btn busy={submitMutation.isPending} onClick={openAgain} data-testid="cash-day-unsubmit">Open it again</Btn>}
        </PageHeader>
      )}

      <CashReadOnly.Provider value={!canUse || isSubmitted}>
        <div className={cn('flex-1 overflow-y-auto pb-16', hideHeader ? 'p-4' : 'px-4 sm:px-6 pt-2')}>
          <div className="space-y-3 mb-4 empty:hidden">
            {!canUse && <ReadOnlyNotice what="this day" />}
            {refused && <Note tone="late" testid="cash-day-refused"><span role="alert">{refused.body?.error || 'It wasn\'t sent. Check the connection and try again.'}</span></Note>}
            {asking && !isSubmitted && (
              <Ask title={'This day is ' + off.text + '. Send it in?'} text="Once it is sent in, only an owner or admin can open it again. A note on a figure says why." yes="Yes, send it in" no="Go on with it" danger={false} testid="cash-day-ask"
                busy={submitMutation.isPending} onYes={send} onNo={() => setAsking(false)} />
            )}
            {holds && <Note testid="cash-day-holds"><span role="alert" ref={intoView} className="block scroll-my-6">Petty cash is typed and not added yet. Tap Add it, or Cancel, then send in the day.</span></Note>}
            {canUse && isSubmitted && (
              <Note tone="info" testid="cash-day-locked"><span className="flex items-center gap-2"><Lock className="w-4 h-4 shrink-0" />{canUnsubmit ? DAY_SUBMITTED_YOURS : DAY_SUBMITTED}</span></Note>
            )}
            <DeliveryAppsDayNote venueId={venueId} date={date} sentIn={isSubmitted} />
            {(fill?.values?.amounts ?? []).some(a => pepperAmount(a.kind, a.id)) && (
              <Note tone="info" testid="pepper-cash-note">Pepper&apos;s amounts are marked. They aren&apos;t in the totals or saved until you press OK beside each one, or type over it.</Note>
            )}
            {hideHeader && (
              <div className="flex flex-wrap justify-end gap-2 empty:hidden">
                <GloriaFoodOrdersButton venueId={venueId} date={date} />
                {!isSubmitted && <RetrieveButton venueId={venueId} dates={[date]} before={settle} />}
              </div>
            )}
          </div>

          <div className={cn('grid gap-4 items-start', !hideHeader && 'min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]')}>
            <div className="space-y-4 min-w-0 max-w-3xl">
              <Section title="Income" hint="What the tills and apps say you sold.">
                {!active.income.length && setIn('where your sales come from')}
                {active.income.map(s => {
                  const amount = parseNum(values.income[s.id])
                  const { net, vat } = vatOf(s, amount)
                  return row('income', s, <>
                    {s.exclude_from_recon && <p className="text-sm text-muted-foreground">Not counted: only written down</p>}
                    {setup.other.includes(s) && <p className="text-sm text-muted-foreground">Not sales: counted as other money in</p>}
                    {vat > 0 && <p className="text-sm text-muted-foreground tabular-nums">{s.vat_inclusive ? `VAT ${fmt(vat)} of it, ${fmt(net)} without` : `VAT ${fmt(vat)} on top, ${fmt(net + vat)} with it`}</p>}
                  </>)
                })}
                {active.income.length > 0 && foot('Total income', figures.income, active.income.some(s => s.exclude_from_recon) && 'Without what isn\'t counted')}
                {hasOther && foot('Other money in', figures.other_in, 'Counted, but not sales', 'other-in')}
              </Section>

              {active.sc.length > 0 && (
                <Section title="Service charges and tips">
                  {active.sc.map(s => row('sc', s))}
                  {foot('Total', figures.service_charges)}
                </Section>
              )}

              <Section title="Takings" hint="What you counted: the cash, and the totals of the card machines.">
                {!active.takings.length && setIn('the ways people pay')}
                {active.takings.map(c => row('takings', c, c.counts_as_cash === false && <p className="text-sm text-muted-foreground">Not cash</p>))}
                {active.takings.length > 0 && foot('Total takings', figures.takings)}
              </Section>

              {/* An expense saves by itself, and its day with it: the week reads it again. */}
              <ExpensesSection venueId={venueId} date={date} expenses={expenses} setExpenses={setExpenses} onTyping={setTyping} config={config} receiptsOnly={canUse && isSubmitted}
                onSaved={() => { qc.invalidateQueries({ queryKey: ['cash-recon-week'] }); qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekOfDay] }) }} />

              {/* Read here and changed on the wages page (cash_wage_entries.paid_date). */}
              <Section title="Wages paid from the till" hint="Entered on the week's wages; each counts on the day it was paid.">
                {!paidTodayEntries.length ? <p className="text-sm text-muted-foreground">Nobody was paid in cash on this day.</p>
                  : paidTodayEntries.map(e => <p key={e.id} className="flex justify-between gap-3 text-base"><span>{e.name}</span><span className="tabular-nums">{fmt(parseNum(e.cash_amount))}</span></p>)}
                {paidTodayEntries.length > 1 && foot('Total', wagesPaidToday)}
                {paidNoDay > 0 && <Note tone="due">{fmt(paidNoDay)} of this week&apos;s cash wages has no Paid on day, so it counts in the week and in no day. Set the day in the week&apos;s wages.</Note>}
              </Section>
            </div>

            <Balance figures={figures} hasOther={hasOther} started={started} sticky={!hideHeader} />
          </div>
        </div>
      </CashReadOnly.Provider>
    </div>
  )
}

/** Does it balance: what should be there, what is, and the difference in words. */
function Balance({ figures: f, hasOther, started, sticky }) {
  const b = balanceWords(f.variance)
  const line = (label, amount, show = true) => show && (
    <p className="flex justify-between gap-3"><span>{label}</span><span className="tabular-nums">{fmt(amount)}</span></p>
  )
  const sum = (label, amount) => <p className="flex justify-between gap-3 border-t pt-2 font-semibold"><span>{label}</span><span className="tabular-nums">{fmt(amount)}</span></p>
  return (
    <aside className={cn('max-w-3xl', sticky && 'min-[1000px]:sticky min-[1000px]:top-0')}>
      <Section title="Does it balance?" testid="cash-balance">
        <div className="text-base space-y-2">
          {line('Income', f.income)}
          {line('Other money in', f.other_in, hasOther)}
          {line('Service charges and tips', f.sc_adjustment, f.sc_adjustment !== 0)}
          {sum('Should be there', f.expected)}
        </div>
        <div className="text-base space-y-2">
          {line('Takings', f.takings)}
          {line('Petty cash', f.expenses, f.expenses !== 0)}
          {line('Wages from the till', f.wages_paid, f.wages_paid !== 0)}
          {sum('Accounted for', f.counted)}
        </div>
        <Note tone={!started ? 'info' : b.state === 'balanced' ? 'done' : b.state === 'short' ? 'late' : 'due'}>
          <span role="status" className="text-lg font-bold" data-balance={b.state}>{started ? b.text : 'Nothing is entered yet'}</span>
          {started && b.state !== 'balanced' && <span className="block text-sm">Variance {f.variance > 0 ? '+' : ''}{fmt(f.variance)}. Check the figures, or tap the speech bubble beside one to say why.</span>}
        </Note>
      </Section>
    </aside>
  )
}
