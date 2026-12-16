#!/usr/bin/env node
// scripts/forecast-notes-check.js
//
// Pepper's weekly notes on one venue's week against the live model (the
// forecast area, step F5; docs/FORECAST.md 5.9): run by hand before relying
// on the notes, and read what comes back. It is a real model call, counted
// towards the group's monthly AI allowance (no person's share), and it does
// what Ask Pepper does: it keeps a notes row and, when the rules keep an
// adjustment, makes Pepper's figures for the week again.
//
//   cd api && set -a; source .env; set +a
//   node scripts/forecast-notes-check.js --tenant <slug or id> --venue <name or id> [--week YYYY-MM-DD]
//
//   --week   any day of the week (default: next week)
//
// Prints the summary, the day notes, the flags, the adjustments kept with
// their cause and those the rules left out with why. Exits 1 when the call
// fails or an adjustment kept names the weather or the bookings.

import { sql, systemSql, reportSql, withTenant } from '../src/config/db.js'
import { pepperOn } from '../src/services/aiJson.js'
import { writeNotes } from '../src/services/forecastNotesSvc.js'
import { venueTradingDay } from '../src/services/stockSvc.js'
import { addDays, mondayOf } from '../../shared/reports/period.js'
import { causeWords } from '../../shared/salesForecast.js'

const argv = process.argv.slice(2)
const opt = name => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined)
const end = async code => {
  await Promise.allSettled([sql, systemSql, reportSql].map(pool => pool.end({ timeout: 2 })))
  process.exit(code)
}

async function main() {
  const [t] = await systemSql`SELECT id, name FROM tenants WHERE slug = ${opt('--tenant') || ''} OR id::text = ${opt('--tenant') || ''} LIMIT 1`
  if (!t) { console.error('Name the group: --tenant <slug or id>'); return end(2) }
  const key = opt('--venue') || ''
  const [v] = await withTenant(t.id, tx => tx`
    SELECT v.id, v.name, v.timezone, ps.day_starts_at FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${t.id} AND (v.id::text = ${key} OR lower(v.name) = lower(${key})) LIMIT 1`)
  if (!v) { console.error('Name the venue: --venue <name or id>'); return end(2) }
  const week = opt('--week') ? mondayOf(opt('--week')) : addDays(mondayOf(venueTradingDay(v, new Date())), 7)
  try { await pepperOn(t.id) } catch (e) { console.error(e.message); return end(2) }

  console.log(`${t.name}, ${v.name}, week of ${week}: one model call.\n`)
  const started = Date.now()
  let row
  try {
    row = await writeNotes(t.id, v.id, week, { person: null, byName: 'forecast-notes-check' })
  } catch (e) {
    console.error('Failed: ' + (e.statusCode ? e.statusCode + ' ' : '') + e.message)
    return end(1)
  }
  const b = row.body
  console.log(`Summary (${((Date.now() - started) / 1000).toFixed(1)}s):\n  ${b.summary}\n`)
  for (const d of b.days) console.log(`  ${d.day}  ${d.note}`)
  console.log('\nWhat the numbers can\'t know:')
  for (const f of b.flags) console.log(`  ${f.day}  [${f.kind}] ${f.text}`)
  console.log('\nKept:')
  for (const a of b.adjustments) console.log(`  ${a.day}  ${a.pct > 0 ? '+' : ''}${a.pct}% ${a.channel}: ${a.reason} (${causeWords(a.cause)})`)
  console.log('\nLeft out:')
  for (const a of row.left_out) console.log(`  ${a.day}  ${a.pct}% ${a.channel}: ${a.reason} [${a.because}] -> ${a.why}`)
  console.log('\nLearning: ' + (b.learning || '(none)'))
  const bad = b.adjustments.filter(a => /weather|rain|booking|covers/i.test(a.reason))
  if (bad.length) console.log(`\n${bad.length} kept adjustment(s) read as the weather or the bookings: look at them.`)
  return end(bad.length ? 1 : 0)
}

main().catch(e => { console.error(e); return end(1) })
