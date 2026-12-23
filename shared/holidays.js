// shared/holidays.js
//
// The one rule for bank holidays and special trading days (docs/FORECAST.md
// 5.3; decision D7: England and Wales for every venue), plain ESM for the
// API and the admin. The sales forecast (shared/salesForecast.js, which
// exports these on) matches a holiday with last year's; purchasing's delivery
// day rule (shared/procurement.js) says when a delivery falls on one. Moved
// out of shared/salesForecast.js on 23 Dec 2026 (inventory.delivery-calendar)
// so the order form doesn't carry the forecast.
//
//   easterSunday(year), holidaysFor(year), holidaysOn(day)
//   bankHolidayOn(day)      the bank holiday on a day ({ key, name }) or null

const dayNum = ymd => Math.round(Date.parse(ymd + 'T00:00:00Z') / 86400000)
const ymdOf = n => new Date(n * 86400000).toISOString().slice(0, 10)
const addDays = (ymd, k) => ymdOf(dayNum(ymd) + k)
const weekday = ymd => new Date(ymd + 'T00:00:00Z').getUTCDay()

/** Easter Sunday of a year (the Gregorian computus). */
export function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
/** The nth (1-based) given weekday (0 Sunday) of a month; n = -1 the last. */
function nthWeekday(year, month, dow, n) {
  if (n > 0) {
    const first = ymd(year, month, 1)
    return addDays(first, ((dow - weekday(first) + 7) % 7) + 7 * (n - 1))
  }
  const last = ymdOf(dayNum(ymd(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1)) - 1)
  return addDays(last, -((weekday(last) - dow + 7) % 7))
}

const holidayYears = new Map()
/**
 * The holidays and special trading days of a year, by date:
 * [{ date, key, name, kind: 'bank' | 'special' }]. Bank holidays of England
 * and Wales with their substitute days (a holiday on a weekend moves to the
 * next weekday not already a holiday); special trading days: Valentine's Day,
 * Mothering Sunday, Easter Saturday and Sunday, the Sunday before each
 * bank-holiday Monday, Father's Day, Christmas Eve and 27 to 31 December.
 * One-off bank holidays (a jubilee, a coronation) come from no rule
 * (outstanding 205).
 */
export function holidaysFor(year) {
  if (holidayYears.has(year)) return holidayYears.get(year)
  const easter = easterSunday(year)
  const bank = [
    { date: ymd(year, 1, 1), key: 'new_year', name: "New Year's Day" },
    { date: addDays(easter, -2), key: 'good_friday', name: 'Good Friday' },
    { date: addDays(easter, 1), key: 'easter_monday', name: 'Easter Monday' },
    { date: nthWeekday(year, 5, 1, 1), key: 'early_may', name: 'Early May bank holiday' },
    { date: nthWeekday(year, 5, 1, -1), key: 'spring', name: 'Spring bank holiday' },
    { date: nthWeekday(year, 8, 1, -1), key: 'summer', name: 'Summer bank holiday' },
    { date: ymd(year, 12, 25), key: 'christmas', name: 'Christmas Day' },
    { date: ymd(year, 12, 26), key: 'boxing_day', name: 'Boxing Day' },
  ]
  // Substitute days: a bank holiday on a Saturday or Sunday moves to the next
  // weekday that isn't already a bank holiday (Christmas on a Saturday and
  // Boxing Day on a Sunday: Monday 27 and Tuesday 28).
  const taken = new Set(bank.filter(h => weekday(h.date) !== 0 && weekday(h.date) !== 6).map(h => h.date))
  const subs = []
  for (const h of bank) {
    if (weekday(h.date) !== 0 && weekday(h.date) !== 6) continue
    let d = addDays(h.date, 1)
    while (weekday(d) === 0 || weekday(d) === 6 || taken.has(d)) d = addDays(d, 1)
    taken.add(d)
    subs.push({ date: d, key: h.key + '_sub', name: h.name + ' (substitute day)' })
  }
  const banks = [...bank, ...subs].map(h => ({ ...h, kind: 'bank' }))
  const special = [
    { date: ymd(year, 2, 14), key: 'valentines', name: "Valentine's Day" },
    { date: addDays(easter, -21), key: 'mothering_sunday', name: 'Mothering Sunday' },
    { date: addDays(easter, -1), key: 'easter_saturday', name: 'Easter Saturday' },
    { date: easter, key: 'easter_sunday', name: 'Easter Sunday' },
    { date: nthWeekday(year, 6, 0, 3), key: 'fathers_day', name: "Father's Day" },
    { date: ymd(year, 12, 24), key: 'christmas_eve', name: 'Christmas Eve' },
    ...[27, 28, 29, 30, 31].map(d => ({ date: ymd(year, 12, d), key: 'dec_' + d, name: `${d} December` })),
  ]
  // The Sunday before each bank holiday on a Monday.
  for (const h of banks) {
    if (weekday(h.date) === 1) special.push({ date: addDays(h.date, -1), key: 'sunday_before_' + h.key, name: 'Sunday before ' + h.name })
  }
  const out = [...banks, ...special.map(h => ({ ...h, kind: 'special' }))]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === b.kind ? 0 : a.kind === 'bank' ? -1 : 1))
  holidayYears.set(year, out)
  return out
}

const holidayIndex = new Map()
/** The holidays and special days on a day, bank holidays first; [] for none. */
export function holidaysOn(day) {
  const year = Number(String(day).slice(0, 4))
  if (!holidayIndex.has(year)) {
    const byDay = new Map()
    for (const h of holidaysFor(year)) {
      if (!byDay.has(h.date)) byDay.set(h.date, [])
      byDay.get(h.date).push(h)
    }
    holidayIndex.set(year, byDay)
  }
  return holidayIndex.get(year).get(day) || []
}

/** The bank holiday on a day (its substitute day too), or null: { key, name }. */
export function bankHolidayOn(day) {
  const h = holidaysOn(day).find(x => x.kind === 'bank')
  return h ? { key: h.key, name: h.name } : null
}
