// src/services/openDays.js
//
// Which dates a venue is open, from its booking schedule. Shared by Cash
// Recon (closed days in the week grid / day tiles), the Rota (hide closed
// days on the rota and printouts), H&S (checks not expected on closed
// days, when the tenant follows opening days) and the guests' chat (days
// closed or with other hours), so all agree on "closed".

/**
 * The days that are not the usual week: the named schedule exceptions and the
 * single-date overrides that touch from..to (YYYY-MM-DD). Returns
 * specialDay(date): { is_open, exception_day | override } when one of them
 * decides that date, null when the weekly template does. The one place that
 * picks between them, in the order of get_available_slots():
 *   1. Named schedule exceptions  2. Single-date overrides
 */
async function loadSpecialDays(tx, tenantId, venueId, from, to) {
  const [exceptions, overrides] = await Promise.all([
    tx`
      SELECT id, is_closed, date_from::text, date_to::text
        FROM schedule_exceptions
       WHERE venue_id   = ${venueId}
         AND tenant_id  = ${tenantId}
         AND date_from <= ${to}::date
         AND date_to   >= ${from}::date
       ORDER BY priority DESC, (date_to - date_from) ASC
    `,
    tx`
      SELECT id, override_date::text AS date, is_open
        FROM schedule_date_overrides
       WHERE venue_id      = ${venueId}
         AND tenant_id     = ${tenantId}
         AND override_date BETWEEN ${from}::date AND ${to}::date
    `,
  ])
  const overrideByDate = Object.fromEntries(overrides.map(o => [o.date, o]))

  // Bulk-load exception day-of-week templates for any relevant exceptions
  const excIds = exceptions.map(e => e.id)
  const excDayTemplates = excIds.length > 0
    ? await tx`
        SELECT id, exception_id, day_of_week, is_open
          FROM exception_day_templates
         WHERE exception_id = ANY(${excIds}::uuid[])
      `
    : []
  // excDowMap[excId][dow] = the exception's day
  const excDowMap = {}
  for (const edt of excDayTemplates) {
    ;(excDowMap[edt.exception_id] ??= {})[edt.day_of_week] = edt
  }

  return function specialDay(date) {
    // Priority 1: named exception (array is already sorted highest-priority first)
    const exc = exceptions.find(e => e.date_from <= date && date <= e.date_to)
    if (exc?.is_closed) return { is_open: false }           // whole period explicitly closed
    const day = exc && excDowMap[exc.id]?.[dowOf(date)]
    if (day) return { is_open: day.is_open, exception_day: day.id }
    // An exception with nothing for that weekday falls through to priority 2: a single-date override
    const o = overrideByDate[date]
    return o ? { is_open: o.is_open, override: o.id } : null
  }
}

// JS getUTCDay(): 0=Sun … 6=Sat, the same as PostgreSQL EXTRACT(DOW)
const dowOf = date => new Date(date + 'T12:00:00Z').getUTCDay()

/**
 * Determine which dates in `dates` the venue is actually open, applying the
 * same priority resolution as /schedule/sittings-for-date: the special days
 * (loadSpecialDays()), then the weekly templates.
 * Returns the subset of `dates` (in original order) where the venue has sittings.
 * Must be called from inside a withTenant callback.
 */
export async function resolveOpenDaysForWeek(tx, tenantId, venueId, dates) {
  const [specialDay, templates] = await Promise.all([
    loadSpecialDays(tx, tenantId, venueId, dates[0], dates[dates.length - 1]),
    tx`
      SELECT day_of_week, is_open
        FROM venue_schedule_templates
       WHERE venue_id  = ${venueId}
         AND tenant_id = ${tenantId}
    `,
  ])
  const templateByDow = Object.fromEntries(templates.map(t => [t.day_of_week, t.is_open]))
  return dates.filter(date => {
    const special = specialDay(date)
    return special ? special.is_open : templateByDow[dowOf(date)]
  })
}

