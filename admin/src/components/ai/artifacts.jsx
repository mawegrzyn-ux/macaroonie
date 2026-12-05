// src/components/ai/artifacts.jsx
//
// What Pepper makes in the chat (5 Dec 2026), loaded only when a chat has
// one (ChatView, React.lazy): a picture from an image maker (make_picture,
// migration 336), a table (show_table), a chart (show_chart, drawn by the
// reports' chart: ReportChart and shared/reports/chart.js) and a diagram
// (show_diagram, shared/diagram.js). Each card opens full size and has its
// downloads: a picture's file; a table as CSV; a chart as PNG, SVG and its
// figures as CSV; a diagram as PNG and SVG. The server built each card from
// the tool's stored result (api/src/ai/tools/artifacts.js).
//
//   <ArtifactCard item={{ type: 'picture' | 'table' | 'chart' | 'diagram', ... }} linkFor />

import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Maximize2, X, Image as ImageIcon, ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Go } from '@/components/forms/FormSheet'
import ReportChart, { useBrandColour } from '@/components/reports/ReportChart'
import { chartModel, drawChart } from '@shared/reports/chart.js'
import { tableCell, tableCsv, chartResult, chartTable, fileStem } from '@shared/chatArtifacts.js'
import { diagramSvg } from '@shared/diagram.js'

export default function ArtifactCard({ item, linkFor = null }) {
  if (item?.type === 'picture') return <PictureCard picture={item.picture} linkFor={linkFor} />
  if (item?.type === 'table') return <TableCard table={item.table} />
  if (item?.type === 'chart') return <ChartCard chart={item.chart} />
  if (item?.type === 'diagram') return <DiagramCard diagram={item.diagram} />
  return null
}

// ── Downloads ──────────────────────────────────────────────

function save(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// A spreadsheet opens a CSV as UTF-8 when it starts with a byte order mark.
const saveCsv = (text, stem) => save(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }), stem + '.csv')
const saveSvg = (svg, stem) => save(new Blob([svg], { type: 'image/svg+xml' }), stem + '.svg')

