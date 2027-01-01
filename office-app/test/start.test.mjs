// The home screen widgets (startCore.js, widgets/, the bridge's start part):
// what a tap starts, and that the widgets' files fit together. The Android
// build itself is EAS's; here every name a file uses is looked up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { bridgeScript, makeHandler, startScript } from '../bridge.js'
import { PAGE_STARTS, PICTURE_STARTS, START_FRESH_MS, startFrom, createStarts, pickedPicture } from '../startCore.js'
import { createShareInbox, readShared } from '../shareCore.js'

const require = createRequire(import.meta.url)
const { WIDGETS, JAVA, PACKAGE, START, addToManifest, copyInto } = require('../widgets/withOfficeWidgets.js')
const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const native = path.join(app, 'widgets/android')
const appJson = JSON.parse(fs.readFileSync(path.join(app, 'app.json')))
const read = (...p) => fs.readFileSync(path.join(native, ...p), 'utf8')
const javaFiles = fs.readdirSync(path.join(native, 'java'))
const resFiles = fs.readdirSync(path.join(native, 'res')).flatMap(d => fs.readdirSync(path.join(native, 'res', d)).map(f => [d, f]))

const NOW = 1_800_000_000_000
const at = (what, when = NOW) => 'macaroonie-office://start/' + what + '?at=' + when

test('a tap starts what its button says', () => {
  for (const what of [...PAGE_STARTS, ...PICTURE_STARTS]) assert.equal(startFrom(at(what), { now: NOW + 3000 }), what)
  assert.equal(startFrom(at('ask').replace('macaroonie-office', 'maca-test'), { scheme: 'maca-test', now: NOW }), 'ask')
})

test('an old address starts nothing: back from Recents, no camera or microphone by itself', () => {
  assert.equal(startFrom(at('photo'), { now: NOW + START_FRESH_MS }), 'photo')
  assert.equal(startFrom(at('photo'), { now: NOW + START_FRESH_MS + 1 }), null)
  assert.equal(startFrom(at('photo', NOW + START_FRESH_MS + 1), { now: NOW }), null, 'nor one from the future')
  assert.equal(startFrom('macaroonie-office://start/photo', { now: NOW }), null, 'nor one with no time')
})

test('an address says which thing to open and nothing else', () => {
  for (const url of [
    at('delete'), at('constructor'), at('ask') + '&text=publish%20the%20menu', at('ask') + '#x', 'x' + at('ask'),
    'macaroonie-office://callback?code=abc', 'https://ops.macaroonie.com/mobile', 'https://start/ask?at=' + NOW, '', null, undefined,
  ]) assert.equal(startFrom(url, { now: NOW }), null, String(url))
})

test('one tap starts one thing, though the app may hear of it twice; the next tap starts again', () => {
  let now = NOW
  const starts = createStarts({ now: () => now })
  assert.equal(starts.take(at('talk')), 'talk')
  assert.equal(starts.take(at('talk')), null, 'the same address again')
  now += 2000
  assert.equal(starts.take(at('talk', now)), 'talk')
  const after = createStarts({ now: () => NOW })
  after.skip(at('photo'))
  assert.equal(after.take(at('photo')), null, 'its picture came back already')
  after.skip(null)
  assert.equal(after.take(null), null)
})

test('a picture taken from a widget reaches Capture as a shared one; backing out gives nothing', async () => {
  const found = pickedPicture({ canceled: false, assets: [{ uri: 'file:///cache/a.jpeg', fileName: 'IMG 1.HEIC' }] })
  const item = await readShared(found, async uri => (uri === 'file:///cache/a.jpeg' ? 'aGVsbG8=' : null))
  assert.equal(item.kind, 'image')
  assert.equal(item.name, 'IMG 1.jpg')
  assert.equal(item.dataBase64, 'aGVsbG8=')
  assert.equal(item.more, 0)
  assert.equal(pickedPicture({ canceled: false, assets: [{ uri: 'file:///a', fileName: null }] }).name, 'shared-picture.jpg')
  for (const none of [null, undefined, { canceled: true, assets: null }, { canceled: false, assets: [] }, { code: 'ERR', message: 'x' }]) {
    assert.equal(pickedPicture(none), null)
  }
  assert.equal(await readShared(null, () => 'x'), null)
})

test('the page takes a start once, hears of one while it is open, and only our pages may ask', async () => {
  const box = createShareInbox()
  let ours = true
  let handle
  const window = { ReactNativeWebView: { postMessage: data => setTimeout(() => handle(data, 'https://ops.macaroonie.com/mobile'), 0) } }
  const page = vm.createContext({ window, Promise, setTimeout, JSON, Error })
  vm.runInContext(bridgeScript('9'), page)
  const run = script => vm.runInContext(script, page)
  handle = makeHandler({ allowed: () => ours, run, services: { start: { take: async () => box.take() } } })
  const { start } = window.MacaroonieOffice
  assert.equal(await start.take(), null)
  let heard = 0
  const stop = start.onStart(() => { heard++ })
  start.onStart(() => { throw new Error('one listener failing') })
  box.put('talk')
  run(startScript())
  assert.equal(heard, 1)
  ours = false
  await assert.rejects(start.take(), /Not on a Macaroonie page/)
  ours = true
  assert.equal(await start.take(), 'talk')
  assert.equal(await start.take(), null)
  stop()
  run(startScript())
  assert.equal(heard, 1)
  const none = makeHandler({ allowed: () => true, run: s => { assert.match(s, /true, null/) }, services: {} })
  await none(JSON.stringify({ id: 'c1', type: 'start.take' }), '')
})

