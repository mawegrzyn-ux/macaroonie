// src/components/forecast/ForecastWeek.jsx
//
// The Forecast page's Week tab (docs/FORECAST.md 8.2, steps F2 and F3): one
// venue's week as a grid, the seven days and the week across, and down the side:
//   Pepper     Pepper's figures, the week's latest run (F3): the channels the
//              person can see; tapping one, or the day's name, opens the
//              day's detail (PepperDay.jsx)
//   Yours      the manager's figures: inputs on days that haven't started,
//              for Use; a total, or one row per channel (Total / By channel,
//              3.3); someone who can't see every channel of the venue types
//              by channel only
//   Last year  the matched day: the same weekday 364 days back, or the same
//              holiday last year (its date under the figure)
//   Actual     the sales so far today, "Waiting" where a day isn't final,
//              blank ahead
// At Per part of the day each part (and the Rest of the day) is a block of
// those rows, then the day's total; at Weekly one figure sits in the Week
// column. GET and PUT /api/forecast/venues/:venueId/weeks/:weekStart.
// Under the grid's header: when Pepper made the figures (overnight or by
// whom), how good they are, a failed overnight run, Make Pepper's figures
// (Use, this week to 8 weeks ahead: POST .../weeks/:weekStart/propose) and
// Take Pepper's figures (Use): Pepper's figures into the draft for every
// place not started, in the form on screen (totals or by channel); it saves
// nothing.
// Under each day's name (outstanding 219, dayHead.jsx): the holiday, Closed,
// Today or Started, then the day's weather from Local info and one mark for
// its Local info entries (both only with Local info View, through Local
// info's own route), and on days not over the bookings pace from Pepper's
// latest run. The footnote's legend says it all in words; the head's button
// label says the day's own. A week Pepper has no figures for says why in
// what is true for that week and person (outstanding 235, missingWords()).
// Under the grid (step F5, PepperNotes.jsx): Pepper's notes on the week with
// Ask Pepper, and Ask Pepper about my forecast, which sends the draft as the
// PUT would; its verdicts show in a row under the days ("Pepper says"), and
// Use Pepper's figure puts Pepper's figure for that day into the draft only.
//
// The draft lives in a module-level cache keyed by venue and week, so it
// survives a re-render and a tab change; the page asks before leaving a week
// with one (hasDraft(), dropDraft()). A save sends every figure the person
// can see (rule 13): the server keeps the channels they can't see. Which form
// a day is saved in: the one on screen, where a figure was typed; otherwise
// what it has (a total stays a total until a channel figure is typed for the
// day, and the other way round).

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Save, RotateCcw, Settings as SettingsIcon, Sparkles, ArrowDownToLine } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Segmented, ErrorNote } from '@/components/staff/shared'
import { moneyWords, placeKey, cellKey, partKey, REST_PART, FORECAST_LEVELS } from '@shared/channelSales.js'
import { PepperDay } from './PepperDay'
import { PepperNotes, PepperReview, verdictsByDay, reviewChannels, VERDICT_CLS } from './PepperNotes'
import { useWeekLocal, HeadWeather, LocalMark, PaceChip, paceOf, headWords, missingWords } from './dayHead'
import { keptWork } from '@/components/layout/leaveGuard'

// ── The draft cache ─────────────────────────────────────────

/** `${venueId}|${week}` -> { values: { [cellKey]: typed text } } */
const drafts = new Map()
// Another restaurant or signing out loses them (components/layout/leaveGuard.jsx).
keptWork(() => (drafts.size ? 'The sales forecast' : null))
/** `${venueId}|${week}` -> 'all' | 'channels': the form picked, kept after a save. */
const modes = new Map()
const draftKey = (venueId, week) => venueId + '|' + week
export const hasDraft = (venueId, week) => drafts.has(draftKey(venueId, week))
export const dropDraft = (venueId, week) => { drafts.delete(draftKey(venueId, week)) }

// ── Figures ─────────────────────────────────────────────────

