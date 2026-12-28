// The estimate files (docs/claude/estimates/README.md): one small file per
// piece of work, so two pull requests never edit the same one. This is the one
// reader of them: scripts/testing/estimates.mjs prints them, and
// shared/test/estimates.test.mjs reads every file in the folder in CI.
// Plain functions, no file access.

/** YYYY-MM-DD-<area>-<slug>.md, in lower case letters, digits and hyphens. */
export const ESTIMATE_NAME = /^(\d{4}-\d{2}-\d{2})-([a-z0-9-]+)\.md$/

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'unknown']

const minutes = text => {
  const m = /^(\d+)(?: to (\d+))? min$/.exec(text)
  if (!m) return null
  const from = Number(m[1])
  const to = Number(m[2] ?? m[1])
  return to >= from ? { from, to } : null
}
const moment = text => (MOMENT.test(text) && !Number.isNaN(Date.parse(text)) ? new Date(text).toISOString() : null)
const whole = text => (/^\d+$/.test(text) ? Number(text) : null)

// What each line above the title may hold: how it is read, and the words for one that can't be.
const FIELDS = {
  estimate: { key: 'estimate', read: t => (t === 'none' ? 'none' : minutes(t)), needs: '"40 to 60 min", "20 min", or "none" when none was made' },
  estimated: { key: 'estimatedAt', read: moment, needs: 'a UTC moment, 2026-12-28T17:03Z' },
  started: { key: 'startedAt', read: moment, needs: 'a UTC moment, 2026-12-28T17:03Z' },
  built: { key: 'builtAt', read: moment, needs: 'a UTC moment, 2026-12-28T17:03Z' },
  paused: { key: 'paused', read: t => minutes(t)?.to ?? null, needs: 'minutes, "15 min"' },
  model: { key: 'model', read: t => (/^[a-z0-9][a-z0-9.-]*$/.test(t) ? t : null), needs: "the session's model id, or unknown" },
  effort: { key: 'effort', read: t => (EFFORTS.includes(t) ? t : null), needs: EFFORTS.join(', ') },
  'spec rounds': { key: 'specRounds', read: whole, needs: 'a whole number' },
  'review rounds': { key: 'reviewRounds', read: whole, needs: 'a whole number' },
  findings: { key: 'findings', read: whole, needs: 'a whole number' },
  'built with': { key: 'builtWith', read: t => (ESTIMATE_NAME.test(t) ? t : null), needs: "the other piece's file name" },
  roadmap: { key: 'roadmap', read: t => (/^[a-z0-9-]+(\.[a-z0-9-]+)+(, [a-z0-9-]+(\.[a-z0-9-]+)+)*$/.test(t) ? t.split(', ') : null), needs: 'story ids, "inventory.labels, inventory.production"' }
}
const REQUIRED = ['estimate', 'started', 'model', 'effort']

/**
 * One estimate file. `areas` are the area slugs (docs/claude/areas/), the longest that starts the
 * name after the date being its area. Gives the values, `buildMin` once it is built, and the
 * `problems` in words; a file with none is well formed. One still being built has no `built`.
 */
export function readEstimate (name, text, areas) {
  const problems = []
  const out = { name, date: null, area: null, title: null, notes: '', buildMin: null, problems }
  for (const f of Object.values(FIELDS)) out[f.key] = null

  const n = ESTIMATE_NAME.exec(name)
  if (!n) problems.push('is named YYYY-MM-DD-<area>-<slug>.md, in lower case letters, digits and hyphens')
  else {
    out.date = n[1]
    out.area = [...areas].filter(a => n[2].startsWith(a + '-')).sort((a, b) => b.length - a.length)[0] ?? null
    if (!out.area) problems.push(`has no area after the date: "${n[2]}" starts with none of docs/claude/areas/`)
  }

  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(String(text).replace(/\r\n/g, '\n'))
  if (!m) { problems.push('starts with its values between two lines of ---'); return out }
  const seen = new Set()
  for (const line of m[1].split('\n')) {
    if (!line.trim()) continue
    const at = line.indexOf(':')
    const label = line.slice(0, at).trim()
    const value = line.slice(at + 1).trim()
    const field = at > 0 && Object.hasOwn(FIELDS, label) ? FIELDS[label] : null
    if (!field) { problems.push(`"${line.trim()}" is not one of its lines (${Object.keys(FIELDS).join(', ')})`); continue }
    if (seen.has(label)) { problems.push(`says ${label} twice`); continue }
    seen.add(label)
    if (!value) continue                 // not known yet
    const read = field.read(value)
    if (read === null) { problems.push(`${label}: "${value}" should be ${field.needs}`); continue }
    out[field.key] = read
  }
  for (const label of REQUIRED) {
    if (label === 'started' && out.builtWith) continue   // timed in the other piece's file
    if (out[FIELDS[label].key] === null && !problems.some(p => p.startsWith(label + ':'))) problems.push(`needs ${label}`)
  }
  if (out.estimate === 'none') out.estimate = null

  const body = m[2].trim()
  const title = /^# (.+)/.exec(body)
  if (!title) problems.push('has a title line, "# What it is", under its values')
  else { out.title = title[1].trim(); out.notes = body.slice(title[0].length).trim() }

  if (out.startedAt && out.builtAt) {
    const took = Math.round((Date.parse(out.builtAt) - Date.parse(out.startedAt)) / 60000) - (out.paused ?? 0)
    if (took < 0) problems.push('was built before it started, or paused for longer than it took')
    else out.buildMin = took
  }
  return out
}

/** How a build went against its estimate: under, within or over, or null without both. */
export function againstEstimate ({ estimate, buildMin }) {
  if (!estimate || buildMin === null) return null
  return buildMin < estimate.from ? 'under' : buildMin > estimate.to ? 'over' : 'within'
}