/**
 * The dates in `dates` with an exception or an override, with their hours:
 * [{ date, hours: [{ opens_at, closes_at }], usual }] (HH:MM), hours empty when
 * the venue is closed; usual when they are the weekday's own hours in the
 * weekly template. An open day with no sittings is closed, as
 * /schedule/sittings-for-date has it. The name of an exception is staff's own
 * words, so it isn't given. Must be called from inside a withTenant callback.
 */
export async function specialDayHours(tx, tenantId, venueId, dates) {
  const specialDay = await loadSpecialDays(tx, tenantId, venueId, dates[0], dates[dates.length - 1])
  const days = dates.map(date => ({ date, special: specialDay(date) })).filter(d => d.special)
  const idsOf = key => [...new Set(days.filter(d => d.special.is_open).map(d => d.special[key]).filter(Boolean))]
  const [excIds, overrideIds] = [idsOf('exception_day'), idsOf('override')]
  const [ofExceptions, ofOverrides, ofWeek] = await Promise.all([
    excIds.length ? tx`
      SELECT template_id AS id, opens_at::text, closes_at::text FROM exception_sittings
       WHERE template_id = ANY(${excIds}::uuid[]) AND tenant_id = ${tenantId} ORDER BY opens_at` : [],
    overrideIds.length ? tx`
      SELECT override_id AS id, opens_at::text, closes_at::text FROM override_sittings
       WHERE override_id = ANY(${overrideIds}::uuid[]) AND tenant_id = ${tenantId} ORDER BY opens_at` : [],
    days.length ? tx`
      SELECT t.day_of_week AS id, s.opens_at::text, s.closes_at::text
        FROM venue_schedule_templates t
        JOIN venue_sittings s ON s.template_id = t.id
       WHERE t.venue_id = ${venueId} AND t.tenant_id = ${tenantId} AND t.is_open
       ORDER BY s.opens_at` : [],
  ])
  const hoursOf = {}
  for (const s of [...ofExceptions, ...ofOverrides, ...ofWeek]) {
    ;(hoursOf[s.id] ??= []).push({ opens_at: s.opens_at.slice(0, 5), closes_at: s.closes_at.slice(0, 5) })
  }
  return days.map(({ date, special }) => {
    const hours = (special.is_open && hoursOf[special.exception_day || special.override]) || []
    return { date, hours, usual: JSON.stringify(hours) === JSON.stringify(hoursOf[dowOf(date)] || []) }
  })
}

/**
 * Like resolveOpenDaysForWeek(), but returns null when the venue has no
 * weekly schedule at all: an unscheduled venue is treated as open every
 * day rather than closed every day. `dates` must be consecutive.
 */
export async function openDatesOrNull(tx, tenantId, venueId, dates) {
  const [{ n }] = await tx`
    SELECT count(*)::int AS n FROM venue_schedule_templates
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}
  `
  return n > 0 ? resolveOpenDaysForWeek(tx, tenantId, venueId, dates) : null
}

/** Whether the tenant's H&S checks follow venue opening days (tenants.hs_follow_opening_days). */
export async function hsFollowsOpeningDays(tx, tenantId) {
  const [t] = await tx`SELECT hs_follow_opening_days FROM tenants WHERE id = ${tenantId}`
  return !!t?.hs_follow_opening_days
}

/**
 * The dates in `dates` on which H&S checks are not required for the venue:
 * the tenant follows opening days and the venue is closed. Empty when the
 * setting is off or the venue has no schedule. Pass `follows` when the
 * caller has already read the setting (saves a query per venue).
 */
export async function hsClosedDates(tx, tenantId, venueId, dates, follows) {
  if (!(follows ?? await hsFollowsOpeningDays(tx, tenantId))) return new Set()
  const open = await openDatesOrNull(tx, tenantId, venueId, dates)
  if (!open) return new Set()
  const openSet = new Set(open)
  return new Set(dates.filter(d => !openSet.has(d)))
}
