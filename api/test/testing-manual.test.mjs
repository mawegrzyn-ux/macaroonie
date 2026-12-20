// Manual checks on the Testing page (docs/TESTING.md Part 2, step C3;
// routes/testing.js, services/testingManual.js): the registry's manual checks
// listed, a run recorded with evidence files made here (a small PNG drawn in
// code, a tiny JSON file), the refusals (too many files, too big, the wrong
// type, a web page or an SVG renamed .png, an unknown check), who may record,
// correct, delete and open evidence, a correction made on an older version of
// the run, and the files on disk. A save never counts the changes: it answers
// with them as stored, and the job's refresh counts them. The list is made
// from this checkout's own registry on disk; its changes since the last run
// are counted on this checkout's git history (only the head is asked about
// here: CI's checkout has one commit; services' counting is tested on a small
// repository in testing-manual-due.test.mjs).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { refreshTestList, checkedOut } from '../src/services/testingList.js'
import { refreshManualDue, ENDINGS, ACCEPT, EVIDENCE_WORDS } from '../src/services/testingManual.js'
import { listTests } from '../../scripts/testing/catalogue.mjs'
import { env } from '../src/config/env.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = '/api/platform/testing'
const OTHER_ADMIN = 'test-platform-admin-2'
const CHECK = 'hub-printer-trial'
const folderOf = id => path.join(path.resolve(env.PRIVATE_DIR), 'testing', 'manual', String(id))

/** A PNG of w x h pixels of one colour, drawn here: never a real picture. */
function png(w, h, [r, g, b]) {
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3)
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0)),
  ])
}
const PICTURE = png(4, 3, [40, 120, 200])
const RESULT_JSON = Buffer.from(JSON.stringify({ ok: true, made_up: 'for this test' }))
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n')

let ids, head

