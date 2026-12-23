// Saving a download from the pages in the app (saveCore.js, the bridge's
// files part): a web view can't save a blob: download, so the page hands the
// file to the app, which writes it and opens the share sheet (App.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { bridgeScript, makeHandler, CALLS } from '../bridge.js'
import {
  cleanSave, saveName, saveType, SAVE_MAX_BYTES, SAVE_NAME_MAX, OTHER_TYPE, NOTHING_TO_SAVE, TOO_BIG_TO_SAVE,
} from '../saveCore.js'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
const app = fs.readFileSync(new URL('../App.js', import.meta.url), 'utf8')

/** A page with the bridge on it, wired to an app handler whose files part records what it was given. */
function wire({ allowed = () => true, files } = {}) {
  let handle
  const window = { ReactNativeWebView: { postMessage: data => setTimeout(() => handle(data, 'https://ops.macaroonie.com/mobile/assistant'), 0) } }
  const page = vm.createContext({ window, Promise, setTimeout, JSON, Error })
  vm.runInContext(bridgeScript('9'), page)
  handle = makeHandler({ allowed, run: script => vm.runInContext(script, page), services: { files } })
  return window
}

const csv = Buffer.from('\uFEFFDay,Covers\n2026-12-23,84\n').toString('base64')

test('the page hands a file to the app: name, type and data cross, and the app\'s answer comes back', async () => {
  const saved = []
  const window = wire({ files: { save: async a => { saved.push(cleanSave(a)); return true } } })
  assert.equal(typeof window.MacaroonieOffice.files.save, 'function')
  const ok = await window.MacaroonieOffice.files.save({ name: 'covers.csv', type: 'text/csv;charset=utf-8', dataBase64: csv, extra: 'dropped' })
  assert.equal(ok, true)
  assert.deepEqual(saved, [{ name: 'covers.csv', type: 'text/csv', data: csv }])
})

test('a file the app refuses says why; a page that isn\'t ours gets nothing saved', async () => {
  const window = wire({ files: { save: async a => cleanSave(a) && true } })
  await assert.rejects(window.MacaroonieOffice.files.save({ name: 'x.csv', dataBase64: '' }), { message: NOTHING_TO_SAVE })
  await assert.rejects(window.MacaroonieOffice.files.save({ name: 'x.csv', dataBase64: 'not base64!' }), { message: NOTHING_TO_SAVE })
  let asked = false
  const outside = wire({ allowed: () => false, files: { save: async () => { asked = true } } })
  await assert.rejects(outside.MacaroonieOffice.files.save({ name: 'x.csv', dataBase64: csv }), { message: 'Not on a Macaroonie page.' })
  assert.equal(asked, false)
  assert.equal(typeof CALLS['files.save'], 'function')
})

test('a file\'s name stays inside the app\'s folder, and keeps its extension when cut', () => {
  assert.equal(saveName('pepper-soho-covers-2026-12-23.md'), 'pepper-soho-covers-2026-12-23.md')
  assert.equal(saveName('../../etc/passwd'), 'etc-passwd')
  assert.equal(saveName('..\\..\\secret.txt'), 'secret.txt')
  assert.equal(saveName('.hidden'), 'hidden')
  assert.equal(saveName('a:b*c?"d"<e>|f.csv'), 'a-b-c-d-e-f.csv')
  assert.equal(saveName('line\none\u0000.csv'), 'lineone.csv')
  assert.equal(saveName(''), 'download')
  assert.equal(saveName(null), 'download')
  assert.equal(saveName('...'), 'download')
  const long = saveName('x'.repeat(300) + '.html')
  assert.equal(long.length, SAVE_NAME_MAX)
  assert.ok(long.endsWith('.html'))
})

test('the type the share sheet is told: a known kind without its parameters, else a plain file', () => {
  assert.equal(saveType('text/csv;charset=utf-8'), 'text/csv')
  assert.equal(saveType('IMAGE/PNG'), 'image/png')
  assert.equal(saveType('image/svg+xml'), 'image/svg+xml')
  assert.equal(saveType('text/markdown; charset=utf-8'), 'text/markdown')
  assert.equal(saveType('application/x-msdownload'), OTHER_TYPE)
  assert.equal(saveType(undefined), OTHER_TYPE)
})

test('a file over the limit is refused before it is read', () => {
  const big = 'A'.repeat(Math.ceil((SAVE_MAX_BYTES + 3) * 4 / 3))
  assert.throws(() => cleanSave({ name: 'big.png', type: 'image/png', dataBase64: big }), { message: TOO_BIG_TO_SAVE })
  const fits = cleanSave({ name: 'fits.png', type: 'image/png', dataBase64: 'A'.repeat(4000) })
  assert.equal(fits.name, 'fits.png')
  assert.equal(cleanSave({ dataBase64: 'aGVs\nbG8=' }).data, 'aGVsbG8=', 'line breaks in the data are dropped')
})

test('the app saves with expo-file-system and expo-sharing, and gives the bridge its files part', () => {
  assert.ok(pkg.dependencies['expo-file-system'], 'expo-file-system is a dependency of its own')
  assert.ok(pkg.dependencies['expo-sharing'])
  assert.match(app, /from 'expo-file-system'/)
  assert.match(app, /from 'expo-sharing'/)
  assert.match(app, /files: \{ save: saveFile \}/)
  assert.match(app, /const f = cleanSave\(args\)/, 'only a checked file is written')
})
