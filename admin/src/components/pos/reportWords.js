// Till reports in words (/pos/reports): the sentence under the page's name,
// a day's line, and what a check's and a print job's status is called. And the
// sentence under Kiosk reports.
// Relative imports only: api/test reads this file.

const count = (n, one) => Number(n || 0).toLocaleString('en-GB') + ' ' + one + (Number(n) === 1 ? '' : 's')

export const CHECK_STATUS = {
  open: { label: 'Open', tone: 'info' },
  closed: { label: 'Paid and closed', tone: 'plain' },
  void: { label: 'Voided', tone: 'due' },
  merged: { label: 'Merged into another', tone: 'plain' },
}

export const PRINT_STATUS = {
  queued: { label: 'Waiting', tone: 'due' },
  printing: { label: 'Printing', tone: 'info' },
  printed: { label: 'Printed', tone: 'done' },
  failed: { label: "Didn't print", tone: 'late' },
  cancelled: { label: 'Cancelled', tone: 'plain' },
}

/** The page's sentence: what the open day has so far, then the last day closed. */
export function tillSentence(days, { money, dayLabel }) {
  const real = days.filter(d => !d.is_generated)
  if (!real.length) return days.length ? 'Only test sales so far.' : 'No sales on a till yet.'
  const open = real.find(d => !d.closed_at)
  const last = real.find(d => d.closed_at)
  return [
    open && 'Open now with ' + count(open.checks, 'check') + '.',
    last && dayLabel(last.business_date) + ' took ' + money(last.total) + ' on ' + count(last.checks, 'check') + '.',
  ].filter(Boolean).join(' ')
}

/** A day's own line in the list. `time` writes a time of day. */
export function dayWords(d, time) {
  const checks = count(d.checks, 'check')
  if (!d.closed_at) return 'Open now, ' + checks
  return checks + ', closed at ' + time(d.closed_at) + (d.is_generated ? '' : '. Z report ' + d.z_number)
}

/** Kiosk reports' sentence: how many visits, how many ordered. */
export function kioskSentence(o, { from, to, today, dayLabel, money }) {
  const one = from === to
  const span = one ? (from === today ? 'today' : 'on ' + dayLabel(from)) : 'from ' + dayLabel(from) + ' to ' + (to === today ? 'today' : dayLabel(to))
  if (!o?.sessions) return 'No visits ' + span + '.'
  return count(o.sessions, 'visit') + ' ' + span + '. '
    + (o.ordered ? count(o.ordered, 'order') + ', ' + money(o.revenue) + ' in all.' : 'Nobody ordered.')
}
