// src/components/cashRecon/WeekSubmit.jsx
//
// Sends the week in, in one go (POST .../week/:monday/submit, migration 259):
// the days up to today with figures, and with "Send in empty days too" the
// open days with none. At a venue that sends in once a week it is the only way
// there is; owners and admins can open the week again there too.
//
// It asks first, under the button, and says which days it will send and
// which of them have nothing entered: weekSubmitPlan() (shared/cashRecon.js),
// the server's own rule, over the week route's answer, read again at the tap.
// `beforeSubmit` saves what the host still holds (the grid's edited cells).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { weekSubmitPlan } from '@shared/cashRecon.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { Ask, Btn, errorText } from '@/components/kit'
import { submitWeekQuestion, submittedWords, unsubmitWeekQuestion, unsubmittedWords } from './submitWords'

export function WeekSubmitButton(props) {
  // The question and what was said are about one week: another starts clean.
  return <WeekSubmit key={props.venueId + '|' + props.weekStart} {...props} />
}

function WeekSubmit({ venueId, weekStart, beforeSubmit, className }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canUse, canManage, isOwnerOrAdmin } = usePermission('cash_recon')
  const weekQuery = {
    queryKey: ['cash-recon-week', venueId, weekStart],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week/${weekStart}`),
    staleTime: 0, // what the button would send changes with every save and with the settings
  }
  const { data: week } = useQuery({ ...weekQuery, enabled: !!venueId && !!weekStart })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [asking, setAsking] = useState(null) // 'submit' | 'unsubmit' while the question shows
  const [said, setSaid] = useState(null)     // what the last one did
  const [error, setError] = useState(null)
  const failed = e => { setAsking(null); setError(errorText(e)) }

  const ask = useMutation({
    mutationFn: async action => {
      setSaid(null); setError(null)
      if (action === 'submit') await beforeSubmit?.()
      await qc.fetchQuery(weekQuery)
    },
    onSuccess: (_, action) => setAsking(action),
    onError: failed,
  })
  const send = useMutation({
    mutationFn: async action => {
      if (action === 'submit') await beforeSubmit?.()
      return api.post(`/venues/${venueId}/cash-recon/week/${weekStart}/${action}`, {})
    },
    onSuccess: async (res, action) => {
      qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      qc.invalidateQueries({ queryKey: ['cash-recon-daily'] })
      qc.invalidateQueries({ queryKey: ['ops-today'] })
      await qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
      setAsking(null)
      setSaid(action === 'submit' ? submittedWords(res.submitted) : unsubmittedWords(res.unsubmitted))
    },
    onError: failed,
  })

  if (!canUse || !week) return null
  const plan = weekSubmitPlan({ days: week.days, today: week.today, bulk: week.allow_bulk_submit, openDates: week.open_dates })
  const canSubmit = plan.submit.length > 0
  const canUnsubmitWeek = week.submit_mode === 'weekly' && canManage && isOwnerOrAdmin && plan.already.length > 0 && !canSubmit
  if (!canSubmit && !canUnsubmitWeek && !said && !error) return null

  const venueName = venues.find(v => v.id === venueId)?.name ?? 'this venue'
  const question = asking === 'submit' ? submitWeekQuestion(plan, venueName)
    : asking === 'unsubmit' ? unsubmitWeekQuestion(week.days.filter(d => d.status === 'submitted').map(d => d.date), venueName)
    : null
  const busy = ask.isPending || send.isPending
  return (
    <span className={cn('relative inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1', className)}>
      {said && <span className="text-sm text-emerald-700" role="status" data-testid="cash-week-said">{said}</span>}
      {error && <span className="text-sm text-red-700 max-w-[18rem] text-right" role="alert" data-testid="cash-week-error">{error}</span>}
      {canSubmit && (
        <Btn kind="main" busy={busy} disabled={!!question} onClick={() => ask.mutate('submit')} data-testid="cash-week-submit">
          {!busy && <Send className="w-4 h-4" />} Send in the week
        </Btn>
      )}
      {canUnsubmitWeek && (
        <Btn busy={busy} disabled={!!question} onClick={() => ask.mutate('unsubmit')} data-testid="cash-week-unsubmit">Open the week again</Btn>
      )}
      {question && (
        <Ask title={question.ask} text={question.detail} yes={question.yes} danger={false} busy={busy} testid="cash-week-ask"
          onYes={() => send.mutate(asking)} onNo={() => setAsking(null)}
          className="absolute right-0 top-full z-30 mt-1 w-[24rem] max-w-[calc(100vw-2rem)] text-left shadow-lg" />
      )}
    </span>
  )
}