test('every button of the widgets starts something the app knows, and every start has a button', () => {
  const buttons = javaFiles.flatMap(f => [...read('java', f).matchAll(/starts\(context, views, R\.id\.(\w+), "(\w+)"\)/g)].map(m => [f, m[1], m[2]]))
  assert.deepEqual(buttons.map(b => b[2]).sort(), [...PAGE_STARTS, ...PICTURE_STARTS].sort())
  for (const [f, id] of buttons) {
    const layout = /R\.layout\.(\w+)/.exec(read('java', f))[1]
    assert.match(read('res/layout', layout + '.xml'), new RegExp('android:id="@\\+id/' + id + '"'), f + ': ' + id)
  }
  const address = /Uri\.parse\("([^"]+)"/.exec(read('java', 'WidgetStartActivity.java'))[1]
  assert.equal(address, appJson.expo.scheme + '://start/', 'the address startFrom() reads')
})

test('every name the widgets\' files use is there, and every button has words for a screen reader', () => {
  const have = new Set()
  for (const [d, f] of resFiles) {
    const kind = d.split('-')[0]
    if (kind === 'values') for (const m of read('res', d, f).matchAll(/<(string|color|dimen) name="(\w+)"/g)) have.add(m[1] + '/' + m[2])
    else have.add(kind + '/' + f.replace(/\.xml$/, ''))
  }
  const used = new Set(WIDGETS.flatMap(w => [w.label.slice(1), w.info.slice(1)]))
  for (const [d, f] of resFiles) for (const m of read('res', d, f).matchAll(/"@((?:string|color|dimen|drawable|layout|xml)\/\w+)"/g)) used.add(m[1])
  for (const u of used) assert.ok(have.has(u), u + ' is used and not there')
  for (const h of have) assert.ok(used.has(h), h + ' is there and not used')
  // The dark colours are a part of the light ones, never a name of their own.
  for (const m of read('res/values-night/widget_colors.xml').matchAll(/name="(\w+)"/g)) assert.match(read('res/values/widget_colors.xml'), new RegExp('"' + m[1] + '"'))
  for (const l of ['widget_ask_pepper.xml', 'widget_capture.xml']) {
    const ids = [...read('res/layout', l).matchAll(/@\+id\/\w+/g)].length
    assert.equal([...read('res/layout', l).matchAll(/contentDescription="@string\/\w+_say"/g)].length, ids, l)
  }
  // Only views a home screen can draw.
  for (const [d, f] of resFiles.filter(([d]) => d === 'layout')) {
    for (const m of read('res', d, f).matchAll(/<([A-Z]\w+)/g)) assert.ok(['FrameLayout', 'LinearLayout', 'ImageView', 'ImageButton', 'TextView'].includes(m[1]), m[1])
  }
})

test('no icon draws to a place it meant as a step', () => {
  // After a capital M, points with no letter are places, not steps: Pepper's
  // sparkle and the gallery's hill ran off their edge that way (1 Jan 2027).
  for (const [d, f] of resFiles.filter(([d]) => d === 'drawable')) {
    for (const m of read('res', d, f).matchAll(/android:pathData="([^"]+)"/g)) {
      assert.match(m[1], /^M/, f)
      assert.doesNotMatch(m[1], /M\s*-?[\d.]+[ ,]-?[\d.]+[ ,]+-?[\d.]/, f + ': ' + m[1])
    }
  }
})

test('the build puts both widgets in the app once, closed to other apps', () => {
  assert.equal(appJson.expo.android.package, PACKAGE)
  assert.ok(appJson.expo.plugins.includes('./widgets/withOfficeWidgets'))
  const mine = { $: { 'android:name': '.MainActivity' } }
  const once = addToManifest({ activity: [mine] })
  const twice = addToManifest(JSON.parse(JSON.stringify(once)))
  assert.deepEqual(twice, once, 'run again, it adds nothing twice')
  assert.deepEqual(once.receiver.map(r => r.$['android:name']), WIDGETS.map(w => JAVA + '.' + w.name))
  assert.deepEqual(once.activity.map(a => a.$['android:name']), ['.MainActivity', START])
  for (const x of [...once.receiver, once.activity[1]]) assert.equal(x.$['android:exported'], 'false')
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'maca-widgets-'))
  copyInto(main); copyInto(main)
  for (const name of [...WIDGETS.map(w => w.name), START.split('.').pop()]) {
    assert.match(fs.readFileSync(path.join(main, 'java', ...JAVA.split('.'), name + '.java'), 'utf8'), new RegExp('package ' + JAVA.replaceAll('.', '\\.') + ';[^]*class ' + name + ' '))
  }
  for (const [d, f] of resFiles) assert.ok(fs.existsSync(path.join(main, 'res', d, f)))
  fs.rmSync(main, { recursive: true })
})
