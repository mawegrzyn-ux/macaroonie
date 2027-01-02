// src/services/officeText.js
//
// What a Word, Excel or PowerPoint file says, as text for a model to read.
// Pure: bytes in, text out. A file from the chat is read through
// officeRead.js, which does this in a worker; sheetRead.js reads a Word file
// for the recipe and spec sheet readers with wordText().
//
//   mayBeOffice(buf, name)  -> whether to ask readOffice() at all (a zip, an
//                              older Office file, or one named like one)
//   readOffice(buf, name)   -> { kind, media_type, text, cut, pictures }, null
//                              when it is none of the three, or an OfficeError
//                              with words that say what to do
//   isWord(buf), wordText(buf)  a Word file, and its words alone
//
// The three are zips of XML (docx, xlsx, pptx). Nothing in one is trusted: a
// part is opened only when it is needed, and all of them together never come
// to more than MAX_OPEN bytes, whatever the zip says of itself.

import { inflateRawSync } from 'node:zlib'
import * as XLSX from 'xlsx'

const SSF = XLSX.SSF || XLSX.default?.SSF

/** How much of a file the model is given, in characters. */
export const MAX_CHARS = 200_000
const MAX_OPEN = 80 * 1024 * 1024
const MAX_PEEK = 2 * 1024 * 1024
const MAX_PARTS = 20_000
const MAX_ROWS = 20_000

/** A file that can't be read, with words for the person who sent it. */
export class OfficeError extends Error {}

const TYPES = {
  word:       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel:      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  powerpoint: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
export const OFFICE_NAMES = { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint' }
const BROKEN = 'That file can\'t be opened: it may be damaged. Open it, save it again, and attach the new one.'
const TOO_BIG = 'That file is too big to read once it is opened. Save the part you need as a file of its own and attach that.'

// ── The zip ──────────────────────────────────────────────────

const isZip = buf => buf.length > 22 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 3 && buf[3] === 4
// The older "compound" files: .doc, .xls and .ppt, and a new one with a password.
const isCompound = buf => buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0

/** The parts of a zip by name (lower case): { names, has(name), open(name) -> Buffer or null, openAll() }. */
function readZip(buf, budget = MAX_OPEN) {
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break }
  if (end < 0) throw new OfficeError(BROKEN)
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  if (count > MAX_PARTS || at >= buf.length) throw new OfficeError(BROKEN)
  const parts = new Map()
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new OfficeError(BROKEN)
    const long = buf.readUInt16LE(at + 28)
    const name = buf.toString('utf8', at + 46, at + 46 + long).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
    parts.set(name, { how: buf.readUInt16LE(at + 10), locked: !!(buf.readUInt16LE(at + 8) & 1), size: buf.readUInt32LE(at + 20), at: buf.readUInt32LE(at + 42) })
    at += 46 + long + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }
  let left = budget
  const open = name => {
    const p = parts.get(name.replace(/^\/+/, '').toLowerCase())
    if (!p) return null
    if (p.locked) throw new OfficeError('That file has a password. Save it without one and attach it again.')
    if (p.at + 30 > buf.length || buf.readUInt32LE(p.at) !== 0x04034b50) throw new OfficeError(BROKEN)
    const from = p.at + 30 + buf.readUInt16LE(p.at + 26) + buf.readUInt16LE(p.at + 28)
    const raw = buf.subarray(from, from + p.size)
    let out
    if (p.how === 0) out = raw
    else if (p.how === 8) {
      try { out = inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) } catch (err) {
        throw new OfficeError(err.code === 'ERR_BUFFER_TOO_LARGE' ? TOO_BIG : BROKEN)
      }
    } else throw new OfficeError(BROKEN)
    left -= out.length
    if (left < 0) throw new OfficeError(TOO_BIG)
    return out
  }
  return { names: [...parts.keys()], has: name => parts.has(name.toLowerCase()), open, openAll: () => { for (const n of parts.keys()) open(n) } }
}

// ── XML ──────────────────────────────────────────────────────

const CHARS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const point = n => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '')
const unXml = t => (t.includes('&') ? t.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (_, h, d, k) => (h ? point(parseInt(h, 16)) : d ? point(Number(d)) : CHARS[k.toLowerCase()])) : t)
const local = name => name.slice(name.indexOf(':') + 1)

