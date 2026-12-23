// src/services/kioskVisitSql.js
//
// Kiosk visits (kiosk_sessions, migration 208) in SQL: what each figure
// counts, written once for Kiosk analytics' overview (overviewSums() below)
// and the report builder's Kiosk visits (reports/catalogue/kiosks.js).
//
//   VISIT             conditions and values, as the catalogue's templates
//                     ({t} = the visit's row)
//   overviewSums(tx, { where, tz })
//                     the overview's sums over every visit `where` keeps, in
//                     the shape sumJourneys() gives (shared/kioskJourney.js),
//                     for overviewOf() to finish
//
// The visits are added up in the database, not in this process: 200,000
// visits (a venue's 92 days at over 2,000 a day) take 2 to 3 seconds with
// Postgres' two parallel workers, 5 to 6 on one core, and a few rows come
// back; reading them all took 4 seconds, 240 MB and this process with it.
// What makes it quick, so keep it when adding a figure: a visit's summary is
// kept outside its row, and every `summary->...` reads it again, so
// jsonb_to_record() reads it once; and the keys are known lists, each a sum
// of its own, not laid out as rows (that took 7 to 9 seconds). Only the
// dishes have to be laid out. And Postgres' JIT is off for the transaction:
// compiling a hundred small sums took longer than adding them up (4 seconds
// against 2 to 3).

import { STAGES, SCREEN_LABELS, CANCEL_KEYS } from '../../../shared/kioskJourney.js'
import { LANG_CODES } from '../../../shared/kiosk.js'

/** Whether a visit opened a dish, from its stages (a jsonb list). */
const openedDish = stages => `COALESCE(${stages} @> '["item"]'::jsonb, false)`

export const VISIT = {
  ordered: "{t}.outcome = 'ordered'",
  notOrdered: "{t}.outcome <> 'ordered'",
  openedDish: openedDish("{t}.summary->'stages'"),
  lastScreen: "COALESCE({t}.last_screen, 'start')",
  leftValue: '{t}.basket_value_pence > 0',
}

const own = template => template.replaceAll('{t}', 's')
const ORDERED = own(VISIT.ordered)
const NOT_ORDERED = own(VISIT.notOrdered)
const LEFT = NOT_ORDERED + ' AND ' + own(VISIT.leftValue)
const SCREENS = Object.keys(SCREEN_LABELS)

// Dish counts are read as numeric: a summary stored before quantities were made
// whole numbers may hold a fraction, and must not stop the whole report.
const COUNTS = new Set(['qty', 'removed'])

// Each figure: its column in the grouped visits, and what adds it up. Every
// one is a sum, so the groups' figures add up to the whole.
const SUMS = {
  visits: 'count(*)',
  ordered: `count(*) FILTER (WHERE ${ORDERED})`,
  revenue: `sum(s.total_pence) FILTER (WHERE ${ORDERED})`,
  duration_ms: 'sum(s.duration_ms)',
  order_ms: `sum(j.order_ms) FILTER (WHERE ${ORDERED})`,
  order_ms_n: `count(j.order_ms) FILTER (WHERE ${ORDERED})`,
  taps: 'sum(s.taps)',
  dead_taps: 'sum(s.dead_taps)',
  reach: 'count(*) FILTER (WHERE j.reach)',
  allergens: 'count(*) FILTER (WHERE j.allergens)',
  bounced: `count(*) FILTER (WHERE ${NOT_ORDERED} AND NOT ${openedDish('j.stages')})`,
  left_value: `sum(s.basket_value_pence) FILTER (WHERE ${LEFT})`,
  left_n: `count(*) FILTER (WHERE ${LEFT})`,
  ...Object.fromEntries(STAGES.map(k => ['stage_' + k, `count(*) FILTER (WHERE j.stages ? '${k}')`])),
  ...Object.fromEntries(LANG_CODES.map(k => ['lang_' + k, `count(*) FILTER (WHERE j.langs ? '${k}')`])),
  ...Object.fromEntries(CANCEL_KEYS.map(k => ['cancel_' + k, `sum((j.cancels->>'${k}')::${COUNTS.has(k) ? 'numeric' : 'int8'})`])),
  ...Object.fromEntries(SCREENS.flatMap(k => [
    ['screen_' + k, `sum((j.screens->>'${k}')::int8)`],
    ['on_' + k, `count(j.screens->>'${k}')`],
  ])),
}
const COLUMNS = Object.entries(SUMS).map(([k, sql]) => `${sql} AS ${k}`).join(',\n             ')
const TOTALS = Object.keys(SUMS).map(k => `COALESCE(sum(${k}), 0) AS ${k}`).join(', ')

