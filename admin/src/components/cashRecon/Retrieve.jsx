// src/components/cashRecon/Retrieve.jsx
//
// One Fill in button for every till system a venue's cash-up is linked
// to (migration 260, OUTSTANDING 44 item 6), in place of a Fill from
// Loyverse and a Fill from GloriaFood button. GET .../cash-recon/retrieve
// says which systems are linked and whether the venue skips the preview:
//   - with the preview: each system's own fill window, one after the other
//     (LoyverseFillModal, GloriaFoodFillModal, DeliveryAppsFillModal)
//   - without: POST .../cash-recon/retrieve fills straight away, and a panel
//     says what each system filled (submitted days are left as they are)
// RetrieveSettings is the Retrieve card of Cash Recon settings: skip the
// preview, the scheduled fill and its time, and what the last run did.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { AlertTriangle, CheckCircle2, Download, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { Btn, ErrorNote, IconBtn, Note, Section, Switch, errorText, inputCls } from '@/components/kit'
import { LoyverseFillModal } from '@/components/cashRecon/Loyverse'
import { GloriaFoodFillModal } from '@/components/cashRecon/GloriaFood'
import { DeliveryAppsFillModal } from '@/components/cashRecon/DeliveryApps'

const MODALS = { loyverse: LoyverseFillModal, gloriafood: GloriaFoodFillModal, delivery_apps: DeliveryAppsFillModal }
const dayLabel = d => format(parseISO(d), 'EEE d MMM')
const NUMBER_WORDS = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' }