/** The SVG drawn on a white canvas at twice its size, saved as a PNG. */
async function savePng(svg, stem) {
  const w = Number(/\bwidth="(\d+(?:\.\d+)?)"/.exec(svg)?.[1]) || 800
  const h = Number(/\bheight="(\d+(?:\.\d+)?)"/.exec(svg)?.[1]) || 600
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * 2)
    canvas.height = Math.round(h * 2)
    const g = canvas.getContext('2d')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png'))
    // A very big drawing can be too much for the browser's canvas (iPad Safari).
    if (!blob) throw new Error('too big')
    save(blob, stem + '.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A made picture's own file; when its address can't be read from here, it opens in a new tab to save. */
async function savePicture(p) {
  try {
    const res = await fetch(p.url)
    if (!res.ok) throw new Error('not found')
    save(await res.blob(), p.filename || 'picture.png')
  } catch {
    window.open(p.url, '_blank', 'noopener')
  }
}

// ── The frame every card shares ────────────────────────────

const BTN = 'min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation'

function Downloads({ list, testid }) {
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(null)
  const run = async d => {
    setBusy(d.label); setFailed(null)
    try { await d.run() } catch { setFailed(d.label) } finally { setBusy(null) }
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={testid}>
      {list.map(d => (
        <button key={d.label} type="button" disabled={busy === d.label} data-testid={'artifact-download-' + d.label.toLowerCase()}
          onClick={() => run(d)}
          className={BTN} aria-label={'Download: ' + d.label}>
          {busy === d.label ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {d.label}
        </button>
      ))}
      {failed && (
        <span role="status" className="text-sm text-destructive" data-testid="artifact-download-failed">
          {failed === 'PNG' ? 'Couldn\'t make the PNG: it may be too big for this browser. Try SVG.' : 'Couldn\'t download it. Try again.'}
        </span>
      )}
    </div>
  )
}

function Frame({ kind, title, note, cut, onOpen, downloads, children, testid }) {
  return (
    <figure className="rounded-lg border bg-background overflow-hidden" data-testid={testid}>
      <div className="flex items-center gap-2 px-3 py-2 section-head">
        <span className="text-xs uppercase tracking-wide opacity-80 shrink-0">{kind}</span>
        <span className="text-sm font-semibold min-w-0 flex-1 break-words" data-testid="artifact-title">{title || ''}</span>
        {onOpen && (
          <button type="button" onClick={onOpen} aria-label="Open full size" data-testid="artifact-open"
            className="w-12 h-12 -my-2 -mr-2 rounded-md inline-flex items-center justify-center hover:bg-black/10 touch-manipulation shrink-0">
            <Maximize2 className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="p-3 space-y-3">
        {children}
        {(note || cut > 0) && (
          <figcaption className="text-xs text-muted-foreground space-y-0.5">
            {note && <p className="break-words">{note}</p>}
            {cut > 0 && <p>{cut} more {cut === 1 ? 'row was' : 'rows were'} left off.</p>}
          </figcaption>
        )}
        {downloads}
      </div>
    </figure>
  )
}

function FullSize({ title, onClose, children, downloads }) {
  const closeRef = useRef(null)
  // Escape closes this view only: caught first (capture) and stopped, so the
  // Ask Pepper drawer underneath, which also closes on Escape, stays open.
  useEffect(() => {
    const key = e => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  // Focus on Close while it is open, and back to what opened it after.
  useEffect(() => {
    const opener = document.activeElement
    closeRef.current?.focus()
    return () => { if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus() }
  }, [])
  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={title || 'Full size'}
      onClick={e => { if (e.target === e.currentTarget) onClose() }} data-testid="artifact-full">
      <div className="bg-background rounded-lg shadow-xl w-full max-w-6xl flex flex-col max-h-[92vh]">
        <div className="flex items-center gap-2 px-4 py-2 section-head rounded-t-lg">
          <span className="text-sm font-semibold flex-1 min-w-0 break-words">{title || ''}</span>
          <button type="button" ref={closeRef} onClick={onClose} aria-label="Close" data-testid="artifact-full-close"
            className="w-12 h-12 -mr-2 rounded-md inline-flex items-center justify-center hover:bg-black/10 touch-manipulation">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="max-h-[85vh] overflow-y-auto p-4 space-y-3">
          {children}
          {downloads}
        </div>
      </div>
    </div>
  )
}

// ── A picture ──────────────────────────────────────────────

function PictureCard({ picture: p, linkFor }) {
  const [full, setFull] = useState(false)
  const [broken, setBroken] = useState(false)
  if (!p?.url) return null
  const downloads = <Downloads testid="picture-downloads" list={[{ label: 'Picture', run: () => savePicture(p) }]} />
  const img = cls => (broken
    ? <div className={cn('flex items-center justify-center bg-muted text-muted-foreground text-sm gap-2', cls)}><ImageIcon className="w-4 h-4" /> The picture can't be shown: it may have been deleted from the Media library.</div>
    : <img src={p.url} alt={p.alt_text || p.filename} onError={() => setBroken(true)} className={cls} />)
  return (
    <>
      <Frame kind="Picture" title={p.filename} testid="chat-picture-card" note={[p.maker && 'Made with ' + p.maker, p.category && 'in the Media library, ' + p.category].filter(Boolean).join(', ')}
        onOpen={broken ? null : () => setFull(true)}
        downloads={(
          <div className="flex flex-wrap gap-2">
            {p.link && (
              <Go to={p.link} linkFor={linkFor} data-testid="picture-media-link"
                className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation">
                Open in the Media library <ChevronRight className="w-4 h-4" />
              </Go>
            )}
            {downloads}
          </div>
        )}>
        <button type="button" onClick={() => !broken && setFull(true)} className="block w-full touch-manipulation" aria-label={'Open full size: ' + (p.alt_text || p.filename)}>
          {img('mx-auto max-h-72 w-auto max-w-full rounded-md object-contain bg-muted')}
        </button>
      </Frame>
      {full && (
        <FullSize title={p.filename} onClose={() => setFull(false)} downloads={downloads}>
          {img('mx-auto max-h-[70vh] w-auto max-w-full object-contain')}
          {p.alt_text && <p className="text-sm text-muted-foreground">{p.alt_text}</p>}
        </FullSize>
      )}
    </>
  )
}

// ── A table ────────────────────────────────────────────────

const RIGHT = new Set(['number', 'money', 'percent'])

function TableView({ table, tall = false }) {
  return (
    <div className={cn('overflow-auto rounded-md border', tall ? 'max-h-[70vh]' : 'max-h-80')}>
      <table className="w-full text-sm border-collapse" data-testid="artifact-table">
        <thead className="sticky top-0 bg-muted">
          <tr>
            {table.columns.map((c, j) => (
              <th key={j} scope="col" className={cn('px-3 py-2 font-semibold text-xs whitespace-nowrap', RIGHT.has(c.format) ? 'text-right' : 'text-left')}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className="border-t">
              {table.columns.map((c, j) => (
                <td key={j} className={cn('px-3 py-1.5 align-top', RIGHT.has(c.format) ? 'text-right tabular-nums whitespace-nowrap' : 'break-words min-w-[6rem]')}>
                  {tableCell(r[j], c, table.currency)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TableCard({ table }) {
  const [full, setFull] = useState(false)
  if (!table?.columns?.length) return null
  const stem = fileStem(table.title, 'table')
  const downloads = <Downloads testid="table-downloads" list={[{ label: 'CSV', run: () => saveCsv(tableCsv(table), stem) }]} />
  return (
    <>
      <Frame kind="Table" title={table.title} note={table.note} cut={table.cut} onOpen={() => setFull(true)} downloads={downloads} testid="chat-table-card">
        <TableView table={table} />
      </Frame>
      {full && <FullSize title={table.title} onClose={() => setFull(false)} downloads={downloads}><TableView table={table} tall /></FullSize>}
    </>
  )
}

// ── A chart ────────────────────────────────────────────────

function ChartCard({ chart }) {
  const [full, setFull] = useState(false)
  const [figures, setFigures] = useState(false)
  const brand = useBrandColour()
  const result = useMemo(() => chartResult(chart), [chart])
  const model = useMemo(() => chartModel(result), [result])
  const table = useMemo(() => chartTable(chart), [chart])
  if (!chart?.series?.length) return null
  const stem = fileStem(chart.title, 'chart')
  // The file has its own key: the names of the series, or of a pie's parts.
  const drawing = () => drawChart(model, { width: 960, brand, legend: 'inside' }).svg
  const list = [
    ...(model.ok ? [{ label: 'PNG', run: () => savePng(drawing(), stem) }, { label: 'SVG', run: () => saveSvg(drawing(), stem) }] : []),
    { label: 'CSV', run: () => saveCsv(tableCsv(table), stem) },
  ]
  const downloads = <Downloads testid="chart-downloads" list={list} />
  const body = tall => (
    <>
      {model.ok
        ? <ReportChart result={result} model={model} />
        : <p className="text-sm text-muted-foreground">{model.why || 'There is nothing to draw.'}</p>}
      {(tall || figures || !model.ok) && <TableView table={table} tall={tall} />}
    </>
  )
  return (
    <>
      <Frame kind="Chart" title={chart.title} note={chart.note} cut={chart.cut} onOpen={() => setFull(true)} testid="chat-chart-card"
        downloads={(
          <div className="flex flex-wrap gap-2">
            {model.ok && (
              <button type="button" onClick={() => setFigures(v => !v)} aria-expanded={figures} className={BTN} data-testid="chart-figures">
                {figures ? 'Hide the figures' : 'Show the figures'}
              </button>
            )}
            {downloads}
          </div>
        )}>
        {body(false)}
      </Frame>
      {full && <FullSize title={chart.title} onClose={() => setFull(false)} downloads={downloads}>{body(true)}</FullSize>}
    </>
  )
}

// ── A diagram ──────────────────────────────────────────────

function DiagramCard({ diagram }) {
  const [full, setFull] = useState(false)
  // Every word in it is escaped by diagramSvg() (shared/diagram.js).
  const svg = useMemo(() => (diagram?.nodes?.length ? diagramSvg(diagram) : ''), [diagram])
  if (!svg) return null
  const stem = fileStem(diagram.title, 'diagram')
  const downloads = (
    <Downloads testid="diagram-downloads" list={[
      { label: 'PNG', run: () => savePng(diagramSvg(diagram, { title: true }), stem) },
      { label: 'SVG', run: () => saveSvg(diagramSvg(diagram, { title: true }), stem) },
    ]} />
  )
  return (
    <>
      <Frame kind="Diagram" title={diagram.title} note={diagram.note} onOpen={() => setFull(true)} downloads={downloads} testid="chat-diagram-card">
        <div className="flex justify-center [&>svg]:max-h-[420px] [&>svg]:w-auto [&>svg]:max-w-full [&>svg]:h-auto" data-testid="artifact-diagram" dangerouslySetInnerHTML={{ __html: svg }} />
      </Frame>
      {full && (
        <FullSize title={diagram.title} onClose={() => setFull(false)} downloads={downloads}>
          <div className="overflow-auto [&>svg]:max-w-none [&>svg]:h-auto [&>svg]:mx-auto [&>svg]:block" dangerouslySetInnerHTML={{ __html: svg }} />
        </FullSize>
      )}
    </>
  )
}
