// src/components/staff/rotaWords.js
//
// The sentences the People pages open with, and pay in words. No React and no
// "@/" imports: api/test/rota-office-pages.test.mjs reads it.

const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dow = day => DAYS[new Date(day + 'T00:00:00Z').getUTCDay()]
const dayWords = day => Number(day.slice(8, 10)) + ' ' + MONTHS[Number(day.slice(5, 7)) - 1]
const mins = t => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5))
const length = (from, to) => { const n = mins(to) - mins(from); return n > 0 ? n : n + 1440 }

/**
 * What the Rota says under its name, from GET /rota/venues/:v/weeks/:monday:
 * who is on, for how long, who isn't working, and the open days nobody is on.
 */
export function rotaSentence(week) {
  const shifts = Object.fromEntries((week.shifts ?? []).map(s => [s.id, s]))
  const entries = week.entries ?? []
  const on = entries.filter(e => (e.status ?? 'on') === 'on')
  if (!on.length) return entries.length ? 'Nobody is working this week.' : 'Nobody is on this week yet.'
  const people = new Set(on.map(e => e.staff_id)).size
  const hours = Math.round(on.reduce((t, e) => {
    const s = e.shift_id ? shifts[e.shift_id] : e
    return t + (s ? length(s.start_time, s.end_time) : 0)
  }, 0) / 6) / 10
  const parts = [plural(people, 'person', 'people') + ' on, ' + plural(hours, 'hour') + '.']
  const away = key => new Set(entries.filter(e => e.status === key).map(e => e.staff_id)).size
  const off = [[away('sick'), 'sick'], [away('pto'), 'on holiday']].filter(([n]) => n).map(([n, w]) => n + ' ' + w)
  if (off.length) parts.push(list(off) + '.')
  // The days the venue is open; none known (no booking hours), nothing is said about any.
  const empty = (week.open_dates ?? []).filter(d => !on.some(e => e.work_date === d))
  if (empty.length) parts.push('Nobody on ' + list(empty.map(dow)) + ' yet.')
  return parts.join(' ')
}

/** What Staff says: how many there are, who is leaving, and who is off the rota now. today: YYYY-MM-DD. */
export function staffSentence(staff, today) {
  const day = v => (v ? String(v).slice(0, 10) : null)
  const here = staff.filter(s => !(day(s.left_on) && day(s.left_on) < today))
  if (!here.length) return staff.length ? 'Everyone here has left.' : 'Nobody here yet.'
  const parts = [plural(here.length, 'person', 'people') + '.']
  const leaving = here.filter(s => day(s.left_on)).sort((a, b) => day(a.left_on).localeCompare(day(b.left_on)))
  if (leaving.length === 1) parts.push(leaving[0].name + '\'s last day is ' + dayWords(day(leaving[0].left_on)) + '.')
  else if (leaving.length) parts.push(leaving.length + ' are leaving, the first on ' + dayWords(day(leaving[0].left_on)) + '.')
  const off = here.filter(s => (s.off_periods ?? []).some(p => p.from_date <= today && p.to_date >= today)).length
  if (off) parts.push(off + (off === 1 ? ' is' : ' are') + ' off the rota now.')
  return parts.join(' ')
}

const money = n => '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const EVERY = { week: 'a week', day: 'a day', shift: 'a shift' }

/** "£14.50 an hour", "£620.00 a week, £400.00 of it to the bank", "£55.00 a shift, by bank transfer". */
export function payWords(s) {
  const rate = s.default_rate == null || s.default_rate === '' ? null : money(s.default_rate)
  const pay = rate ? rate + ' ' + (s.pay_type === 'hourly' ? 'an hour' : EVERY[s.pay_basis ?? 'week']) : 'No pay set yet'
  const own = Object.keys(s.shift_rates ?? {}).length
  return [
    pay + (own ? ', ' + plural(own, 'shift') + ' at another rate' : ''),
    s.pay_method === 'bank' ? 'by bank transfer' : s.pay_method === 'split' && s.bank_amount != null ? money(s.bank_amount) + ' of it to the bank' : null,
  ].filter(Boolean).join(', ')
}

/** A job role's share of the tips: "Earns the usual tip points", "Earns 1.5 times the tip points". */
export function pointsWords(multiplier) {
  const n = Number(multiplier)
  return n === 1 ? 'The usual tip points' : n === 0 ? 'No tip points' : n + ' times the tip points'
}