const ITEM_SUMS = ['views', 'view_ms', 'adds', 'qty', 'removed', 'left']

/** { key: total } of the totals named prefix + key, those above 0 only when `some`. */
const keyed = (totals, prefix, keys) => Object.fromEntries(keys.map(k => [k, totals[prefix + k]]))

/**
 * The overview's sums. where: the visits, as a fragment on kiosk_sessions s
 * (tenant, venue, days, and a kiosk's or a design's); tz: the venue's time
 * zone, for the hours. One statement, so every figure is of the same visits
 * while more arrive.
 */
export async function overviewSums(tx, { where, tz }) {
  await tx`SELECT set_config('jit', 'off', true)`
  const [r] = await tx`
    WITH g AS MATERIALIZED (
      SELECT s.device_id, s.outcome, ${tx.unsafe(own(VISIT.lastScreen))} AS last,
             extract(hour FROM s.started_at AT TIME ZONE ${tz})::int AS hour,
             ${tx.unsafe(COLUMNS)}
        FROM kiosk_sessions s
        CROSS JOIN LATERAL jsonb_to_record(s.summary)
             AS j(stages jsonb, langs jsonb, cancels jsonb, screens jsonb, order_ms int8, reach boolean, allergens boolean)
       WHERE ${where}
       GROUP BY 1, 2, 3, 4
    ), i AS MATERIALIZED (
      SELECT e.key AS id, count(*) AS sessions, ${tx.unsafe(ITEM_SUMS.map(k => `COALESCE(sum(x."${k}"), 0) AS "${k}"`).join(', '))},
             max(s.started_at) FILTER (WHERE s.names ? e.key) AS named_at
        FROM kiosk_sessions s
        CROSS JOIN LATERAL jsonb_each(s.summary->'items') e(key, value)
        CROSS JOIN LATERAL jsonb_to_record(e.value) AS x(${tx.unsafe(ITEM_SUMS.map(k => `"${k}" ${COUNTS.has(k) ? 'numeric' : 'int8'}`).join(', '))})
       WHERE ${where}
       GROUP BY 1
    )
    SELECT (SELECT row_to_json(t) FROM (SELECT ${tx.unsafe(TOTALS)} FROM g) t) AS totals,
           (SELECT json_object_agg(t.k, t.n) FROM (SELECT outcome AS k, sum(visits) AS n FROM g GROUP BY 1) t) AS outcomes,
           (SELECT json_object_agg(t.k, t.n) FROM (SELECT last AS k, sum(visits - ordered) AS n FROM g GROUP BY 1 HAVING sum(visits - ordered) > 0) t) AS last,
           (SELECT json_object_agg(t.hour, json_build_object('n', t.n, 'ordered', t.ordered, 'revenue', t.revenue))
              FROM (SELECT hour, sum(visits) AS n, sum(ordered) AS ordered, COALESCE(sum(revenue), 0) AS revenue FROM g GROUP BY 1) t) AS hours,
           (SELECT json_agg(t) FROM (SELECT device_id, sum(visits) AS n, sum(ordered) AS ordered, COALESCE(sum(revenue), 0) AS revenue, sum(duration_ms) AS duration_ms
              FROM g GROUP BY 1) t) AS devices,
           (SELECT json_agg(t) FROM (
              SELECT i.id, n.name, i.sessions, i.views, i.view_ms, i.adds, i.qty, i.removed, i."left"
                FROM i
                LEFT JOIN LATERAL (
                  -- The newest visit's name for the dish: one renamed since shows as it is called now.
                  SELECT s.names->>i.id AS name FROM kiosk_sessions s
                   WHERE ${where} AND s.started_at = i.named_at AND s.names ? i.id
                   ORDER BY s.id DESC LIMIT 1
                ) n ON true) t) AS items`
  const t = r.totals
  return {
    visits: t.visits, duration_ms: t.duration_ms, order_ms: t.order_ms, order_ms_n: t.order_ms_n, taps: t.taps, dead_taps: t.dead_taps,
    reach: t.reach, allergens: t.allergens, bounced: t.bounced, left_value: t.left_value, left_n: t.left_n,
    outcomes: r.outcomes || {},
    last: r.last || {},
    hours: r.hours || {},
    devices: r.devices || [],
    items: r.items || [],
    stages: keyed(t, 'stage_', STAGES),
    langs: keyed(t, 'lang_', LANG_CODES),
    cancels: keyed(t, 'cancel_', CANCEL_KEYS),
    screens: Object.fromEntries(SCREENS.filter(k => t['on_' + k]).map(k => [k, { n: t['on_' + k], ms: t['screen_' + k] }])),
  }
}