/** A multipart form: fields (strings) and files ({ name, filename, data, type }), in order. */
function form(parts) {
  const boundary = '----manual' + Math.random().toString(16).slice(2)
  const chunks = []
  for (const p of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`))
    if (p.filename !== undefined) {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name || 'evidence'}"; filename="${p.filename}"\r\nContent-Type: ${p.type || 'application/octet-stream'}\r\n\r\n`), p.data)
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${p.name}"\r\n\r\n${p.value}`))
    }
    chunks.push(Buffer.from('\r\n'))
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  return { payload: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` }
}

/** A multipart call as someone (sub null: signed out). */
async function sendForm(method, url, sub, parts, tenantId = null) {
  const f = form(parts)
  const res = await (await getApp()).inject({
    method, url, payload: f.payload,
    headers: {
      ...(sub ? { authorization: 'Bearer test:' + sub } : {}), ...(tenantId ? { 'x-tenant-id': tenantId } : {}),
      'content-type': f.type, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, headers: res.headers, body: res.rawPayload }
}

const record = (over = {}) => ({ result: 'passed', tested_kind: 'commit', tested: head, place: 'Test bench, TM-m30', notes: 'Made up for the test.', ...over })
const recordField = over => ({ name: 'record', value: JSON.stringify(record(over)) })
const admin = () => as(PLATFORM, null)
const runsOnDisk = async () => (await sql`SELECT count(*)::int AS n FROM test_manual_runs`)[0].n
const folders = () => { try { return fs.readdirSync(path.join(path.resolve(env.PRIVATE_DIR), 'testing', 'manual')).sort() } catch { return [] } }

before(async () => {
  ids = await resetAndSeed()
  await sql`INSERT INTO platform_admins (auth0_user_id, email, is_active) VALUES (${OTHER_ADMIN}, 'test-platform-admin-2@test.local', true)`
  fs.rmSync(path.join(path.resolve(env.PRIVATE_DIR), 'testing', 'manual'), { recursive: true, force: true })
  // The list from this checkout's registry as it is on disk.
  head = checkedOut(REPO).commit
  assert.match(head || '', /^[0-9a-f]{40}$/, 'a git checkout')
  const made = await refreshTestList({ root: REPO, list: () => listTests({ root: REPO }) })
  assert.equal(made.listed, head)
})
after(async () => {
  fs.rmSync(path.join(path.resolve(env.PRIVATE_DIR), 'testing', 'manual'), { recursive: true, force: true })
  await closeApp()
})

test('GET manual lists the registry\'s manual checks: steps, proof, areas, evidence, status; never run', async () => {
  const r = await ok(admin().get(BASE + '/manual'))
  assert.equal(r.list.commit, head)
  const ids = r.checks.map(c => c.id)
  for (const id of ['hub-printer-trial', 'hub-offline-trial', 'terminal-sync-trial', 'android-hub-trials', 'ordering-devices', 'report-timings',
    'sim-acceptance', 'office-app-phone', 'player-app-phone', 'browser-check-run', 'pepper-eval-live', 'smart-report-run', 'forecast-notes-run']) {
    assert.ok(ids.includes(id), id + ' is listed')
  }
  assert.ok(!r.checks.some(c => /trials$/.test(c.id) && c.id !== 'android-hub-trials'), 'the trials are folded into the manual checks')
  const printer = r.checks.find(c => c.id === CHECK)
  assert.equal(printer.status, 'ready')
  assert.equal(printer.tool, 'printer-trial')
  assert.deepEqual(printer.areas, ['hub', 'till'])
  assert.ok(printer.steps.length >= 5)
  assert.match(printer.proves, /kitchen ticket and a receipt/)
  assert.match(printer.evidence, /photo/i)
  assert.equal(printer.last, null)
  assert.deepEqual(printer.runs, [])
  assert.equal(printer.due.state, 'pending', 'not counted before the job or a save')
  assert.equal(r.checks.find(c => c.id === 'office-app-phone').status, 'to-write')
  assert.deepEqual(r.checks.find(c => c.id === 'office-app-phone').steps, [])
  assert.equal(r.checks.find(c => c.id === 'android-hub-trials').status, 'not-built')
  assert.equal(r.checks.find(c => c.id === 'android-hub-trials').steps.length, 7)
  assert.deepEqual(r.limits, { files: 10, bytes: 10 * 1024 * 1024, keep_months: 13, runs_shown: 20, endings: ENDINGS, accept: ACCEPT, kinds: EVIDENCE_WORDS })
  // The panel's first look at a file reads what evidence may be from here, never a list of its own.
  for (const e of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf', 'json', 'txt', 'log']) assert.ok(r.limits.endings.includes(e), e)
  assert.match(r.limits.accept, /image\/png/)
  assert.match(r.limits.accept, /\.log/)

  // The job's count: never run, and a check that counts no areas says why.
  await refreshManualDue({ root: REPO })
  const again = await ok(admin().get(BASE + '/manual'))
  const due = id => again.checks.find(c => c.id === id).due
  assert.deepEqual([due(CHECK).state, due(CHECK).headline, due(CHECK).stale], ['never', 'Never run', false])
  assert.equal(due('browser-check-run').state, 'no_areas')
  assert.match(due('browser-check-run').note, /for each change to a screen/)
})

let run, pictureId, jsonId

test('a platform admin records a run with two small evidence files; they are kept privately under the run\'s folder', async () => {
  const res = await sendForm('POST', BASE + `/manual/${CHECK}/runs`, PLATFORM, [
    recordField(),
    { filename: 'ticket photo.png', data: PICTURE, type: 'image/png' },
    { filename: 'result.json', data: RESULT_JSON, type: 'application/json' },
  ])
  assert.equal(res.status, 201, JSON.stringify(res.json))
  run = res.json.run
  assert.equal(run.check_id, CHECK)
  assert.equal(run.result, 'passed')
  assert.equal(run.tested, head)
  assert.equal(run.place, 'Test bench, TM-m30')
  assert.equal(run.recorded_by, 'test-platform-admin@test.local')
  assert.equal(run.mine, true)
  assert.deepEqual(run.evidence.map(f => [f.name, f.size, f.type]), [
    ['ticket photo.png', PICTURE.length, 'image/png'], ['result.json', RESULT_JSON.length, 'application/json'],
  ])
  pictureId = run.evidence[0].id
  jsonId = run.evidence[1].id
  // On disk: the run's own folder, files named by their ids, readable by the API's user only.
  const files = fs.readdirSync(folderOf(run.id)).sort()
  assert.deepEqual(files, [pictureId + '.png', jsonId + '.json'].sort())
  assert.equal(fs.statSync(path.join(folderOf(run.id), pictureId + '.png')).mode & 0o777, 0o600)
  assert.deepEqual(fs.readFileSync(path.join(folderOf(run.id), pictureId + '.png')), PICTURE)
  // The save never counts: its answer is the count as stored, which was made
  // for no run, so it is not shown until the job counts again.
  assert.equal(res.json.due.state, 'pending')
  assert.equal(res.json.due.stale, true)
  assert.equal(res.json.due.changes, null)

  const list = await ok(admin().get(BASE + '/manual'))
  const printer = list.checks.find(c => c.id === CHECK)
  assert.equal(printer.last.id, run.id)
  assert.equal(printer.runs_total, 1)
  assert.equal(printer.due.state, 'pending')
  assert.equal(printer.due.stale, true)
  // The job's refresh counts it: the head itself was tested, so none.
  await refreshManualDue({ root: REPO })
  const counted = (await ok(admin().get(BASE + '/manual'))).checks.find(c => c.id === CHECK).due
  assert.deepEqual([counted.state, counted.changes, counted.headline, counted.stale], ['counted', 0, 'No changes since last run', false])
})

test('a run can be recorded with no files, as JSON; the record is checked in words', async () => {
  const r = await admin().post(BASE + '/manual/report-timings/runs', record({ tested_kind: 'app', tested: '1.4.0', place: null, notes: null, result: 'partly' }))
  assert.equal(r.status, 201, JSON.stringify(r.json))
  assert.deepEqual(r.json.run.evidence, [])
  assert.equal(r.json.due.state, 'pending')
  await refreshManualDue({ root: REPO })
  const due = (await ok(admin().get(BASE + '/manual'))).checks.find(c => c.id === 'report-timings').due
  assert.equal(due.by_date, true)
  assert.match(due.note, /an app version/)
  const refused = async (body, words) => {
    const x = await admin().post(BASE + '/manual/report-timings/runs', body)
    assert.equal(x.status, 422, JSON.stringify(x.json))
    assert.match(x.json.error, words)
  }
  await refused(record({ tested: 'not a commit' }), /A commit is 7 to 40 letters and digits/)
  await refused(record({ result: 'fine' }), /Pick a result/)
  await refused(record({ tested: '' }), /Say what was tested/)
  const { notes, ...noNotes } = record()
  await refused(noNotes, /Required|notes/i)
  await refused({ ...record(), recorded_by: 'someone else' }, /fields it shouldn't: recorded_by/)
  // A commit is kept in small letters.
  const upper = await ok(admin().post(BASE + '/manual/report-timings/runs', record({ tested: head.toUpperCase() })))
  assert.equal(upper.run.tested, head)
})

test('evidence is served only to platform admins, with its own type, never sniffed or run, and no path leaves the run\'s folder', async () => {
  const pic = await admin().get(BASE + `/manual/runs/${run.id}/evidence/${pictureId}`)
  assert.equal(pic.status, 200)
  assert.equal(pic.headers['content-type'], 'image/png')
  assert.match(pic.headers['content-disposition'], /^inline; filename="ticket photo\.png"/)
  assert.equal(pic.headers['x-content-type-options'], 'nosniff')
  assert.equal(pic.headers['content-security-policy'], "default-src 'none'; sandbox")
  assert.equal(pic.headers['cache-control'], 'private, no-store')
  assert.equal(Number(pic.headers['content-length']), PICTURE.length)
  const json = await admin().get(BASE + `/manual/runs/${run.id}/evidence/${jsonId}`)
  assert.equal(json.status, 200)
  assert.equal(json.headers['content-type'], 'application/json')
  assert.match(json.headers['content-disposition'], /^attachment; filename="result\.json"/)
  assert.equal(json.body, RESULT_JSON.toString())

  for (const url of [
    `/manual/runs/${run.id}/evidence/00000000-0000-4000-8000-000000000000`,
    `/manual/runs/${run.id}/evidence/..%2F..%2F..%2Fetc%2Fpasswd`,
    `/manual/runs/${run.id}/evidence/${pictureId}.png`,
    `/manual/runs/..%2F${run.id}/evidence/${pictureId}`,
    `/manual/runs/abc/evidence/${pictureId}`,
    `/manual/runs/${run.id + 1000}/evidence/${pictureId}`,
  ]) {
    const r = await admin().get(BASE + url)
    assert.equal(r.status, 404, url)
  }
})

test('refusals: an 11th file, a file over 10 MB, a type evidence can\'t be, a web page or an SVG renamed .png, an unknown check', async () => {
  const before = await runsOnDisk()
  const foldersBefore = folders()
  const refused = async (parts, status, words, url = BASE + `/manual/${CHECK}/runs`) => {
    const r = await sendForm('POST', url, PLATFORM, parts)
    assert.equal(r.status, status, JSON.stringify(r.json))
    assert.match(r.json.error, words)
  }
  const eleven = Array.from({ length: 11 }, (_, i) => ({ filename: `shot-${i + 1}.png`, data: png(2, 2, [i * 20, 0, 0]), type: 'image/png' }))
  await refused([recordField(), ...eleven], 413, /Up to 10 files a run/)
  await refused([recordField(), { filename: 'big.txt', data: Buffer.alloc(10 * 1024 * 1024 + 1, 0x61), type: 'text/plain' }], 413, /"big\.txt" is over 10 MB/)
  await refused([recordField(), { filename: 'tool.exe', data: Buffer.from('MZ\x90\x00'), type: 'application/octet-stream' }], 415, /evidence is a photo or screenshot/)
  await refused([recordField(), { filename: 'page.html', data: Buffer.from('<!doctype html><script>alert(1)</script>'), type: 'text/html' }], 415, /evidence is a photo or screenshot/)
  await refused([recordField(), { filename: 'photo.png', data: Buffer.from('<!doctype html><html><script>alert(1)</script></html>'), type: 'image/png' }], 415, /web page or an SVG/)
  await refused([recordField(), { filename: 'photo.png', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), type: 'image/png' }], 415, /web page or an SVG/)
  await refused([recordField(), { filename: 'notes.txt', data: Buffer.from('\n  <?xml version="1.0"?><svg/>'), type: 'text/plain' }], 415, /web page or an SVG/)
  await refused([recordField(), { filename: 'photo.png', data: Buffer.from('just some words'), type: 'image/png' }], 415, /named \.png but holds plain text/)
  await refused([recordField(), { filename: 'report.pdf', data: PICTURE, type: 'application/pdf' }], 415, /named \.pdf but holds a PNG picture/)
  await refused([recordField(), { filename: 'result.json', data: Buffer.from('{ not json'), type: 'application/json' }], 415, /isn't valid JSON/)
  await refused([recordField(), { filename: 'blank.png', data: Buffer.alloc(0), type: 'image/png' }], 422, /is empty/)
  await refused([{ filename: 'first.png', data: PICTURE }, recordField()], 400, /Send the record before its files/)
  await refused([recordField(), { name: 'file', filename: 'x.png', data: PICTURE }], 400, /evidence field/)
  await refused([recordField({ result: 'great' }), { filename: 'x.png', data: PICTURE }], 422, /Pick a result/)
  await refused([recordField()], 404, /No such manual check/, BASE + '/manual/no-such-check/runs')
  await refused([recordField()], 404, /No such manual check/, BASE + '/manual/' + encodeURIComponent('../../etc') + '/runs')
  // A plain .txt and a .log of text are fine, as is a PDF; text that is JSON
  // named .txt stays text. Text saved as UTF-16 (Windows' "Unicode", with its
  // byte order mark) is kept as UTF-8, so it opens as it was written.
  const UTF16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Printer log: caf\u00e9 ticket ok\r\n', 'utf16le')])
  const fine = await sendForm('POST', BASE + `/manual/${CHECK}/runs`, PLATFORM, [
    recordField({ result: 'failed' }),
    { filename: 'output.txt', data: Buffer.from('ok 1 - printed\n'), type: 'text/plain' },
    { filename: 'run.log', data: RESULT_JSON, type: 'text/plain' },
    { filename: 'ticket.pdf', data: PDF, type: 'application/pdf' },
    { filename: 'windows.txt', data: UTF16, type: 'text/plain' },
  ])
  assert.equal(fine.status, 201, JSON.stringify(fine.json))
  assert.deepEqual(fine.json.run.evidence.map(f => f.type), ['text/plain; charset=utf-8', 'text/plain; charset=utf-8', 'application/pdf', 'text/plain; charset=utf-8'])
  const utf8 = Buffer.from('Printer log: caf\u00e9 ticket ok\r\n', 'utf8')
  assert.equal(fine.json.run.evidence[3].size, utf8.length)
  const asText = await admin().get(BASE + `/manual/runs/${fine.json.run.id}/evidence/${fine.json.run.evidence[3].id}`)
  assert.equal(asText.body, utf8.toString('utf8'))
  // Nothing refused left a row or a folder behind.
  assert.equal(await runsOnDisk(), before + 1)
  assert.deepEqual(folders(), [...foldersBefore, String(fine.json.run.id)].sort())
  // The PDF is an attachment, never shown inline.
  const pdf = await admin().get(BASE + `/manual/runs/${fine.json.run.id}/evidence/${fine.json.run.evidence[2].id}`)
  assert.match(pdf.headers['content-disposition'], /^attachment;/)
})

test('a tenant\'s owner, another tenant\'s owner and a signed-out caller are refused on every manual route', async () => {
  const calls = [
    ['GET', BASE + '/manual'],
    ['POST', BASE + `/manual/${CHECK}/runs`],
    ['PATCH', BASE + `/manual/runs/${run.id}`],
    ['DELETE', BASE + `/manual/runs/${run.id}`],
    ['GET', BASE + `/manual/runs/${run.id}/evidence/${pictureId}`],
  ]
  for (const [method, url] of calls) {
    const owner = await as(A.owner, ids.a).request(method, url, method === 'GET' ? undefined : record({ keep: [] }))
    assert.equal(owner.status, 403, `${method} ${url} as a tenant owner`)
    const other = await as(B.owner, ids.b).request(method, url, method === 'GET' ? undefined : record({ keep: [] }))
    assert.equal(other.status, 403, `${method} ${url} as another tenant's owner`)
    const nobody = await as(null, null).request(method, url, method === 'GET' ? undefined : record({ keep: [] }))
    assert.equal(nobody.status, 401, `${method} ${url} signed out`)
  }
  // Multipart too, as a tenant's owner: refused before a file is read.
  const owner = await sendForm('POST', BASE + `/manual/${CHECK}/runs`, A.owner, [recordField(), { filename: 'x.png', data: PICTURE }], ids.a)
  assert.equal(owner.status, 403)
  // Nothing changed.
  const r = await ok(admin().get(BASE + `/manual`))
  assert.equal(r.checks.find(c => c.id === CHECK).runs.find(x => x.id === run.id).evidence.length, 2)
})