/** Pence as the input shows them: whole pounds, or pounds and pence when not whole. */
const poundsText = p => (p == null || !Number.isFinite(p) ? '' : p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2))
/** Typed text as pence: '' -> null, a bad figure -> NaN. */
function parsePence(text) {
  const t = String(text ?? '').replace(/[,\s]/g, '').replace(/^[^\d.]+/, '')
  if (t === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN
  return Math.round(Number(t) * 100)
}
const sum = list => {
  const real = list.filter(v => v != null && Number.isFinite(v))
  return real.length ? real.reduce((a, b) => a + b, 0) : null
}

const LEVEL_WORDS = { day: 'by day', part: 'by part of the day', week: 'for the whole week' }

export function ForecastWeek({ venueId, week, canUse, canManage, saveRef, onTab }) {
  const api = useApi()
  const qc = useQueryClient()
  const queryKey = ['forecast-week', venueId, week]
  const q = useQuery({
    queryKey,
    queryFn: () => api.get(`/forecast/venues/${venueId}/weeks/${week}`),
    enabled: !!venueId && !!week,
    staleTime: 30_000,
  })
  const data = q.data
  // The week's Local info under the day names (Local info View only).
  const local = useWeekLocal(venueId, week)
  const key = draftKey(venueId, week)
  const [draft, setDraftState] = useState(() => drafts.get(key) || null)
  const [picked, setPicked] = useState(() => modes.get(key) || null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [detail, setDetail] = useState(null)
  const [proposing, setProposing] = useState(false)
  const [pepperNote, setPepperNote] = useState(null)
  // Pepper's words (F5): a press of Ask Pepper or Ask Pepper about my forecast, and its error.
  const [asking, setAsking] = useState(null)
  const [askError, setAskError] = useState({})
  useEffect(() => {
    setDraftState(drafts.get(key) || null); setPicked(modes.get(key) || null); setError(null); setNotice(null)
    setDetail(null); setPepperNote(null); setAsking(null); setAskError({})
  }, [key])

  const setDraft = next => {
    if (next) drafts.set(key, next)
    else drafts.delete(key)
    setDraftState(next)
  }

  const model = useMemo(() => (data ? weekModel(data) : null), [data])

  // The form on screen: Total for someone who sees every channel unless the
  // days to come are by channel; By channel for everyone else.
  const startMode = useMemo(() => {
    if (!model || !data.sees_every) return 'channels'
    const open = model.places.filter(p => model.editablePlace(p))
    const stored = data.cells.filter(c => open.some(p => placeKey(p) === placeKey(c)))
    return stored.length && !stored.some(c => c.channel === 'all') ? 'channels' : 'all'
  }, [model, data])
  const mode = data?.sees_every ? (picked || startMode) : 'channels'
  const values = draft?.values || {}

  const typed = k => Object.prototype.hasOwnProperty.call(values, k)
  const stored = k => model?.byKey.get(k)
  const raw = k => (typed(k) ? values[k] : poundsText(stored(k)?.amount_pence))
  const allKeyOf = p => cellKey({ ...p, channel: 'all' })
  const channelKeysOf = p => (data?.channels || []).map(c => cellKey({ ...p, channel: c.key }))

  /** The form a place is saved in, as 8.2 and the header say. */
  function formOf(p) {
    if (!data.sees_every) return 'channels'
    const tAll = typed(allKeyOf(p))
    const chKeys = channelKeysOf(p)
    const tCh = chKeys.some(typed)
    const sAll = !!stored(allKeyOf(p))
    const sCh = chKeys.some(k => stored(k))
    if (mode === 'all') return tAll || sAll || !(tCh || sCh) ? 'all' : 'channels'
    return tCh || sCh || !(tAll || sAll) ? 'channels' : 'all'
  }

  /** The place's figure as this person sees it (pence or null; NaN when something typed is not a figure). */
  function placeTotal(p) {
    if (model.kept(p)) return null
    if (!model.editablePlace(p)) return model.storedSum(p)
    if (formOf(p) === 'all') return parsePence(raw(allKeyOf(p)))
    const each = channelKeysOf(p).map(k => parsePence(raw(k)))
    if (each.some(v => Number.isNaN(v))) return NaN
    return sum(each)
  }

  const bad = useMemo(() => Object.entries(values).filter(([, v]) => Number.isNaN(parsePence(v))).map(([k]) => k), [values])

  function type(k, text) {
    setNotice(null)
    setDraft({ values: { ...values, [k]: text } })
  }
  function switchMode(next) {
    modes.set(key, next)
    setPicked(next)
  }
  function discard() {
    setDraft(null)
    setError(null)
    setNotice(null)
  }

  /** The week's cells as the PUT takes them (8.1): every figure the person can see. */
  function cellsToSend() {
    const out = []
    for (const p of model.places) {
      if (!model.editablePlace(p) || model.kept(p)) {
        for (const c of model.storedAt(p)) out.push(c)
        continue
      }
      const keys = formOf(p) === 'all' ? [allKeyOf(p)] : channelKeysOf(p)
      for (const k of keys) {
        const s = stored(k)
        const text = raw(k)
        if (text === '') continue
        // Unchanged text keeps the stored pence exactly.
        const pence = s && text === poundsText(s.amount_pence) ? s.amount_pence : parsePence(text)
        out.push({ span: p.span, day: p.day, part_id: p.part_id, channel: k.split('|').pop(), amount_pence: pence })
      }
    }
    return out
  }

  async function save() {
    if (!model || bad.length) return false
    setSaving(true)
    setError(null)
    try {
      const body = { last_save_id: data.last_save?.id ?? null, cells: cellsToSend() }
      const next = await api.put(`/forecast/venues/${venueId}/weeks/${week}`, body)
      qc.setQueryData(queryKey, next)
      qc.invalidateQueries({ queryKey: ['forecast-sales'] })
      setDraft(null)
      setNotice('Saved')
      return true
    } catch (e) {
      if (e?.body?.code === 'stale' || e?.body?.code === 'level') {
        setDraft(null)
        await qc.invalidateQueries({ queryKey })
      }
      setError(e)
      return false
    } finally {
      setSaving(false)
    }
  }
  if (saveRef) saveRef.current = save

  /** Pepper's figure for a place as this person sees it: { all, channels } or null. */
  function pepperPlace(p) {
    const pd = data?.pepper?.days || {}
    if (p.span === 'week') {
      const xs = data.days.map(d => pd[d])
      if (xs.some(x => !x || x.figure == null)) return null
      const channels = {}
      for (const x of xs) for (const [ch, v] of Object.entries(x.channels || {})) channels[ch] = (channels[ch] || 0) + v
      return { all: xs.reduce((a, x) => a + x.figure, 0), channels }
    }
    const x = pd[p.day]
    if (!x || x.figure == null) return null
    if (p.span === 'day' || x.closed) {
      return { all: p.span === 'day' ? x.figure : 0, channels: x.closed && p.span !== 'day' ? {} : x.channels || {} }
    }
    const k = p.part_id || REST_PART.key
    if (!x.parts || !Object.values(x.parts).some(byPart => byPart && k in byPart)) return null
    const channels = Object.fromEntries(Object.entries(x.parts).map(([ch, byPart]) => [ch, byPart?.[k] || 0]))
    return { all: Object.values(channels).reduce((a, b) => a + b, 0), channels }
  }

  async function propose() {
    setProposing(true)
    setPepperNote(null)
    try {
      const res = await api.post(`/forecast/venues/${venueId}/weeks/${week}/propose`, {})
      qc.setQueryData(queryKey, res.week)
      setPepperNote(res.made ? { ok: true, text: "Pepper's figures are made" } : { ok: false, text: res.reason })
    } catch (e) {
      setPepperNote({ ok: false, error: e })
    } finally {
      setProposing(false)
    }
  }

  /** Pepper's figures into the draft for the places `only` picks (every one by default), not started, in the form on screen. */
  function fillFromPepper(only = () => true) {
    const next = { ...values }
    let took = 0, missing = 0
    for (const p of model.places) {
      if (!only(p) || !model.editablePlace(p) || model.kept(p)) continue
      if (p.part_id && model.partById.get(p.part_id)?.archived) continue
      const f = pepperPlace(p)
      if (!f) { missing++; continue }
      if (data.sees_every && mode === 'all') {
        next[allKeyOf(p)] = poundsText(f.all)
        for (const k of channelKeysOf(p)) delete next[k]
      } else {
        for (const c of data.channels) next[cellKey({ ...p, channel: c.key })] = poundsText(f.channels[c.key] || 0)
        delete next[allKeyOf(p)]
      }
      took++
    }
    setNotice(null)
    if (took) setDraft({ values: next })
    return { took, missing }
  }

  /** Pepper's figures into the draft, every place not started, in the form on screen. Saves nothing. */
  function takePepper() {
    const { took, missing } = fillFromPepper()
    const what = data.level === 'part' ? 'parts of days' : data.level === 'week' ? 'weeks' : 'days'
    // With no parts of the day the runs have none either: making them again
    // can't help, adding parts can (outstanding 235).
    const noParts = !data.parts.some(pt => !pt.archived)
    setPepperNote(took
      ? { ok: true, text: `Pepper's figures are in your draft: check them, then Save.${missing ? ` Pepper had none for ${missing} of the ${what} still to come.` : ''}` }
      : { ok: false, text: data.level === 'part' && missing
        ? (noParts
          ? `This venue has no parts of the day yet: ${canManage ? 'add them' : 'someone with Manage can add them'} on Settings, and Pepper's next figures are split by them.`
          : "Pepper's figures for this week aren't split into parts of the day: make them again first.")
        : 'Pepper has no figures for the days still to come.' })
  }

  /** Use Pepper's figure (a review's day, or the week at Weekly): the draft only. */
  function takePepperFor(day, span) {
    fillFromPepper(p => (span === 'week' ? p.span === 'week' : p.span !== 'week' && p.day === day))
  }

  /** Ask Pepper (the notes) or Ask Pepper about my forecast (the draft's figures). */
  async function ask(what) {
    if (what === 'review' && bad.length) {
      setAskError(x => ({ ...x, review: { message: 'Pepper reads your figures as typed: type whole pounds, like 1250, in the figures marked red, then ask again.' } }))
      return
    }
    setAsking(what)
    setAskError(e => ({ ...e, [what]: null }))
    try {
      if (what === 'notes') {
        const res = await api.post(`/ai/forecast/venues/${venueId}/weeks/${week}/notes`, {})
        qc.setQueryData(queryKey, res.week)
      } else {
        const res = await api.post(`/ai/forecast/venues/${venueId}/weeks/${week}/review`, { cells: cellsToSend() })
        qc.setQueryData(queryKey, old => (old ? { ...old, review: res.review } : old))
      }
    } catch (e) {
      setAskError(x => ({ ...x, [what]: e }))
    } finally {
      setAsking(null)
    }
  }

  if (q.isLoading) return <Card><p className="p-4 text-sm text-muted-foreground">Loading the week...</p></Card>
  if (q.error) {
    return <Card><div className="p-4"><ErrorNote error={q.error} /></div></Card>
  }
  if (!data || !model) return null

  const currency = data.venue.currency
  const money = p => (p == null || Number.isNaN(p) ? '' : moneyWords(p, currency))
  const dirty = !!draft
  const levelLabel = FORECAST_LEVELS.find(l => l.key === data.level)?.label || data.level
  const venueLevelLabel = FORECAST_LEVELS.find(l => l.key === data.venue_level)?.label || data.venue_level
  const allStarted = model.places.every(p => !model.editablePlace(p))
  // The pace on days not over, from the latest run (the legend says when it
  // was made): worked out once, so the legend speaks of it only when a head shows it.
  const paces = Object.fromEntries(data.days.map(d => [d, d >= data.today ? paceOf(data.pepper?.days?.[d]) : null]))
  const legend = headLegend(data, local.sees, Object.values(paces).some(Boolean))

  // ── The grid's rows ──
  const cols = [...data.days, 'week']
  const inputCell = (p, channel) => {
    const k = cellKey({ ...p, channel })
    const archivedPart = p.part_id && model.partById.get(p.part_id)?.archived
    const can = canUse && model.editablePlace(p) && !model.kept(p) && (!archivedPart || !!stored(k))
    // A total box on a day saved by channel shows the channels added up until a total is typed.
    const text = channel === 'all' && formOf(p) === 'channels' ? poundsText(placeTotal(p)) : raw(k)
    if (!can) {
      const s = stored(k)
      if (channel === 'all') return <span className="tabular-nums font-medium">{money(model.kept(p) ? null : placeTotal(p))}</span>
      return <span className={cn('tabular-nums', !s && 'text-muted-foreground')}>{s ? money(s.amount_pence) : ''}</span>
    }
    const wrong = Number.isNaN(parsePence(text))
    return (
      <input value={text} onChange={e => type(k, e.target.value)} inputMode="numeric" autoComplete="off"
        aria-label={`${channel === 'all' ? 'Your forecast' : model.channelLabel(channel)} ${p.span === 'week' ? 'for the week' : format(parseISO(p.day), 'EEEE d MMMM')}${p.span === 'part' ? ', ' + model.partName(p.part_id) : ''}`}
        data-testid="fc-input" data-day={p.day} data-part={p.part_id || (p.span === 'part' ? 'rest' : '')} data-channel={channel}
        placeholder={model.symbol}
        className={cn('h-12 w-full min-w-0 rounded-lg border bg-background px-2 text-right text-sm tabular-nums touch-manipulation',
          'focus:outline-none focus:ring-2 focus:ring-primary/40', wrong && 'border-red-500 ring-1 ring-red-500')} />
    )
  }

  /** The Yours rows of a block of places (one per column, null where the column has no place). */
  function yoursRows(placeAt, blockId) {
    const rows = []
    const total = col => {
      if (col === 'week') return sum(data.days.map(d => placeAt(d)).filter(Boolean).map(placeTotal).concat(placeAt('week') ? [placeTotal(placeAt('week'))] : []))
      const p = placeAt(col)
      return p ? placeTotal(p) : null
    }
    const showTotalInputs = data.sees_every && mode === 'all'
    rows.push(
      <tr key={blockId + '-yours'} data-testid="fc-row" data-row="yours" className="border-t">
        <th scope="row" className={labelCls}>Yours</th>
        {cols.map(col => {
          const p = placeAt(col)
          let content
          if (p && model.kept(p)) {
            content = <span className="text-xs text-muted-foreground" title="A total typed by someone who sees every channel: only they can change it">Kept</span>
          } else if (p && showTotalInputs) {
            content = model.editablePlace(p) ? inputCell(p, 'all') : <span className="tabular-nums font-medium">{money(placeTotal(p))}</span>
          } else if (p && data.sees_every && model.editablePlace(p) && formOf(p) === 'all' && placeTotal(p) != null) {
            content = (
              <span className="tabular-nums font-semibold" data-testid="fc-yours-total" title="A total: type each channel's figure to forecast the day by channel instead">
                {money(placeTotal(p))}<span className="block text-[10px] leading-3 font-normal text-muted-foreground">total</span>
              </span>
            )
          } else {
            const t = total(col)
            content = <span className={cn('tabular-nums', col === 'week' || !showTotalInputs ? 'font-semibold' : 'font-medium')} data-testid="fc-yours-total">{money(t)}</span>
          }
          return <td key={col} className={cellCls(col, data, model)} data-day={col}>{content}</td>
        })}
      </tr>,
    )
    if (mode === 'channels' || !data.sees_every) {
      for (const ch of data.channels) {
        rows.push(
          <tr key={blockId + '-' + ch.key} data-testid="fc-row" data-row="channel" data-channel={ch.key}>
            <th scope="row" className={cn(labelCls, 'pl-5 font-normal text-muted-foreground')}>{ch.label}</th>
            {cols.map(col => {
              const p = placeAt(col)
              if (!p) {
                if (col !== 'week') return <td key={col} className={cellCls(col, data, model)} />
                const t = sum(data.days.map(d => placeAt(d)).filter(Boolean).map(x => {
                  const k = cellKey({ ...x, channel: ch.key })
                  return model.editablePlace(x) && formOf(x) === 'channels' ? parsePence(raw(k)) : stored(k)?.amount_pence ?? null
                }))
                return <td key={col} className={cellCls(col, data, model)}><span className="tabular-nums text-muted-foreground">{money(t)}</span></td>
              }
              return <td key={col} className={cellCls(col, data, model)} data-day={col}>{inputCell(p, ch.key)}</td>
            })}
          </tr>,
        )
      }
    }
    return rows
  }

  function salesRow(blockId, label, row, figure) {
    return (
      <tr key={blockId + '-' + row} data-testid="fc-row" data-row={row}>
        <th scope="row" className={cn(labelCls, 'font-normal text-muted-foreground')}>{label}</th>
        {cols.map(col => {
          if (col === 'week') {
            const t = sum(data.days.map(d => figure(d)?.pence ?? null))
            return <td key={col} className={cellCls(col, data, model)}><span className="tabular-nums text-muted-foreground">{money(t)}</span></td>
          }
          const f = figure(col)
          return <td key={col} className={cellCls(col, data, model)} data-day={col}>{f ? <SalesFigure f={f} money={money} /> : null}</td>
        })}
      </tr>
    )
  }

  const lastYearOf = partId => d => {
    const ly = data.last_year[d]
    if (!ly) return null
    const pence = partId === undefined ? ly.total_pence : (ly.parts?.[partId] ?? 0)
    // A holiday match (not 52 weeks back) says the day it matched, on screen:
    // a title is hover only (design 8.2, rule 2).
    return { pence, title: format(parseISO(ly.day), 'EEE d MMM yyyy'), muted: !ly.final, matched: ly.holiday ? format(parseISO(ly.day), 'EEE d MMM') : null }
  }
  const actualOf = partId => d => {
    const a = data.actual[d]
    if (!a) return null
    const pence = partId === undefined ? a.total_pence : (a.parts?.[partId] ?? 0)
    const reasons = [...new Set(Object.values(a.waiting || {}).filter(r => typeof r === 'string'))].join('; ')
    if (!a.final && !a.so_far && !pence) return { waiting: true, title: reasons || 'Not in yet' }
    return { pence, soFar: !!a.so_far, muted: !a.final, title: a.so_far ? 'So far today' : !a.final ? 'Still waiting: ' + (reasons || 'not in yet') : null }
  }

  const pepperFigure = d => {
    const x = data.pepper?.days?.[d]
    return x ? { pence: x.figure, closed: x.closed } : null
  }
  /** The Pepper row of a block: figureOf(day) -> { pence, closed } | null. */
  function pepperRow(blockId, figureOf) {
    if (!data.pepper) return null
    return (
      <tr key={blockId + '-pepper'} data-testid="fc-row" data-row="pepper" className="border-t">
        <th scope="row" className={cn(labelCls, 'font-normal text-violet-700 dark:text-violet-300')}>Pepper</th>
        {cols.map(col => {
          if (col === 'week') {
            // The sum of the days, blank when a day has none (design 8.2, as
            // Take at Weekly: pepperPlace() of the week is null then too).
            const xs = data.days.map(d => figureOf(d)?.pence ?? null)
            const t = xs.some(v => v == null) ? null : sum(xs)
            return <td key={col} className={cellCls(col, data, model)}><span className="tabular-nums text-violet-700 dark:text-violet-300" data-testid="fc-pepper-week">{money(t)}</span></td>
          }
          const f = figureOf(col)
          return (
            <td key={col} className={cellCls(col, data, model)} data-day={col}>
              <button type="button" onClick={() => setDetail(col)} data-testid="fc-pepper" data-day={col} data-pence={f?.pence ?? ''}
                aria-label={`Pepper's figure for ${format(parseISO(col), 'EEEE d MMMM')}: open the day`}
                className="w-full min-h-[48px] pl-1 pr-0 rounded-lg text-right tabular-nums text-violet-700 dark:text-violet-300 hover:bg-muted touch-manipulation">
                {f == null || f.pence == null ? <span className="text-muted-foreground">-</span> : f.closed ? <span className="text-xs">Closed</span> : money(f.pence)}
              </button>
            </td>
          )
        })}
      </tr>
    )
  }

  const blocks = []
  if (data.level === 'part') {
    const partsShown = [...data.parts, { id: null, name: REST_PART.label, rest: true }]
    for (const part of partsShown) {
      const id = part.id || 'rest'
      const placeAt = col => (col === 'week' ? null : { span: 'part', day: col, part_id: part.id || null })
      blocks.push(
        <tbody key={id} data-testid="fc-block" data-part={id}>
          <tr className="border-t-2"><th colSpan={9} className="sticky left-0 bg-background px-2 pt-3 pb-1 text-left text-sm font-semibold">
            {part.name}
            {!part.rest && <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">{part.starts_at} to {part.ends_at}</span>}
            {part.archived && <span className="ml-2 text-xs font-normal text-muted-foreground">(no longer in use: its figures stay)</span>}
          </th></tr>
          {pepperRow(id, d => {
            const f = pepperPlace({ span: 'part', day: d, part_id: part.id || null })
            return f ? { pence: f.all, closed: !!data.pepper?.days?.[d]?.closed } : null
          })}
          {yoursRows(placeAt, id)}
          {salesRow(id, 'Last year', 'last-year', lastYearOf(id))}
          {salesRow(id, 'Actual', 'actual', actualOf(id))}
        </tbody>,
      )
    }
    blocks.push(
      <tbody key="day-total" data-testid="fc-block" data-part="day">
        <tr className="border-t-2"><th colSpan={9} className="sticky left-0 bg-background px-2 pt-3 pb-1 text-left text-sm font-semibold">The day</th></tr>
        {pepperRow('day', pepperFigure)}
        <tr className="border-t" data-testid="fc-row" data-row="yours">
          <th scope="row" className={labelCls}>Yours</th>
          {cols.map(col => {
            const days = col === 'week' ? data.days : [col]
            const t = sum(days.flatMap(d => partsShown.map(pt => ({ span: 'part', day: d, part_id: pt.id || null }))).map(placeTotal))
            return <td key={col} className={cellCls(col, data, model)}><span className="tabular-nums font-semibold" data-testid="fc-day-total">{money(t)}</span></td>
          })}
        </tr>
        {salesRow('day', 'Last year', 'last-year', lastYearOf(undefined))}
        {salesRow('day', 'Actual', 'actual', actualOf(undefined))}
      </tbody>,
    )
  } else {
    const placeAt = data.level === 'week'
      ? col => (col === 'week' ? { span: 'week', day: data.week_start, part_id: null } : null)
      : col => (col === 'week' ? null : { span: 'day', day: col, part_id: null })
    blocks.push(
      <tbody key="days" data-testid="fc-block">
        {pepperRow('days', pepperFigure)}
        {yoursRows(placeAt, 'days')}
        {salesRow('days', 'Last year', 'last-year', lastYearOf(undefined))}
        {salesRow('days', 'Actual', 'actual', actualOf(undefined))}
      </tbody>,
    )
  }

  // Pepper says: the latest review's verdicts under the days (or the week at Weekly).
  const verdicts = verdictsByDay(data.review)
  if (Object.keys(verdicts).length) {
    const atWeek = data.review.span === 'week'
    const scope = reviewChannels(data.review)
    blocks.push(
      <tbody key="review" data-testid="fc-review-block">
        <tr className="border-t-2" data-testid="fc-row" data-row="review">
          <th scope="row" className={cn(labelCls, 'font-normal text-violet-700 dark:text-violet-300')}>
            Pepper says
            {scope && <span className="block text-[10px] text-muted-foreground" data-testid="fc-review-row-scope">On {scope} only</span>}
          </th>
          {cols.map(col => {
            const v = atWeek ? (col === 'week' ? verdicts[data.week_start] : null) : (col === 'week' ? null : verdicts[col])
            return (
              <td key={col} className={cellCls(col, data, model)} data-day={col}>
                {v && <span data-testid="fc-verdict" title={v.why || undefined} className={cn('inline-block rounded-full border px-1.5 py-0.5 text-[11px] leading-4 text-center', VERDICT_CLS[v.verdict])}>{v.verdict}</span>}
              </td>
            )
          })}
        </tr>
      </tbody>,
    )
  }

  return (
    <div className="space-y-4">
      {!canUse && <ReadOnlyNotice what="the forecast" />}
      <Card>
        <div className="section-head px-4 py-2 flex flex-wrap items-center gap-2 rounded-t-xl">
          <h2 className="text-sm font-semibold mr-auto">
            Your forecast <span className="font-normal">({levelLabel.toLowerCase()})</span>
          </h2>
          {data.sees_every && (
            <Segmented value={mode} onChange={switchMode} testid="fc-mode"
              options={[{ value: 'all', label: 'Total' }, { value: 'channels', label: 'By channel' }]} />
          )}
        </div>
        <div className="px-4 pt-3 space-y-2 text-sm">
          {data.level !== data.venue_level && (
            <p className="text-xs text-muted-foreground" data-testid="fc-level-note">
              This week was forecast {LEVEL_WORDS[data.level]}, so it stays that way. The venue's setting ({venueLevelLabel}) applies to weeks with no figures yet.
            </p>
          )}
          {!data.sees_every && (
            <p className="text-xs text-muted-foreground" data-testid="fc-channels-note">
              You forecast the channels you can see: {data.channels.map(c => c.label).join(', ')}.
              {data.hidden_kept > 0 && ` ${data.hidden_kept === 1 ? 'One figure' : data.hidden_kept + ' figures'} for channels you can't see ${data.hidden_kept === 1 ? 'is' : 'are'} kept as ${data.hidden_kept === 1 ? 'it is' : 'they are'}.`}
              {data.totals_kept.length > 0 && ' A day marked Kept has a total typed by someone who sees every channel: only they can change it.'}
            </p>
          )}
          {data.level === 'part' && !data.parts.length && (
            <p className="text-xs text-muted-foreground">
              This venue has no parts of the day yet, so its figures go in the Rest of the day.{' '}
              {canManage ? (
                <button type="button" onClick={() => onTab?.('settings')} className="inline-flex items-center gap-1 min-h-[48px] text-primary underline-offset-2 hover:underline touch-manipulation">
                  <SettingsIcon className="w-3.5 h-3.5" /> Add parts on Settings
                </button>
              ) : 'Someone with Manage on the Sales forecast can add them on Settings.'}
            </p>
          )}
          {canUse && allStarted && <p className="text-xs text-muted-foreground">Every day of this week has started, so its forecast can't change any more.</p>}
          <PepperLine data={data} canUse={canUse} allStarted={allStarted} proposing={proposing} onPropose={propose} onTake={takePepper} note={pepperNote} />
        </div>
        <div className="overflow-x-auto px-2 pb-3" data-testid="fc-grid-scroll">
          <table className="w-full min-w-[736px] table-fixed border-collapse text-sm" data-testid="fc-grid" data-level={data.level} data-mode={mode}>
            <colgroup>
              <col className="w-24" />
              {cols.map(c => <col key={c} />)}
            </colgroup>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-background" />
                {data.days.map(d => {
                  const { weather = null, entries = [] } = local.days[d] || {}
                  const pace = paces[d]
                  const marks = [data.holidays?.[d], data.closed?.[d] && 'Closed', data.started[d] && (d === data.today ? 'Today' : 'Started')].filter(Boolean)
                  const words = headWords({ marks, weather, entries, pace })
                  return (
                    <th key={d} scope="col" className={cn('px-0.5 pt-1 pb-1 text-center font-medium align-top', d === data.today && 'text-primary')} data-day={d}>
                      <button type="button" onClick={() => setDetail(d)} data-testid="fc-day-head" data-day={d}
                        aria-label={`${format(parseISO(d), 'EEEE d MMMM')}: ${words ? words + '; ' : ''}open the day`}
                        className="w-full min-h-[48px] rounded-lg px-0.5 py-1 hover:bg-muted touch-manipulation">
                        <span className="block text-xs uppercase tracking-wide">{format(parseISO(d), 'EEE')}</span>
                        <span className="block text-sm tabular-nums">{format(parseISO(d), 'd MMM')}</span>
                        {data.holidays?.[d] && <span className="block text-[10px] leading-3 font-normal text-violet-700 dark:text-violet-300 line-clamp-2" data-testid="fc-holiday">{data.holidays[d]}</span>}
                        {data.closed?.[d] && <span className="block text-[10px] font-normal text-muted-foreground" data-testid="fc-closed">Closed</span>}
                        {data.started[d] && <span className="block text-[10px] font-normal text-muted-foreground" data-testid="fc-started">{d === data.today ? 'Today' : 'Started'}</span>}
                        {(weather || entries.length > 0) && (
                          <span className="mt-0.5 flex items-center justify-center gap-1 min-w-0" data-testid="fc-head-local-row">
                            {weather && <HeadWeather it={weather} />}
                            <LocalMark entries={entries} weather={weather} />
                          </span>
                        )}
                        {pace && <span className="mt-0.5 flex justify-center"><PaceChip pace={pace} /></span>}
                      </button>
                    </th>
                  )
                })}
                <th scope="col" className="px-1 pt-2 pb-1 text-center font-semibold bg-muted/40 rounded-t-lg">Week</th>
              </tr>
            </thead>
            {blocks}
          </table>
        </div>
        <div className="border-t px-4 py-3 flex flex-wrap items-center gap-2">
          {canUse && (
            <>
              <button type="button" onClick={save} disabled={!dirty || saving || bad.length > 0} data-testid="fc-save"
                className="h-12 px-5 inline-flex items-center gap-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save'}
              </button>
              {dirty && (
                <button type="button" onClick={discard} data-testid="fc-discard"
                  className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border text-sm touch-manipulation hover:bg-muted">
                  <RotateCcw className="w-4 h-4" /> Discard
                </button>
              )}
            </>
          )}
          {notice && !dirty && <span className="text-sm text-green-700" role="status" data-testid="fc-saved">{notice}</span>}
          {bad.length > 0 && <span className="text-sm text-red-700">Type whole pounds, like 1250.</span>}
          <span className="ml-auto text-xs text-muted-foreground" data-testid="fc-last-save">
            {data.last_save
              ? `Last saved ${format(new Date(data.last_save.at), 'EEE d MMM, HH:mm')}${data.last_save.by_name ? ' by ' + data.last_save.by_name : ''}`
              : 'Not forecast yet'}
          </span>
        </div>
        {error && <div className="px-4 pb-3"><ErrorNote error={error} /></div>}
      </Card>
      <p className="text-xs text-muted-foreground px-1">
        Sales after discounts, with VAT in, of the channels you can see. Last year is the same weekday 52 weeks back,
        or the same holiday last year (its date under the figure). A day's forecast can change until the day starts. Tap a day for Pepper's working.
        {legend && <span data-testid="fc-head-legend"> {legend}</span>}
        {data.includes_test_sales && <span data-testid="fc-test-sales"> Includes the till&apos;s test sales.</span>}
      </p>
      <PepperNotes data={data} canUse={canUse} allStarted={allStarted} asking={asking === 'notes'} onAsk={() => ask('notes')} error={askError.notes} />
      <PepperReview data={data} canUse={canUse} allStarted={allStarted} reviewing={asking === 'review'} onReview={() => ask('review')}
        onUse={takePepperFor} error={askError.review} />
      {detail && (
        <PepperDay data={data} day={detail} canManage={canManage} onClose={() => setDetail(null)}
          yours={data.level === 'week' ? null : data.level === 'part'
            ? sum([...data.parts.map(pt => pt.id), null].map(id => placeTotal({ span: 'part', day: detail, part_id: id })))
            : placeTotal({ span: 'day', day: detail, part_id: null })} />
      )}
    </div>
  )
}

/**
 * Pepper's line under the grid card's header: when the figures were made
 * and by whom (overnight: no name), how good they are, a failed overnight
 * run, and the two buttons.
 */
function PepperLine({ data, canUse, allStarted, proposing, onPropose, onTake, note }) {
  const p = data.pepper
  const made = p ? `${format(new Date(p.made_at), 'EEE d MMM, HH:mm')}${p.made_by_name ? ' by ' + p.made_by_name : ', overnight'}` : null
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/30 px-3 py-2 space-y-2" data-testid="fc-pepper-line">
      <p className="text-xs">
        {p
          ? <>Pepper's figures made {made}. <span className="text-muted-foreground">{p.quality_words}.</span>{!data.sees_every && <span className="text-muted-foreground"> Shown for the channels you can see.</span>}</>
          : <span className="text-muted-foreground" data-testid="fc-pepper-missing">{missingWords(data, canUse)}</span>}
      </p>
      {data.proposal?.error && (
        <p className="text-xs text-amber-800 dark:text-amber-300" data-testid="fc-proposal-error">Pepper's overnight run failed: {data.proposal.error}</p>
      )}
      {canUse && (
        <div className="flex flex-wrap items-center gap-2">
          {data.proposal?.can_propose && (
            <button type="button" onClick={onPropose} disabled={proposing} data-testid="fc-propose"
              className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
              <Sparkles className="w-4 h-4" /> {proposing ? 'Pepper is working...' : "Make Pepper's figures"}
            </button>
          )}
          {p && !allStarted && (
            <button type="button" onClick={onTake} data-testid="fc-take"
              className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted">
              <ArrowDownToLine className="w-4 h-4" /> Take Pepper's figures
            </button>
          )}
        </div>
      )}
      {note && (note.error
        ? <ErrorNote error={note.error} />
        : <p className={cn('text-xs', note.ok ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground')} role="status" data-testid="fc-pepper-note">{note.text}</p>)}
    </div>
  )
}

/**
 * The legend of what sits under each day's name, in words: only the parts
 * this person can see (Local info's with Local info View, the pace when a
 * head shows its chip: anyPace). Null when there is nothing to say.
 */
function headLegend(data, seesLocal, anyPace) {
  const parts = []
  if (seesLocal) {
    parts.push('the weather from Local info (red for a weather warning, amber when worth knowing)')
    parts.push('a mark for the loudest of the day\'s Local info entries and weather (a triangle for a warning, a filled dot for worth knowing, a ring for other entries)')
  }
  if (anyPace && data.pepper) {
    parts.push(`the bookings pace: covers booked against the usual (on a holiday, last year's) by the same point, as Pepper read them on ${format(new Date(data.pepper.made_at), 'EEE d MMM, HH:mm')}`)
  }
  if (!parts.length) return null
  const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]
  return `Under each day: ${list}.`
}

const labelCls = 'sticky left-0 z-10 bg-background px-2 py-1 text-left text-sm font-medium whitespace-nowrap'
const cellCls = (col, data) => cn('px-1 py-1 text-right align-middle', col === 'week' && 'bg-muted/40', col !== 'week' && data.started[col] && 'bg-muted/20')

function Card({ children }) {
  return <section className="rounded-xl border bg-background" data-testid="fc-week">{children}</section>
}

function SalesFigure({ f, money }) {
  if (f.waiting) return <span className="text-xs text-muted-foreground" title={f.title}>Waiting</span>
  return (
    <span className={cn('tabular-nums', f.muted && 'text-muted-foreground')} title={f.title || undefined}>
      {money(f.pence)}
      {f.soFar && <span className="block text-[10px] leading-3 text-muted-foreground">so far</span>}
      {f.matched && <span className="block text-[10px] leading-3 font-normal text-violet-700 dark:text-violet-300" data-testid="fc-ly-matched">{f.matched}</span>}
    </span>
  )
}

/**
 * What the grid needs from the week's answer: its places (where a figure
 * sits), the stored figures by cell, and whether a place may change.
 */
function weekModel(data) {
  const byKey = new Map(data.cells.map(c => [cellKey(c), c]))
  const partById = new Map(data.parts.map(p => [p.id, p]))
  const kept = new Set(data.totals_kept)
  let places
  if (data.level === 'week') places = [{ span: 'week', day: data.week_start, part_id: null }]
  else if (data.level === 'part') {
    places = data.days.flatMap(d => [...data.parts.map(p => p.id), null].map(id => ({ span: 'part', day: d, part_id: id })))
  } else places = data.days.map(d => ({ span: 'day', day: d, part_id: null }))
  const startedPlace = p => (p.span === 'week' ? data.week_started : !!data.started[p.day])
  const storedAt = p => data.cells.filter(c => placeKey(c) === placeKey(p))
  const labels = Object.fromEntries(data.channels.map(c => [c.key, c.label]))
  let symbol = ''
  try {
    symbol = new Intl.NumberFormat('en-GB', { style: 'currency', currency: data.venue.currency || 'GBP' })
      .formatToParts(0).find(x => x.type === 'currency')?.value || ''
  } catch { symbol = '' }
  return {
    places,
    byKey,
    partById,
    symbol,
    storedAt,
    storedSum: p => sum(storedAt(p).map(c => c.amount_pence)),
    kept: p => kept.has(placeKey(p)),
    editablePlace: p => !startedPlace(p),
    channelLabel: k => labels[k] || k,
    partName: id => (id ? partById.get(partKey(id))?.name || 'A part' : REST_PART.label),
  }
}