export function useRetrieve(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['cash-retrieve', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/retrieve`),
    enabled: !!venueId,
  })
}

/** What one system's fill did, in a line. */
function sourceLine(s) {
  if (s.error) return s.label + ': ' + s.error
  const parts = []
  if (s.filled?.length) parts.push('filled ' + s.filled.map(dayLabel).join(', '))
  const submitted = (s.skipped || []).filter(x => x.reason === 'submitted').map(x => dayLabel(x.date))
  if (submitted.length) parts.push(submitted.join(', ') + ' already sent in, left as it is')
  const quiet = (s.skipped || []).filter(x => x.reason === 'no_sales').length
  if (quiet) parts.push(quiet + ' day' + (quiet === 1 ? '' : 's') + ' with no sales left out')
  const none = (s.skipped || []).filter(x => x.reason === 'no_reading').map(x => dayLabel(x.date))
  if (none.length) parts.push('no report for ' + none.join(', '))
  if (s.waiting?.length) parts.push('not known yet, left as they were: ' + s.waiting.map(w => dayLabel(w.date) + ' ' + w.name).join(', '))
  if (s.kept?.length) parts.push('kept ' + s.kept.length + ' figure' + (s.kept.length === 1 ? '' : 's') + ' changed by hand')
  return s.label + ': ' + (parts.join('; ') || 'nothing to fill')
}

// `before` finishes what the page still has to save (false: it couldn't, and says so there).
export function RetrieveButton({ venueId, dates, before, onApplied, className }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canUse } = usePermission('cash_recon')
  const { data } = useRetrieve(venueId)
  const [step, setStep] = useState(null)        // index into sources while previewing
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)    // { sources } | { error }
  const sources = data?.sources || []
  if (!canUse || !sources.length || !dates?.length) return null

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId] })
    qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId] })
    qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
  }
  async function go() {
    setBusy(true); setResult(null)
    try {
      if (before && (await before()) === false) { setBusy(false); return }
      if (!data.skip_preview) { setBusy(false); setStep(0); return }
      const r = await api.post(`/venues/${venueId}/cash-recon/retrieve`, { dates })
      setResult(r)
      refresh()
      onApplied?.(r)
    } catch (e) { setResult({ error: errorText(e) }) }
    setBusy(false)
  }
  const next = () => setStep(s => (s == null || s + 1 >= sources.length ? null : s + 1))
  const Modal = step != null ? MODALS[sources[step]?.key] : null
  const from = sources.map(s => s.label).join(', ')

  return (
    <>
      <Btn onClick={go} busy={busy} title={'Fills in the figures ' + from + (sources.length > 1 ? ' have' : ' has')} aria-label={'Fill in from ' + from} data-testid="cash-retrieve"
        data-skip-preview={data.skip_preview ? 'yes' : 'no'} className={className}>
        {!busy && <Download className="w-4 h-4" />} Fill in
      </Btn>
      {Modal && <Modal key={sources[step].key} venueId={venueId} dates={dates} onClose={next} onApplied={onApplied} />}
      {result && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-[26rem] z-50 rounded-xl border bg-background shadow-xl p-3 flex items-start gap-2"
          role="status" data-testid="cash-retrieve-result">
          {result.error || result.sources?.some(s => s.error)
            ? <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            : <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />}
          <div className="flex-1 min-w-0 text-sm space-y-1">
            <p className="font-medium">{result.error ? 'Nothing was filled in' : 'Filled in'}</p>
            {result.error
              ? <p className="text-red-700">{result.error}</p>
              : result.sources.map(s => <p key={s.key} className={cn(s.error ? 'text-red-700' : 'text-muted-foreground')}>{sourceLine(s)}</p>)}
          </div>
          <IconBtn icon={X} label="Close" onClick={() => setResult(null)} className="-m-2" />
        </div>
      )}
    </>
  )
}

/** How the figures fill in by themselves (the cash-up's settings, How it works). */
export function RetrieveSettings({ venueId, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const { isOwnerOrAdmin, canManage } = usePermission('cash_recon')
  const canEdit = isOwnerOrAdmin && canManage
  const { data } = useRetrieve(venueId)
  const [time, setTime] = useState(null)        // the time box while it is being typed
  const [saving, setSaving] = useState(null)
  const [error, setError] = useState(null)
  if (!data) return null

  async function save(body, what) {
    setSaving(what); setError(null)
    try {
      await api.patch(`/venues/${venueId}/cash-recon/settings`, body)
      await qc.invalidateQueries({ queryKey: ['cash-retrieve', venueId] })
      onSaved?.()
      if (what === 'time') setTime(null)
    } catch (e) { setError(e) }
    setSaving(null)
  }
  const last = data.last_auto_fill
  const linked = data.sources.map(s => s.label).join(' and ')
  const choice = (title, text, control) => (
    <div className="flex items-start justify-between gap-4 border-t pt-4">
      <div className="min-w-0"><p className="text-sm font-semibold">{title}</p><p className="text-sm text-muted-foreground mt-0.5">{text}</p></div>
      {control}
    </div>
  )

  return (
    <Section title="Filling in from other tills" testid="cash-retrieve-settings"
      hint={linked ? 'The figures ' + linked + (data.sources.length > 1 ? ' have' : ' has') + ' go into the day, so nobody types them.' : 'Set up Loyverse, GloriaFood or Deliveroo and Just Eat in their own tabs first.'}>
      {choice('Fill in straight away', 'On, the button fills every day it covers and says what it did. Off, it shows the figures first and you pick the days.',
        <Switch checked={!!data.skip_preview} onChange={v => save({ retrieve_skip_preview: v }, 'skip')} disabled={!canEdit || !!saving} label="Fill in straight away" />)}
      {choice('Fill in by itself, every day', 'At the time below it fills the day just ended and the ' + (NUMBER_WORDS[data.auto_fill_days - 1] || data.auto_fill_days - 1) + ' days before it. Days already sent in stay as they are, and so does a figure someone changed by hand.',
        <Switch checked={!!data.auto_fill} onChange={v => save({ auto_fill: v }, 'auto')} disabled={!canEdit || !!saving || !data.sources.length} label="Fill in by itself, every day" />)}
      {data.auto_fill && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="cash-auto-fill-at">At</label>
          <input id="cash-auto-fill-at" type="time" value={time ?? data.auto_fill_at} disabled={!canEdit} data-testid="cash-auto-fill-at" onChange={e => setTime(e.target.value)} className={cn(inputCls, 'w-auto')} />
          <span>by the venue&apos;s clock.</span>
          {time != null && time !== data.auto_fill_at && <Btn kind="main" busy={saving === 'time'} onClick={() => save({ auto_fill_at: time }, 'time')} data-testid="cash-auto-fill-save">Save</Btn>}
        </div>
      )}
      {last && (
        <Note tone={last.error ? 'due' : 'info'} testid="cash-auto-fill-last">
          <p className="font-medium">Last filled in by itself: {format(new Date(last.at), 'EEE d MMM, HH:mm')}</p>
          {last.error && <p>{last.error}</p>}
          {(last.result?.sources || []).map(s => <p key={s.key}>{sourceLine(s)}</p>)}
        </Note>
      )}
      <ErrorNote error={error} />
    </Section>
  )
}
