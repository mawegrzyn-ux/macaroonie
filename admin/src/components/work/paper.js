// How we work on paper: the steps of one process, or a station's own page, as
// an A4 sheet for the wall or a folder. Only what is saved is printed. The
// sheets are plain HTML, tested in api/test/work-paper.test.mjs.
//
//   processPaper(one)    one: what GET /work/recipes/:id or /work/own/:id answers
//   stationPaper(data)   data: what GET /work/stations/:id answers
//   printProcess(one), printStation(data)   the browser's print window with it

import { partName, stationHex, timesOf } from '../../../../shared/work/steps.js'
import { goesIn, makesWords, stepsWords } from '../../../../shared/work/book.js'
import { KIND_WORDS, partHint, stepTimeWords, totalSays } from './workWords.js'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// The body keeps its own margin: some print windows put the page's aside.
const CSS = `
  @page { size: A4; margin: 12mm }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact }
  body { font: 11pt/1.4 -apple-system, system-ui, "Segoe UI", Roboto, Arial, sans-serif; color: #111; margin: 0; padding: 4mm }
  h1 { font-size: 22pt; line-height: 1.15; margin: 0 0 2mm }
  h2 { font-size: 13pt; margin: 6mm 0 1mm; break-after: avoid }
  p { margin: 0 0 1.5mm }
  .sub { color: #444 }
  .draft { border: .6mm solid #111; padding: 2mm 3mm; margin: 3mm 0; font-weight: 700 }
  .step { display: flex; gap: 4mm; padding: 3mm 0; border-top: .25mm solid #bbb; break-inside: avoid }
  .no { flex: none; width: 9mm; font-size: 18pt; line-height: 1; font-weight: 800; text-align: right }
  .what { flex: 1; min-width: 0; overflow-wrap: anywhere }
  .words { font-size: 13pt; font-weight: 700; line-height: 1.25 }
  .tag { display: inline-block; color: #fff; font-size: 9.5pt; font-weight: 700; border-radius: 1mm; padding: .4mm 2mm }
  .step img { flex: none; width: 46mm; max-height: 40mm; object-fit: contain; object-position: top right }
  .big { display: block; max-width: 100%; max-height: 80mm; margin: 3mm 0 }
  ul { margin: 0; padding-left: 5mm }
  li { margin: 0 0 1mm; break-inside: avoid; overflow-wrap: anywhere }
  .two { display: flex; gap: 8mm }
  .two > div { flex: 1; min-width: 0 }
  .foot { margin-top: 6mm; padding-top: 2mm; border-top: .25mm solid #bbb; font-size: 9pt; color: #444; break-inside: avoid }`

const sheet = (title, body, now) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}
  <div class="foot">Printed ${esc(now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}. It may have changed since: the newest is on How we work, in the office and on the phone.</div></body></html>`
const picture = (url, cls) => (url ? `<img src="${esc(url)}" alt=""${cls ? ` class="${cls}"` : ''}>` : '')
const DRAFT = '<div class="draft">This is a draft. Nobody has checked it yet.</div>'

export function processPaper(one, now = new Date()) {
  const doc = one.work?.doc || one.head_doc
  const byId = new Map(one.stations.map(s => [s.id, s]))
  const times = timesOf(doc), total = totalSays(times), makes = makesWords(one.recipe)
  let no = 0
  const step = s => {
    const station = byId.get(s.station_id)
    const inIt = goesIn(doc, s, one.lines, one.names).map(x => esc(x.name) + (x.amount ? ' <strong>' + esc(x.amount) + '</strong>' : x.shared ? ' (also in another step)' : '')).join(', ')
    return `<div class="step"><div class="no">${++no}</div><div class="what"><p class="words">${esc(s.words || 'Nobody has written this step yet')}</p>
      <p>${station ? `<span class="tag" style="background:${stationHex(station.colour)}">${esc(station.name)}</span> ` : ''}${esc(stepTimeWords(s))}</p>${inIt ? `<p>Goes in: ${inIt}</p>` : ''}</div>${picture(s.picture)}</div>`
  }
  const parts = doc.parts.map((p, i) => {
    const hint = partHint({ together: p.together, above: i ? partName(doc, doc.parts[i - 1].id) : '', time: times.parts[i] })
    return `${doc.parts.length > 1 || p.name ? `<h2>${esc(partName(doc, p.id))}</h2>${hint ? `<p class="sub">${esc(hint)}</p>` : ''}` : ''}${p.steps.map(step).join('')}`
  }).join('')
  return sheet(one.name, `<h1>${esc(one.name)}</h1>
    <p class="sub">${esc([KIND_WORDS[one.kind], total.clock && total.clock + ' from start to ready' + total.rest.replace(/\.$/, ''), makes && 'The amounts make ' + makes].filter(Boolean).join(' · '))}</p>
    ${one.work ? '' : `<p class="sub">Made as ${esc(one.recipe.head.name)}.</p>`}${one.draft ? DRAFT : ''}${picture(one.recipe?.photo_url, 'big')}${parts}`, now)
}

export function stationPaper({ station, page, here }, now = new Date()) {
  const list = rows => `<ul>${rows.map(r => `<li>${r}</li>`).join('')}</ul>`
  return sheet(station.name, `<h1><span class="tag" style="background:${stationHex(station.colour)};font-size:22pt;padding:1mm 4mm">${esc(station.name)}</span></h1>
    ${page.about ? `<p>${esc(page.about).replace(/\n/g, '<br>')}</p>` : ''}${picture(page.picture, 'big')}
    ${page.kit.length ? `<h2>What you need here</h2>${list(page.kit.map(k => `<strong>${esc(k.name)}</strong>${k.note ? ': ' + esc(k.note) : ''}`))}` : ''}
    ${page.always.length || page.never.length ? `<div class="two">${page.always.length ? `<div><h2>Always</h2>${list(page.always.map(esc))}</div>` : ''}${page.never.length ? `<div><h2>Never</h2>${list(page.never.map(esc))}</div>` : ''}</div>` : ''}
    ${here.length ? `<h2>What is done here</h2>${list(here.map(w => `<strong>${esc(w.name)}</strong>, ${stepsWords(w.steps.map(s => s.no))}: ${esc(w.steps.map(s => s.words || 'not written yet').join('; '))}${w.draft ? ' (a draft)' : ''}`))}` : ''}`, now)
}

/** The purchasing area's own way to print a page, loaded when someone prints. */
const print = async html => (await import('@/components/purchasing/shared')).printHtml(html)
export const printProcess = one => print(processPaper(one))
export const printStation = data => print(stationPaper(data))