// Each name is tried once, from its start: a long tag without one can't keep this busy.
const ATTRS = /(?<=^|[\s"'])([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
/** A tag's attributes: get('val') is w:val or val; get('id', true) only one with a prefix (r:id beside id). */
function attrsOf(body) {
  let all = null
  return (name, prefixed = false) => {
    if (!all) { all = []; for (const m of body.matchAll(ATTRS)) all.push([m[1], unXml(m[2] ?? m[3] ?? '')]) }
    return all.find(([k]) => (!prefixed && k === name) || (k.includes(':') && local(k) === name))?.[1]
  }
}

// What a document doesn't say any more, or says twice: tracked deletions, field codes, a drawing's copy for old programs.
const SKIPPED = new Set(['Fallback', 'del', 'moveFrom', 'delText', 'instrText', 'pPrChange', 'rPrChange', 'tblPrChange', 'trPrChange', 'tcPrChange', 'sectPrChange', 'numberingChange'])

/** Walks XML from start to end, by names without their prefix: on.open(name, attrs, at), on.close(name, end), on.text(t). */
function walk(xml, on) {
  const n = xml.length
  let [i, deep] = [0, 0]   // deep: how far inside something skipped
  const shut = (name, end) => { if (deep) deep -= 1; else on.close?.(name, end) }
  while (i < n) {
    const lt = xml.indexOf('<', i)
    if (lt !== i && !deep) on.text?.(unXml(xml.slice(i, lt < 0 ? n : lt)))
    if (lt < 0) return
    if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue }
    if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt + 9); if (!deep) on.text?.(xml.slice(lt + 9, e < 0 ? n : e)); i = e < 0 ? n : e + 3; continue }
    if (xml[lt + 1] === '?' || xml[lt + 1] === '!') { const e = xml.indexOf('>', lt); i = e < 0 ? n : e + 1; continue }
    let [j, quote] = [lt + 1, '']
    for (; j < n; j += 1) {
      const c = xml[j]
      if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === "'") quote = c
      else if (c === '>') break
    }
    i = j + 1
    if (xml[lt + 1] === '/') { shut(local(xml.slice(lt + 2, j).trim()), i); continue }
    const empty = xml[j - 1] === '/'
    const body = xml.slice(lt + 1, empty ? j - 1 : j)
    const name = local(/^\S*/.exec(body)[0])
    if (deep || SKIPPED.has(name)) { if (!empty) deep += 1; continue }
    on.open?.(name, attrsOf(body), lt)
    if (empty) shut(name, i)
  }
}

/** The whole elements called `tag`, each as its own XML: [{ attrs, xml }]. */
function elements(xml, tag) {
  const out = []
  let open = null
  let inside = 0
  walk(xml, {
    open: (name, attrs, at) => { if (name !== tag) return; if (!inside) open = { attrs, at }; inside += 1 },
    close: (name, end) => { if (name !== tag) return; inside -= 1; if (!inside) out.push({ attrs: open.attrs, xml: xml.slice(open.at, end) }) },
  })
  return out
}

