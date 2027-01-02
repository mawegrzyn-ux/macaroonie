// Small Word and PowerPoint files for tests, made here from their XML (an
// Excel one comes from the xlsx library the API has). Nothing of a real
// restaurant is in one.
import { deflateRawSync, crc32 } from 'node:zlib'

/** A zip of { name: text or Buffer }. */
export function zipOf(files) {
  const [parts, list] = [[], []]
  let at = 0
  for (const [name, body] of Object.entries(files)) {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body)
    const [n, data] = [Buffer.from(name), deflateRawSync(raw)]
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8)
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(8, 10)
    entry.writeUInt32LE(crc32(raw), 16); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(n.length, 28)
    entry.writeUInt32LE(at, 42)
    parts.push(head, n, data)
    list.push(entry, n)
    at += 30 + n.length + data.length
  }
  const dir = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, dir, end])
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
export const relsXml = list => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}${type}" Target="${target}"/>`).join('') + '</Relationships>'
const NS = 'xmlns:w="w" xmlns:a="a" xmlns:p="p" xmlns:r="r" xmlns:c="c" xmlns:pic="pic" xmlns:wp="wp" xmlns:mc="mc"'

/** A Word file: body is the XML inside <w:body>; parts are other files beside it ({ styles, numbering, comments... } as XML) and what points at them. */
export const docxOf = (body, { rels = [], parts = {} } = {}) => zipOf({
  '_rels/.rels': relsXml([['rId1', 'officeDocument', 'word/document.xml']]),
  'word/_rels/document.xml.rels': relsXml(rels),
  'word/document.xml': `<?xml version="1.0"?><w:document ${NS}><w:body>${body}</w:body></w:document>`,
  ...Object.fromEntries(Object.entries(parts).map(([k, v]) => ['word/' + k, v])),
})
/** A Word paragraph. */
export const para = (text, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

/** A PowerPoint file, slide by slide as shown: { title, lines, notes, hidden, xml, rels }. Their files are numbered the other way round. */
export function pptxOf(slides, parts = {}) {
  const shape = (type, lines) => `<p:sp><p:nvSpPr><p:cNvPr id="1" name="x"/><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>` +
    lines.map(l => `<a:p><a:pPr lvl="${/^ */.exec(l)[0].length / 2}"/><a:r><a:t>${l.trim()}</a:t></a:r></a:p>`).join('') + '</p:txBody></p:sp>'
  const no = i => slides.length - i
  const files = {
    '_rels/.rels': relsXml([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
    'ppt/presentation.xml': `<p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relsXml(slides.map((_, i) => ['rId' + (i + 1), 'slide', `slides/slide${no(i)}.xml`])),
    ...parts,
  }
  slides.forEach((s, i) => {
    files[`ppt/slides/slide${no(i)}.xml`] = `<p:sld ${NS}${s.hidden ? ' show="0"' : ''}><p:cSld><p:spTree>` +
      (s.title ? shape('title', [s.title]) : '') + (s.lines ? shape('body', s.lines) : '') + (s.xml || '') + '</p:spTree></p:cSld></p:sld>'
    files[`ppt/slides/_rels/slide${no(i)}.xml.rels`] = relsXml([...(s.notes ? [['rId9', 'notesSlide', `../notesSlides/notesSlide${no(i)}.xml`]] : []), ...(s.rels || [])])
    if (s.notes) files[`ppt/notesSlides/notesSlide${no(i)}.xml`] = `<p:notes ${NS}><p:cSld><p:spTree>${shape('body', [s.notes])}${shape('sldNum', ['7'])}</p:spTree></p:cSld></p:notes>`
  })
  return zipOf(files)
}
