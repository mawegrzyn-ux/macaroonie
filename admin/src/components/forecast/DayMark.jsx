// src/components/forecast/DayMark.jsx
//
// A past day's mark (docs/FORECAST.md 5.5 and 7.3, steps F3 and F4): what
// the day is to Pepper's history and accuracy, and for Manage the buttons:
// Mark unusual (with an optional reason), Confirm ordinary on a day Pepper's
// screen left out, Clear the mark (PUT and DELETE
// /api/forecast/venues/:venueId/days/:day/mark). Used by the day detail
// (PepperDay.jsx) and the Accuracy tab (AccuracyTab.jsx); a change reloads
// both. A mark reaches Pepper's next run, never the run on screen, and
// the Accuracy tab at once.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { ErrorNote } from '@/components/staff/shared'

/** The words of a mark: "Marked unusual by Sam, 3 Dec: a private hire". */
export function markWords(mark) {
  if (!mark) return ''
  return (mark.kind === 'unusual' ? 'Marked unusual' : 'Confirmed ordinary')
    + (mark.by_name ? ` by ${mark.by_name}` : '')
    + (mark.at ? `, ${format(new Date(mark.at), 'd MMM')}` : '')
    + (mark.reason ? `: ${mark.reason}` : '')
}

export function DayMark({ venueId, day, mark, screened, canManage, compact = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const [reasonOpen, setReasonOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const reload = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['forecast-week', venueId] }),
    qc.invalidateQueries({ queryKey: ['forecast-accuracy', venueId] }),
  ])
  async function run(call) {
    setBusy(true)
    setError(null)
    try {
      await call()
      setReasonOpen(false)
      setReason('')
      await reload()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const setMark = kind => run(() => api.put(`/forecast/venues/${venueId}/days/${day}/mark`, { kind, reason: kind === 'unusual' ? reason.trim() || null : null }))
  const clearMark = () => run(() => api.delete(`/forecast/venues/${venueId}/days/${day}/mark`))

  return (
    <div className="space-y-2" data-testid="fc-day-mark" data-day={day}>
      {!compact && mark && <p data-testid="fc-detail-mark" data-kind={mark.kind}>{markWords(mark)}</p>}
      {!compact && !mark && screened && (
        <p>Pepper's screen thinks this day may be unusual, so it leaves it out. {canManage ? 'Confirm it if it was an ordinary day.' : 'Someone with Manage can confirm it if it was an ordinary day.'}</p>
      )}
      {!compact && !mark && !screened && <p className="text-muted-foreground">Pepper uses this day in its history.</p>}
      {canManage && (
        <>
          {!compact && <p className="text-xs text-muted-foreground">A mark changes Pepper's next run, not the figures on screen.</p>}
          {reasonOpen ? (
            <div className="space-y-2">
              <label className="block">
                <span className="block text-xs font-medium text-muted-foreground mb-1">Why was it unusual? (optional)</span>
                <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} data-testid="fc-mark-reason"
                  className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation" placeholder="A private hire, a power cut" />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => setMark('unusual')} data-testid="fc-mark-save"
                  className="h-12 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">Save</button>
                <button type="button" onClick={() => setReasonOpen(false)}
                  className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {mark?.kind !== 'unusual' && (
                <button type="button" disabled={busy} onClick={() => setReasonOpen(true)} data-testid="fc-mark-unusual"
                  className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Mark unusual</button>
              )}
              {screened && mark?.kind !== 'ordinary' && (
                <button type="button" disabled={busy} onClick={() => setMark('ordinary')} data-testid="fc-mark-ordinary"
                  className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Confirm ordinary</button>
              )}
              {mark && (
                <button type="button" disabled={busy} onClick={clearMark} data-testid="fc-mark-clear"
                  className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Clear the mark</button>
              )}
            </div>
          )}
        </>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  )
}
