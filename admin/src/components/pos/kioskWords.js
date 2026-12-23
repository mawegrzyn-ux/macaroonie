// The sentence under Kiosk reports (/pos/kiosk-analytics).
// No imports: api/test/kiosk-office-pages.test.mjs reads this file.

const count = (n, one) => Number(n || 0).toLocaleString('en-GB') + ' ' + one + (Number(n) === 1 ? '' : 's')

/** Kiosk reports' sentence: how many visits, how many ordered. */
export function kioskSentence(o, { from, to, today, dayLabel, money }) {
  const one = from === to
  const span = one ? (from === today ? 'today' : 'on ' + dayLabel(from)) : 'from ' + dayLabel(from) + ' to ' + (to === today ? 'today' : dayLabel(to))
  if (!o?.sessions) return 'No visits ' + span + '.'
  return count(o.sessions, 'visit') + ' ' + span + '. '
    + (o.ordered ? count(o.ordered, 'order') + ', ' + money(o.revenue) + ' in all.' : 'Nobody ordered.')
}