test('a correction: by the person who recorded it; by another admin only with confirm; the whole record each time', async () => {
  // The page loaded the run: its version goes back with the correction.
  const loaded = (await ok(admin().get(BASE + '/manual'))).checks.find(c => c.id === CHECK).runs.find(x => x.id === run.id)
  assert.equal(loaded.version, run.version)
  assert.equal(loaded.version, new Date(run.recorded_at).toISOString())
  // The version is asked for, and a file named twice is refused, before anything changes.
  const noVersion = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...record(), keep: [pictureId] })
  assert.equal(noVersion.status, 422)
  assert.match(noVersion.json.error, /Say which version of the run/)
  const twice = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...record(), version: loaded.version, keep: [pictureId, pictureId] })
  assert.equal(twice.status, 422)
  assert.match(twice.json.error, /named twice/)
  // The recorder drops the JSON and changes the result: the file goes from disk.
  const mine = await ok(admin().patch(BASE + `/manual/runs/${run.id}`, { ...record({ result: 'partly', notes: 'Cut was late.' }), version: loaded.version, keep: [pictureId] }))
  assert.equal(mine.run.result, 'partly')
  assert.equal(mine.run.notes, 'Cut was late.')
  assert.deepEqual(mine.run.evidence.map(f => f.id), [pictureId])
  assert.equal(mine.run.corrected_by, 'test-platform-admin@test.local')
  assert.notEqual(mine.run.version, loaded.version, 'a correction makes a new version')
  assert.ok(!fs.existsSync(path.join(folderOf(run.id), jsonId + '.json')), 'the dropped file is removed')
  // The whole record: a field left out is refused.
  const { place, ...noPlace } = record()
  const partial = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...noPlace, version: mine.run.version, keep: [pictureId] })
  assert.equal(partial.status, 422)
  const noKeep = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...record(), version: mine.run.version })
  assert.equal(noKeep.status, 422)
  assert.match(noKeep.json.error, /Say which files the run keeps/)
  const strange = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...record(), version: mine.run.version, keep: [jsonId] })
  assert.equal(strange.status, 422)
  assert.match(strange.json.error, /not one of this run's/)

  // A correction made on the version the page loaded before the one above
  // would undo it (and drop a file it no longer names): refused, nothing changes.
  const stale = await admin().patch(BASE + `/manual/runs/${run.id}`, { ...record({ result: 'passed', place: 'Somewhere else' }), version: loaded.version, keep: [pictureId] })
  assert.equal(stale.status, 409)
  assert.equal(stale.json.code, 'changed')
  assert.match(stale.json.error, /^You corrected this run at \d\d:\d\d, after this page loaded it/)
  const [kept] = await sql`SELECT result, place FROM test_manual_runs WHERE id = ${run.id}`
  assert.deepEqual([kept.result, kept.place], ['partly', 'Test bench, TM-m30'])
  assert.ok(fs.existsSync(path.join(folderOf(run.id), pictureId + '.png')))

  // Another platform admin: refused without confirm, nothing changed.
  const other = as(OTHER_ADMIN, null)
  const otherStale = await other.patch(BASE + `/manual/runs/${run.id}`, { ...record({ result: 'failed' }), version: loaded.version, keep: [pictureId], confirm: true })
  assert.equal(otherStale.status, 409)
  assert.equal(otherStale.json.code, 'changed')
  assert.match(otherStale.json.error, /^test-platform-admin@test\.local corrected this run at/)
  const refused = await other.patch(BASE + `/manual/runs/${run.id}`, { ...record({ result: 'failed' }), version: mine.run.version, keep: [pictureId] })
  assert.equal(refused.status, 409)
  assert.equal(refused.json.code, 'confirm_needed')
  assert.match(refused.json.error, /test-platform-admin@test\.local recorded this run/)
  const still = await ok(admin().get(BASE + '/manual'))
  assert.equal(still.checks.find(c => c.id === CHECK).runs.find(x => x.id === run.id).result, 'partly')
  const view = still.checks.find(c => c.id === CHECK).runs.find(x => x.id === run.id)
  assert.equal(view.mine, true)

  // With confirm, and a new file added in the same call (multipart).
  const confirmed = await sendForm('PATCH', BASE + `/manual/runs/${run.id}`, OTHER_ADMIN, [
    { name: 'record', value: JSON.stringify({ ...record({ result: 'failed' }), version: mine.run.version, keep: [pictureId], confirm: true }) },
    { filename: 'second look.png', data: png(3, 3, [0, 200, 0]), type: 'image/png' },
  ])
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.json))
  assert.equal(confirmed.json.run.result, 'failed')
  assert.equal(confirmed.json.run.corrected_by, 'test-platform-admin-2@test.local')
  assert.equal(confirmed.json.run.mine, false)
  assert.deepEqual(confirmed.json.run.evidence.map(f => f.name), ['ticket photo.png', 'second look.png'])
  assert.equal(fs.readdirSync(folderOf(run.id)).length, 2)
  // A file refused in a correction leaves the run as it was.
  const bad = await sendForm('PATCH', BASE + `/manual/runs/${run.id}`, PLATFORM, [
    { name: 'record', value: JSON.stringify({ ...record(), version: confirmed.json.run.version, keep: [pictureId] }) },
    { filename: 'ok.png', data: png(2, 2, [1, 2, 3]), type: 'image/png' },
    { filename: 'page.png', data: Buffer.from('<html></html>'), type: 'image/png' },
  ])
  assert.equal(bad.status, 415)
  assert.equal(fs.readdirSync(folderOf(run.id)).length, 2, 'the file written before the refusal is removed')
  const [row] = await sql`SELECT result, jsonb_array_length(evidence) AS n FROM test_manual_runs WHERE id = ${run.id}`
  assert.deepEqual([row.result, row.n], ['failed', 2])
})