const decoded = buf => (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le', 2) : buf.toString('utf8').replace(/^\uFEFF/, ''))
const xmlOf = (zip, name) => { const b = name ? zip.open(name) : null; return b ? decoded(b) : '' }

/** What a part points at: [{ id, type, to }], `type` the last word of its address; links out of the file are left out. */
function relsOf(zip, part) {
  const cut = part.lastIndexOf('/') + 1
  const out = []
  walk(xmlOf(zip, part.slice(0, cut) + '_rels/' + part.slice(cut) + '.rels'), {
    open: (name, a) => {
      if (name !== 'Relationship' || a('TargetMode') === 'External') return
      const target = a('Target') || ''
      const path = []
      for (const s of (target.startsWith('/') ? target : part.slice(0, cut) + target).split('/')) { if (s === '..') path.pop(); else if (s && s !== '.') path.push(s) }
      out.push({ id: a('Id'), type: String(a('Type') || '').split('/').pop(), to: path.join('/') })
    },
  })
  return out
}

const USUAL_PARTS = ['word/document.xml', 'ppt/presentation.xml', 'xl/workbook.xml']
/** The part everything hangs from (word/document.xml, by another name in some files) and what sort it is, or null. */
function mainPart(zip) {
  const named = relsOf(zip, '').find(r => r.type === 'officeDocument')?.to
  // Some programs leave out the list of what is where: then it is looked for under its usual name.
  const part = named && zip.has(named) ? named : USUAL_PARTS.find(p => zip.has(p))
  if (!part) return null
  let type = ''
  walk(xmlOf(zip, '[Content_Types].xml'), { open: (name, a) => { if (name === 'Override' && String(a('PartName')).replace(/^\//, '').toLowerCase() === part.toLowerCase()) type = a('ContentType') || '' } })
  const kind = /wordprocessingml|ms-word/i.test(type) ? 'word' : /presentationml|ms-powerpoint/i.test(type) ? 'powerpoint' : /spreadsheetml|ms-excel/i.test(type) ? 'excel'
    : /^word\//i.test(part) ? 'word' : /^ppt\//i.test(part) ? 'powerpoint' : /^xl\//i.test(part) ? 'excel' : null
  return kind && { part, kind }
}

// ── What a file is ───────────────────────────────────────────

const extOf = name => (/\.([^.]+)$/.exec(String(name || '').toLowerCase())?.[1] ?? '')
const holds = (buf, name) => buf.includes(Buffer.from(name, 'utf16le'))
const plainText = buf => { if (buf.includes(0)) return null; try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return buf.toString('latin1') } }

const OFFICE_EXT = ['doc', 'docx', 'docm', 'dotx', 'xls', 'xlsx', 'xlsm', 'xlsb', 'ppt', 'pptx', 'pptm', 'ppsx', 'odt', 'ods', 'odp']

export const mayBeOffice = (buf, name = '') => isZip(buf) || isCompound(buf) || OFFICE_EXT.includes(extOf(name))

/** { kind, media_type } from what is in the file, never only from its name; null when it is none of the three. */
function officeKind(buf, name) {
  const ext = extOf(name)
  if (isCompound(buf)) {
    if (holds(buf, 'EncryptedPackage')) throw new OfficeError('That file has a password. Save it without one and attach it again.')
    if (holds(buf, 'WordDocument')) throw new OfficeError('That is an old Word file (.doc). Save it as .docx or as a PDF and attach that.')
    if (holds(buf, 'PowerPoint Document')) throw new OfficeError('That is an old PowerPoint file (.ppt). Save it as .pptx or as a PDF and attach that.')
    if (holds(buf, 'Workbook') || holds(buf, 'Book')) return { kind: 'excel', media_type: 'application/vnd.ms-excel' }
    return null
  }
  if (isZip(buf)) {
    const zip = readZip(buf, MAX_PEEK)
    const main = mainPart(zip)
    if (main) return { kind: main.kind, media_type: TYPES[main.kind] }
    const odf = zip.has('mimetype') ? zip.open('mimetype').toString('latin1') : ''
    if (/opendocument\.spreadsheet/.test(odf)) return { kind: 'excel', media_type: 'application/vnd.oasis.opendocument.spreadsheet' }
    if (/opendocument\./.test(odf)) throw new OfficeError('That is an OpenDocument file. Save it as Word or PowerPoint, or as a PDF, and attach that.')
    if (['pages', 'numbers', 'key'].includes(ext)) throw new OfficeError('That is an Apple file. Export it as Word, Excel, PowerPoint or PDF and attach that.')
    return null
  }
  // Some tills and banks save a web page or a CSV under an Excel name.
  if (ext === 'xls' && plainText(buf)?.trim()) return { kind: 'excel', media_type: 'application/vnd.ms-excel' }
  if (OFFICE_EXT.includes(ext)) throw new OfficeError(BROKEN)
  return null
}

// ── Charts (Word and PowerPoint keep their figures) ──────────

const isDate = z => { try { return !!z && SSF.is_date(z) } catch { return false } }
// Some files, most from a Mac, count their days from 1904 and not 1900.
const FROM_1904 = 1462
/** A date cell as 2027-01-02, with the time if it has one; only a time as 14:30. shift: FROM_1904 or 0. */
function dayText(v, z, shift = 0) {
  if (!(v >= 0) || /\[(h+|m+|s+)\]/i.test(z)) return null   // a length of time, 26:30
  const time = Math.abs(v - Math.round(v)) > 1e-6
  return SSF.format(v < 1 ? 'hh:mm' : time ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd', v < 1 ? v : v + shift)
}
const oneLine = t => String(t ?? '').replace(/\s+/g, ' ').trim()
const rowText = cells => cells.map(oneLine).join('\t').replace(/\t+$/, '')

function chartText(xml) {
  const series = []
  const path = []
  const inside = name => path.includes(name)
  let [title, ser, at, fmt, shift] = ['', null, 0, '', 0]
  walk(xml, {
    open: (name, a) => {
      path.push(name)
      if (name === 'ser') series.push(ser = { name: '', cats: [], vals: [] })
      if (name === 'pt') at = Math.min(Number(a('idx')) || 0, 2000)
      if (name === 'numCache' || name === 'strCache') fmt = ''
      if (name === 'date1904' && !/^(0|false)$/.test(a('val') || '')) shift = FROM_1904
    },
    close: name => { path.pop(); if (name === 'ser') ser = null },
    text: t => {
      const top = path[path.length - 1]
      if (top === 'formatCode') fmt = t
      else if (top === 't' && inside('title') && !inside('plotArea')) title += t
      else if (top === 'v' && ser) {
        if (inside('cat') || inside('xVal')) ser.cats[at] = (isDate(fmt) && dayText(Number(t), fmt, shift)) || t
        else if (inside('val') || inside('yVal')) ser.vals[at] = t
        else if (inside('tx')) ser.name += t
      }
    },
  })
  if (!series.length) return title ? '[Chart: ' + oneLine(title) + ']' : ''
  const long = Math.max(...series.map(s => Math.max(s.cats.length, s.vals.length)))
  const cats = series.find(s => s.cats.length)?.cats || []
  return ['[Chart' + (title ? ': ' + oneLine(title) : '') + ']', rowText(['', ...series.map((s, i) => s.name || 'Series ' + (i + 1))]),
    ...Array.from({ length: long }, (_, i) => rowText([cats[i] ?? i + 1, ...series.map(s => s.vals[i] ?? '')]))].join('\n')
}

// ── Numbered lists ───────────────────────────────────────────

const letters = n => { let s = ''; for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s; return s }
function roman(n) {
  let s = ''
  let left = Math.min(n, 3999)
  for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (left >= v) { s += r; left -= v }
  return s
}
/** A number as its list writes it (Word's and PowerPoint's names for the ways). */
function counted(n, how) {
  if (/roman/i.test(how)) return /upper|Uc/.test(how) ? roman(n).toUpperCase() : roman(n)
  if (/letter|alpha/i.test(how)) return /upper|Uc/.test(how) ? letters(n).toUpperCase() : letters(n)
  return String(n)
}

// ── Word ─────────────────────────────────────────────────────

/** The styles that are headings or number their paragraphs: id -> { heading, num, level }. */
function wordStyles(xml) {
  const styles = new Map()
  for (const { attrs, xml: x } of elements(xml, 'style')) {
    const s = { heading: 0, num: null, level: 0, from: null }
    walk(x, { open: (name, a) => {
      if (name === 'name') { const m = /^(?:heading (\d)|(title))$/i.exec(a('val') || ''); if (m) s.heading = m[2] ? 1 : Number(m[1]) }
      else if (name === 'basedOn') s.from = a('val')
      else if (name === 'outlineLvl' && !s.heading && Number(a('val')) < 9) s.heading = Number(a('val')) + 1
      else if (name === 'numId') s.num = a('val')
      else if (name === 'ilvl') s.level = Number(a('val')) || 0
    } })
    styles.set(attrs('styleId'), s)
  }
  return id => {
    const out = { heading: 0, num: null, level: 0 }
    for (let [s, hops] = [styles.get(id), 0]; s && hops < 12; s = styles.get(s.from), hops += 1) {
      if (!out.heading) out.heading = s.heading
      if (out.num == null && s.num != null) { out.num = s.num; out.level = s.level }
    }
    return out
  }
}

/** Counts a document's lists: next(list, level) gives "2.", "b)" or "-" as the page shows it, '' for no number. */
function wordNumbers(xml) {
  const kinds = new Map()
  for (const { attrs, xml: x } of elements(xml, 'abstractNum')) {
    const levels = []
    for (const l of elements(x, 'lvl')) {
      const lv = { how: 'decimal', text: '', start: 1 }
      walk(l.xml, { open: (name, a) => { if (name === 'numFmt') lv.how = a('val'); else if (name === 'lvlText') lv.text = a('val') || ''; else if (name === 'start') lv.start = Number(a('val')) || 0 } })
      levels[Number(l.attrs('ilvl')) || 0] = lv
    }
    kinds.set(attrs('abstractNumId'), levels)
  }
  const lists = new Map()
  for (const { attrs, xml: x } of elements(xml, 'num')) {
    const list = { kind: null, starts: {} }
    let level = 0
    walk(x, { open: (name, a) => {
      if (name === 'abstractNumId') list.kind = a('val')
      else if (name === 'lvlOverride') level = Number(a('ilvl')) || 0
      else if (name === 'startOverride') list.starts[level] = Number(a('val')) || 0
    } })
    lists.set(attrs('numId'), list)
  }
  const counts = new Map()
  return (id, level) => {
    const list = lists.get(id)
    const levels = list && kinds.get(list.kind)
    const lv = levels?.[level]
    if (!lv || lv.how === 'none') return ''
    if (lv.how === 'bullet') return '-'
    // Lists of one kind carry on counting, unless one starts again by itself.
    const key = Object.keys(list.starts).length ? 'n' + id : 'k' + list.kind
    const at = counts.get(key) || []
    counts.set(key, at)
    const first = l => list.starts[l] ?? levels[l]?.start ?? 1
    at[level] = at[level] == null ? first(level) : at[level] + 1
    at.length = level + 1
    return (lv.text || '%' + (level + 1) + '.').replace(/%(\d)/g, (_, d) => counted(at[d - 1] ?? first(d - 1), levels[d - 1]?.how || 'decimal')).trim()
  }
}

/** One part of a Word file as lines. `w` is the document (styles, numbers, notes, pictures); `rels` what the part points at. */
function wordLines(xml, w, rels) {
  const lines = []
  const [paras, cells, rows, after] = [[], [], [], []]
  let [run, inText, told] = [0, 0, '']
  const emit = text => { if (cells.length) cells[cells.length - 1].said.push(text); else lines.push(text) }
  const say = t => { const p = paras[paras.length - 1]; if (p) p.text += t }
  const picture = words => { w.pictures += 1; if (w.marks) say(' [Picture' + (oneLine(words) ? ': ' + oneLine(words) : '') + '] ') }
  walk(xml, {
    open: (name, a) => {
      const p = paras[paras.length - 1]
      if (name === 'p') paras.push({ text: '', style: null, num: null, level: null })
      else if (name === 'r') run += 1
      else if (name === 't') inText += 1
      else if (name === 'tr') rows.push([])
      else if (name === 'tc') cells.push({ said: [], wide: 1 })
      else if (name === 'gridSpan' && cells.length) cells[cells.length - 1].wide = Math.min(Number(a('val')) || 1, 60)
      else if (name === 'docPr') told = a('descr') || ''
      else if (name === 'pic' || name === 'imagedata') picture(name === 'pic' ? told : a('title'))
      else if (name === 'chart') { const part = rels.find(r => r.id === a('id', true))?.to; if (part) after.push(chartText(xmlOf(w.zip, part))) }
      else if (!p) return
      else if (name === 'pStyle') p.style = a('val')
      else if (name === 'numId') p.num = a('val')
      else if (name === 'ilvl') p.level = Number(a('val')) || 0
      else if (!run) return
      else if (name === 'tab') say(cells.length ? ' ' : '\t')
      else if (name === 'br' || name === 'cr') say(cells.length ? ' ' : '\n')
      else if (name === 'noBreakHyphen') say('-')
      else if (name === 'footnoteReference' || name === 'endnoteReference') {
        const key = name.slice(0, -9) + a('id')
        if (!w.noted.includes(key)) w.noted.push(key)
        if (w.marks) say('[note ' + (w.noted.indexOf(key) + 1) + ']')
      }
    },
    text: t => { if (inText) say(t) },
    close: name => {
      if (name === 't') inText -= 1
      else if (name === 'r') run -= 1
      else if (name === 'p') {
        const p = paras.pop()
        const style = w.styles(p.style)
        // A list's number counts on an empty line too, as the page shows it. numId 0 takes a style's number off.
        const num = p.num ?? style.num
        const label = num && num !== '0' ? w.numbers(num, p.level ?? style.level) : ''
        const text = p.text.split('\n').map(l => l.replace(/[ \u00a0]+/g, ' ').replace(/ *\t */g, '\t').trim()).filter(Boolean).join('\n')
        if (text) emit((style.heading && !cells.length ? '#'.repeat(Math.min(style.heading, 6)) + ' ' : '') + (label && !style.heading && !cells.length ? '  '.repeat(p.level ?? style.level) : '') + (label ? label + ' ' : '') + text)
        if (!paras.length) while (after.length) emit(after.shift())
      } else if (name === 'tc' && cells.length) {
        const c = cells.pop()
        rows[rows.length - 1]?.push(c.said.join(' / '), ...Array(c.wide - 1).fill(''))
      } else if (name === 'tr' && rows.length) {
        const r = rows.pop()
        // A table inside a table's cell stays on the cell's line.
        const text = cells.length ? r.filter(Boolean).join(' | ') : r.map(c => c.replace(/\t/g, ' ')).join('\t').replace(/\t+$/, '')
        if (text.trim()) emit(text)
      }
    },
  })
  return lines
}

function readWord(zip, main, { extras = true } = {}) {
  const rels = relsOf(zip, main)
  const part = type => xmlOf(zip, rels.find(r => r.type === type)?.to)
  const w = { zip, styles: wordStyles(part('styles')), numbers: wordNumbers(part('numbering')), noted: [], pictures: 0, marks: extras }
  const lines = wordLines(xmlOf(zip, main), w, rels)
  if (!extras) return { text: lines.join('\n'), pictures: w.pictures }
  const said = xml => wordLines(xml, { ...w, marks: false }, []).join(' / ')
  const notes = new Map(['footnote', 'endnote'].flatMap(t => elements(part(t + 's'), t).map(e => [t + e.attrs('id'), said(e.xml)])))
  const edges = type => [...new Set(rels.filter(r => r.type === type).map(r => said(xmlOf(zip, r.to))).filter(Boolean))]
  const [heads, feet] = [edges('header'), edges('footer')]
  const comments = elements(part('comments'), 'comment').map(c => (c.attrs('author') || 'Someone') + ': ' + said(c.xml))
  return {
    text: [
      ...heads.map(t => 'Top of the page: ' + t), ...lines, ...feet.map(t => 'Foot of the page: ' + t),
      ...w.noted.map((key, i) => '[note ' + (i + 1) + '] ' + (notes.get(key) || '')),
      ...(comments.length ? ['Comments in the margin:', ...comments.map(c => '- ' + c)] : []),
    ].join('\n'),
    pictures: w.pictures,
    empty: !lines.length,
  }
}

/** Whether a file (Buffer) is a Word document (.docx). */
export function isWord(buf) {
  if (!isZip(buf)) return false
  try { return mainPart(readZip(buf, MAX_PEEK))?.kind === 'word' } catch { return false }
}

/** A Word file's words, a paragraph a line and a table's row by tabs (base64 or a Buffer); null when it isn't one. */
export function wordText(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'base64')
  if (!isZip(buf)) return null
  try {
    const zip = readZip(buf)
    const main = mainPart(zip)
    return main?.kind === 'word' ? readWord(zip, main.part, { extras: false }).text : null
  } catch (err) {
    if (err instanceof OfficeError) return null
    throw err
  }
}

// ── PowerPoint ───────────────────────────────────────────────

const LEFT_OUT = ['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']

/** The shapes of a slide, in their order: [{ ph, lines }], tables and charts among them. */
function shapesOf(xml, rels, deck) {
  const shapes = []
  const path = []
  let [shape, para, row, cell] = [null, null, null, null]
  const numbers = []
  const put = line => { if (cell) cell.push(line); else (shape || shapes[shapes.push({ ph: null, lines: [] }) - 1]).lines.push(line) }
  walk(xml, {
    open: (name, a) => {
      path.push(name)
      if (name === 'sp' || name === 'graphicFrame' || name === 'pic') { shape = { ph: null, lines: [] }; shapes.push(shape); numbers.length = 0 }
      if (name === 'ph' && shape) shape.ph = a('type') || 'body'
      if (name === 'cNvPr' && path.includes('pic')) { deck.pictures += 1; put('[Picture' + (oneLine(a('descr')) ? ': ' + oneLine(a('descr')) : '') + ']') }
      if (name === 'p') para = { text: '', level: 0, how: null, start: 1 }
      if (name === 'pPr' && para) para.level = Math.min(Number(a('lvl')) || 0, 8)
      if (name === 'buAutoNum' && para) { para.how = a('type') || 'arabicPeriod'; para.start = Number(a('startAt')) || 1 }
      if (name === 'br' && para) para.text += cell ? ' ' : '\n'
      if (name === 'tr') row = []
      if (name === 'tc') cell = []
      if (name === 'chart' && a('id', true)) { const to = rels.find(r => r.id === a('id', true))?.to; const t = to && chartText(xmlOf(deck.zip, to)); if (t) put(t) }
      if (name === 'relIds') { const to = rels.find(r => r.id === a('dm', true))?.to; if (to) for (const t of diagramLines(xmlOf(deck.zip, to))) put('- ' + t) }
    },
    text: t => { if (path[path.length - 1] === 't' && para) para.text += t },
    close: name => {
      path.pop()
      if (name === 'p' && para) {
        const text = para.text.split('\n').map(oneLine).filter(Boolean).join('\n')
        if (text) {
          numbers.length = Math.min(numbers.length, para.level + (para.how ? 1 : 0))
          let label = ''
          if (para.how) { numbers[para.level] = numbers[para.level] == null ? para.start : numbers[para.level] + 1; label = counted(numbers[para.level], para.how) + '. ' }
          put((cell ? '' : '  '.repeat(para.level)) + label + text)
        }
        para = null
      }
      if (name === 'tc' && cell) { const said = cell.join(' / '); cell = null; row?.push(said) }
      if (name === 'tr' && row) { const t = rowText(row); row = null; if (t) put(t) }
      if (name === 'sp' || name === 'graphicFrame' || name === 'pic') shape = null
    },
  })
  return shapes.filter(s => s.lines.length && !LEFT_OUT.includes(s.ph))
}

/** The words of a SmartArt drawing, a line for each of its boxes. */
const diagramLines = xml => elements(xml, 'pt').filter(p => !['pres', 'parTrans', 'sibTrans'].includes(p.attrs('type'))).map(p => {
  let [t, on] = ['', false]
  walk(p.xml, { open: n => { if (n === 't') on = true }, close: n => { if (n === 't') on = false; if (n === 'p') t += ' ' }, text: x => { if (on) t += x } })
  return oneLine(t)
}).filter(Boolean)

function readDeck(zip, main) {
  const deck = { zip, pictures: 0 }
  const rels = relsOf(zip, main)
  const ids = []
  walk(xmlOf(zip, main), { open: (name, a) => { if (name === 'sldId') ids.push(a('id', true)) } })
  let words = false
  const slides = ids.map(id => rels.find(r => r.id === id)?.to).filter(to => to && zip.has(to)).map((to, i) => {
    const xml = xmlOf(zip, to)
    const near = relsOf(zip, to)
    let hidden = false
    walk(xml.slice(0, 4000), { open: (name, a) => { if (name === 'sld' && /^(0|false)$/.test(a('show') || '')) hidden = true } })
    const shapes = shapesOf(xml, near, deck)
    const titles = shapes.filter(s => s.ph === 'title' || s.ph === 'ctrTitle')
    const rest = shapes.filter(s => !titles.includes(s)).flatMap(s => s.lines)
    const noteTo = near.find(r => r.type === 'notesSlide')?.to
    const notes = noteTo ? shapesOf(xmlOf(zip, noteTo), [], { zip, pictures: 0 }).filter(s => s.ph === 'body').flatMap(s => s.lines) : []
    const title = oneLine(titles.flatMap(s => s.lines).join(' '))
    if (title || notes.length || rest.some(l => !l.startsWith('[Picture'))) words = true
    return ['## Slide ' + (i + 1) + (title ? ': ' + title : '') + (hidden ? ' (hidden slide)' : ''), ...rest, ...(notes.length ? ['Speaker notes: ' + notes.join('\n')] : [])].join('\n')
  })
  return { text: slides.join('\n\n'), pictures: deck.pictures, empty: !words, slides: slides.length }
}

// ── Excel ────────────────────────────────────────────────────

/** A cell as the sheet shows it: a day always as 2027-01-02, a sum nobody has worked out as its formula. */
function cellText(c, shift) {
  if (c.t === 'z') return c.f ? '=' + c.f : ''
  if (c.t === 'n' && isDate(c.z)) { const d = dayText(c.v, c.z, shift); if (d) return d }
  if (c.w == null && c.t === 'n') {
    // A way of writing numbers the library doesn't know, most often for a bare currency sign: try again with it in quotes.
    try { return oneLine(SSF.format(c.z.replace(/"[^"]*"|\\.|\[[^\]]*\]|[^\x00-\x7f]+/g, m => (m.charCodeAt(0) > 127 ? '"' + m + '"' : m)), c.v)) } catch { return String(Number(c.v.toPrecision(12))) }
  }
  return oneLine(c.w ?? c.v)
}

/** Formulas, those that say the same down a column as one: "C2 to C50: =A2*B2". */
function formulaLines(list) {
  const out = []
  for (const { r, c, f } of list.sort((a, b) => a.c - b.c || a.r - b.r)) {
    const same = f.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)/g, (_, col, lock, row) => col + (lock ? '$' + row : '[' + (Number(row) - r - 1) + ']'))
    const last = out[out.length - 1]
    if (last && last.c === c && last.to === r - 1 && last.same === same) last.to = r
    else out.push({ c, from: r, to: r, same, f })
  }
  const at = (r, c) => XLSX.utils.encode_cell({ r, c })
  return out.map(o => at(o.from, o.c) + (o.to > o.from ? ' to ' + at(o.to, o.c) : '') + ': =' + o.f)
}

function sheetOf(ws, name, hidden, shift) {
  const rows = new Map()
  const [formulas, notes] = [[], []]
  let wide = 0
  for (const key of Object.keys(ws)) {
    if (key[0] === '!') continue
    const { r, c } = XLSX.utils.decode_cell(key)
    const cell = ws[key]
    const text = cellText(cell, shift)
    if (cell.f && cell.t !== 'z' && cell.f.length < 400) formulas.push({ r, c, f: cell.f })
    if (Array.isArray(cell.c)) for (const n of cell.c) if (oneLine(n.t)) notes.push(key + ': ' + oneLine(n.t))
    if (!text) continue
    if (!rows.has(r)) rows.set(r, [])
    rows.get(r)[c] = text
    wide = Math.max(wide, c + 1)
  }
  const all = XLSX.utils.decode_range(ws['!fullref'] || ws['!ref'] || 'A1').e.r + 1
  const lines = [...rows.keys()].sort((a, b) => a - b).map(r => (r + 1) + '\t' + rowText(Array.from(rows.get(r), t => t ?? '')))
  return {
    name, hidden, lines, notes, formulas: formulaLines(formulas), unread: all >= MAX_ROWS ? all : 0,
    head: '\t' + Array.from({ length: wide }, (_, c) => XLSX.utils.encode_col(c)).join('\t'),
  }
}

/** As many of the lines as fit: { lines, left } */
function fitting(lines, room) {
  let [used, n] = [0, 0]
  while (n < lines.length && used + lines[n].length + 1 <= room) { used += lines[n].length + 1; n += 1 }
  return { lines: lines.slice(0, n), left: lines.length - n, used }
}

function readBook(buf, zip) {
  // XLSX opens every part by itself and trusts what the zip says: see first that they are no more than we take.
  zip?.openAll()
  let wb
  try {
    const text = zip || isCompound(buf) ? null : plainText(buf)
    wb = text != null ? XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true }) : XLSX.read(buf, { type: 'buffer', cellNF: true, sheetStubs: true, cellHTML: false, sheetRows: MAX_ROWS })
  } catch (err) { throw new OfficeError(/password/i.test(err?.message) ? 'That file has a password. Save it without one and attach it again.' : BROKEN) }
  const shift = wb.Workbook?.WBProps?.date1904 ? FROM_1904 : 0
  const sheets = wb.SheetNames.map((name, i) => sheetOf(wb.Sheets[name] || {}, name, !!wb.Workbook?.Sheets?.[i]?.Hidden, shift)).filter(s => s.lines.length)
  // Short sheets whole; what is left is shared among the long ones.
  const size = s => [...s.lines, s.head, ...s.formulas, ...s.notes].reduce((n, l) => n + l.length + 1, 0)
  let room = MAX_CHARS
  let cut = false
  const given = new Map()
  const order = [...sheets].sort((a, b) => size(a) - size(b))
  order.forEach((s, i) => { const share = Math.floor(room / (order.length - i)); given.set(s, Math.min(share, size(s))); room -= given.get(s) })
  const text = sheets.map(s => {
    const body = fitting(s.lines, given.get(s) - s.head.length - 1)
    const more = fitting(s.formulas, Math.min(given.get(s) - s.head.length - 1 - body.used, 6000))
    const notes = fitting(s.notes, given.get(s) - s.head.length - 1 - body.used - more.used)
    const short = body.left > 0 || s.unread
    if (short) cut = true
    return ['## Sheet "' + s.name + '"' + (s.hidden ? ' (hidden in the workbook)' : ''),
      ...(short ? ['(Only its first ' + body.lines.length + ' rows with something in them are here' + (s.unread ? ', of ' + s.unread + ' rows or more' : ', ' + body.left + ' more were left out') + '.)'] : []),
      s.head, ...body.lines,
      ...(more.lines.length ? ['Formulas (the cells above show what they came to):', ...more.lines] : []),
      ...(notes.lines.length ? ['Notes on cells:', ...notes.lines] : [])].join('\n')
  }).join('\n\n')
  const pictures = zip ? zip.names.filter(n => /^xl\/media\/.+\.(png|jpe?g|gif|bmp|webp|emf|wmf)$/.test(n)).length : 0
  return { text, pictures, empty: !sheets.length, cut }
}

// ── The file ─────────────────────────────────────────────────

// Characters Postgres or the API won't take, which no one typed.
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g
const HOW = {
  word: 'its words and tables, in order',
  excel: 'each sheet with its row numbers and column letters, the cells as they show, days as year-month-day',
  powerpoint: 'each slide\'s words, tables, chart figures and speaker notes',
}

/** What the file says: { kind, media_type, text, cut, pictures }, or null when it is no such file. */
export function readOffice(buf, name = '') {
  const found = officeKind(buf, name)
  if (!found) return null
  const { kind } = found
  const zip = isZip(buf) ? readZip(buf) : null
  const main = kind === 'excel' ? null : mainPart(zip).part
  const got = kind === 'word' ? readWord(zip, main) : kind === 'powerpoint' ? readDeck(zip, main) : readBook(buf, zip)
  if (got.empty) {
    throw new OfficeError(got.pictures
      ? 'There are no words to read in that file, only pictures. Save it as a PDF and attach that.'
      : 'That file is empty.')
  }
  const cut = got.cut || got.text.length > MAX_CHARS
  const text = got.text.length > MAX_CHARS && kind !== 'excel' ? got.text.slice(0, got.text.lastIndexOf('\n', MAX_CHARS) + 1 || MAX_CHARS) : got.text
  const about = ['The app read this ' + OFFICE_NAMES[kind] + ' file for you: ' + HOW[kind] + '.',
    ...(got.pictures ? [(got.pictures === 1 ? 'A picture in it isn\'t' : got.pictures + ' pictures in it aren\'t') + ' shown to you.'] : []),
    ...(cut ? ['It is too long to give you whole: what is left out is ' + (kind === 'excel' ? 'said at each sheet' : 'after the last line here') + '.'] : [])]
  return { ...found, text: '[' + about.join(' ') + ']\n' + text.replace(CONTROLS, ''), cut, pictures: got.pictures }
}
