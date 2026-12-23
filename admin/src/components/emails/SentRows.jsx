// components/emails/SentRows.jsx (emails)
//
// Rows of the log of emails sent, one email each: how it went, what it was
// and who to, and when. Used by Emails sent and by the Emails page's last
// tab. The words are sentWords.js.

import { Chip } from '@/components/kit'
import { PROVIDER_NAMES, statusWords, typeWords, whyFailed } from './sentWords'

export const whenWords = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** `everyVenue`: the row says which venue it is for (GET /email-monitoring/log gives venue_name). */
export function SentRows({ rows, everyVenue = false }) {
  return (
    <ul className="divide-y rounded-xl border bg-background overflow-hidden" data-testid="email-log-rows">
      {rows.map(r => {
        const s = statusWords(r.status)
        const bad = ['failed', 'bounced'].includes(r.status)
        return (
          <li key={r.id} className="px-4 py-3 flex flex-wrap items-start gap-x-4 gap-y-1" data-testid="email-log-row" data-status={r.status}>
            <span className="w-20 shrink-0 pt-0.5"><Chip tone={s.tone}>{s.label}</Chip></span>
            <span className="flex-1 min-w-[14rem]">
              <span className="block text-sm"><strong>{typeWords(r.template_type)}</strong> to <span className="break-all">{r.recipient}</span></span>
              <span className="block text-sm text-muted-foreground break-words">{bad ? whyFailed(r) : r.subject}</span>
            </span>
            <span className="text-sm text-muted-foreground text-right shrink-0">
              <span className="block tabular-nums">{whenWords(r.created_at)}</span>
              <span className="block text-xs">{[everyVenue && (r.venue_name || 'No venue'), r.provider && 'through ' + (PROVIDER_NAMES[r.provider] || r.provider)].filter(Boolean).join(', ')}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