test('a correction keeps a run to 10 files', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ filename: `shot-${i + 1}.png`, data: png(2, 2, [0, i * 20, 0]), type: 'image/png' }))
  const full = await sendForm('POST', BASE + `/manual/${CHECK}/runs`, PLATFORM, [recordField(), ...ten])
  assert.equal(full.status, 201, JSON.stringify(full.json))
  assert.equal(full.json.run.evidence.length, 10)
  const more = await sendForm('PATCH', BASE + `/manual/runs/${full.json.run.id}`, PLATFORM, [
    { name: 'record', value: JSON.stringify({ ...record(), version: full.json.run.version, keep: full.json.run.evidence.map(f => f.id) }) },
    { filename: 'eleventh.png', data: PICTURE, type: 'image/png' },
  ])
  assert.equal(more.status, 413)
  assert.match(more.json.error, /Up to 10 files a run: this one would have 11/)
  assert.equal(fs.readdirSync(folderOf(full.json.run.id)).length, 10)
})

test('delete: another admin only with confirm; the run\'s folder goes with it', async () => {
  const other = as(OTHER_ADMIN, null)
  const refused = await other.delete(BASE + `/manual/runs/${run.id}`, {})
  assert.equal(refused.status, 409)
  assert.equal(refused.json.code, 'confirm_needed')
  assert.ok(fs.existsSync(folderOf(run.id)))
  const done = await ok(other.delete(BASE + `/manual/runs/${run.id}`, { confirm: true }))
  assert.equal(done.deleted, run.id)
  assert.ok(!fs.existsSync(folderOf(run.id)), 'its folder is removed')
  assert.equal((await sql`SELECT count(*)::int AS n FROM test_manual_runs WHERE id = ${run.id}`)[0].n, 0)
  assert.equal((await admin().get(BASE + `/manual/runs/${run.id}/evidence/${pictureId}`)).status, 404)
  assert.equal((await admin().delete(BASE + `/manual/runs/${run.id}`, { confirm: true })).status, 404)
  // The recorder deletes their own without confirm.
  const own = await ok(admin().post(BASE + '/manual/sim-acceptance/runs', record()))
  assert.equal((await admin().delete(BASE + `/manual/runs/${own.run.id}`)).status, 200)
})
