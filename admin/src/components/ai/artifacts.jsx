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
// A slide deck or a one-page handout (make_deck, 19 Dec 2026, migration 363):
// DeckCard fetches the document the server wrote (GET /api/ai/decks/:id) and
// shows it only ever as a sandboxed srcdoc frame (DeckFrame), with full
// screen and Download .html.
//
// A table or chart of an ask_data or run_report answer (item.keep, 23 Dec
// 2026) has Save as a report and Add to a dashboard under it (KeepBar): the
// server builds the report again from the answer stored with the card
// (POST /api/ai/conversations/:id/cards/:toolUseId/keep) and the chat keeps
// what was done (item.kept), so the bar shows it after a reload.
//
//   <ArtifactCard item={{ type: 'picture' | 'table' | 'chart' | 'diagram' | 'deck', ... }} linkFor onKeep />

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Download, Maximize2, X, Image as ImageIcon, ChevronLeft, ChevronRight, Loader2, Presentation, RotateCw, FileBarChart, LayoutDashboard, Check } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { useApi } from '@/lib/api'
import { inOfficeApp, canSaveInApp, saveFile, appSaid } from '@/lib/officeApp'
import { usePermission } from '@/hooks/usePermission'
import { Go } from '@/components/forms/FormSheet'
import ReportChart, { useBrandColour } from '@/components/reports/ReportChart'
import { chartModel, drawChart } from '@shared/reports/chart.js'
import { tableCell, tableCsv, chartResult, chartTable, fileStem } from '@shared/chatArtifacts.js'
import { diagramSvg } from '@shared/diagram.js'

export default function ArtifactCard({ item, linkFor = null, onKeep = null }) {
  const keep = item?.keep && item.tool_use_id && onKeep
    ? <KeepBar item={item} onKeep={onKeep} linkFor={linkFor} />
    : null
  if (item?.type === 'picture') return <PictureCard picture={item.picture} linkFor={linkFor} />
  if (item?.type === 'table') return <TableCard table={item.table} keep={keep} />
  if (item?.type === 'chart') return <ChartCard chart={item.chart} keep={keep} />
  if (item?.type === 'diagram') return <DiagramCard diagram={item.diagram} />
  if (item?.type === 'deck') return <DeckCard deck={item.deck} />
  return null
}

// ── Downloads ──────────────────────────────────────────────

// A browser's download, or the Office app's share sheet (lib/officeApp.jsx).
const save = (blob, name, how) => saveFile(blob, name, how)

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
    await save(blob, stem + '.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A made picture's own file; when its address can't be read from here, it opens in a new tab to save. */
async function savePicture(p) {
  let blob = null
  try {
    const res = await fetch(p.url)
    if (!res.ok) throw new Error('not found')
    blob = await res.blob()
  } catch {
    window.open(p.url, '_blank', 'noopener')
    return
  }
  await save(blob, p.filename || 'picture.png')
}

// ── The frame every card shares ────────────────────────────

const BTN = 'min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation'

function Downloads({ list, testid }) {
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(null)
  const run = async d => {
    setBusy(d.label); setFailed(null)
    try { await d.run() } catch (err) { setFailed(appSaid(err) ? { label: d.label, said: appSaid(err) } : d.label) } finally { setBusy(null) }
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
          {failed?.said || (failed === 'PNG' ? 'Couldn\'t make the PNG: it may be too big for this browser. Try SVG.' : 'Couldn\'t download it. Try again.')}
        </span>
      )}
    </div>
  )
}

function Frame({ kind, title, note, cut, onOpen, openLabel = 'Open full size', downloads, children, testid }) {
  return (
    <figure className="rounded-lg border bg-background overflow-hidden" data-testid={testid}>
      <div className="flex items-center gap-2 px-3 py-2 section-head">
        <span className="text-xs uppercase tracking-wide opacity-80 shrink-0">{kind}</span>
        <span className="text-sm font-semibold min-w-0 flex-1 break-words" data-testid="artifact-title">{title || ''}</span>
        {onOpen && (
          <button type="button" onClick={onOpen} aria-label={openLabel} data-testid="artifact-open"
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

/**
 * The full size view. `fill` (a slide deck): it covers the whole window with
 * no 85vh cap, its body is a column the children share, and it asks the
 * browser for full screen on this view itself where that is allowed (not in
 * the Office app, whose view already fills the phone). Escape in browser full
 * screen leaves full screen first (the browser keeps that key); the next one
 * closes the view.
 */
function FullSize({ title, onClose, children, downloads, fill = false }) {
  const closeRef = useRef(null)
  const rootRef = useRef(null)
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
  useEffect(() => {
    if (!fill || inOfficeApp()) return
    const el = rootRef.current
    const ask = el?.requestFullscreen || el?.webkitRequestFullscreen
    try {
      const asked = ask?.call(el)
      if (asked && typeof asked.catch === 'function') asked.catch(() => { /* not allowed here: the window-sized view stays */ })
    } catch { /* the same */ }
    return () => {
      const doc = document
      if ((doc.fullscreenElement || doc.webkitFullscreenElement) !== el) return
      try {
        const left = (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc)
        if (left && typeof left.catch === 'function') left.catch(() => {})
      } catch { /* already out */ }
    }
  }, [fill])
  if (fill) {
    return (
      <div ref={rootRef} className="fixed inset-0 z-[80] bg-background flex flex-col" role="dialog" aria-modal="true" aria-label={title || 'Full screen'} data-testid="artifact-full">
        <div className="flex items-center gap-2 px-4 py-2 section-head shrink-0">
          <span className="text-sm font-semibold flex-1 min-w-0 break-words">{title || ''}</span>
          <button type="button" ref={closeRef} onClick={onClose} aria-label="Close" data-testid="artifact-full-close"
            className="w-12 h-12 -mr-2 rounded-md inline-flex items-center justify-center hover:bg-black/10 touch-manipulation">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col gap-3 p-3 sm:p-4">
          {children}
          {downloads}
        </div>
      </div>
    )
  }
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

function TableCard({ table, keep = null }) {
  const [full, setFull] = useState(false)
  if (!table?.columns?.length) return null
  const stem = fileStem(table.title, 'table')
  const downloads = <Downloads testid="table-downloads" list={[{ label: 'CSV', run: () => saveCsv(tableCsv(table), stem) }]} />
  return (
    <>
      <Frame kind="Table" title={table.title} note={table.note} cut={table.cut} onOpen={() => setFull(true)} testid="chat-table-card"
        downloads={<>{downloads}{keep}</>}>
        <TableView table={table} />
      </Frame>
      {full && <FullSize title={table.title} onClose={() => setFull(false)} downloads={downloads}><TableView table={table} tall /></FullSize>}
    </>
  )
}

// ── A chart ────────────────────────────────────────────────

function ChartCard({ chart, keep = null }) {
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
          <>
            <div className="flex flex-wrap gap-2">
              {model.ok && (
                <button type="button" onClick={() => setFigures(v => !v)} aria-expanded={figures} className={BTN} data-testid="chart-figures">
                  {figures ? 'Hide the figures' : 'Show the figures'}
                </button>
              )}
              {downloads}
            </div>
            {keep}
          </>
        )}>
        {body(false)}
      </Frame>
      {full && <FullSize title={chart.title} onClose={() => setFull(false)} downloads={downloads}>{body(true)}</FullSize>}
    </>
  )
}

// ── Keeping a table or chart as a report ───────────────────

const PRIMARY = 'min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation disabled:opacity-50'
const FIELD = 'min-h-[48px] w-full rounded-md border bg-background px-3 text-sm touch-manipulation'

/**
 * Save as a report and Add to a dashboard, under a table or chart card whose
 * figures came from a report answer (item.keep). The server builds the report
 * again from that answer; nothing here sends figures. Each choice opens its
 * own small panel with its own button (Standard Design Rule 5).
 */
function KeepBar({ item, onKeep, linkFor }) {
  const api = useApi()
  const reports = usePermission('reports')
  const boards = usePermission('custom_dashboard')
  const kept = item.kept || null
  const existing = item.keep.kind === 'report'
  const report = kept?.report || (existing && item.keep.report ? { id: item.keep.report, name: item.keep.name } : null)
  const [open, setOpen] = useState(null)          // 'report' | 'dashboard'
  const [name, setName] = useState(item.keep.name || '')
  const [venue, setVenue] = useState('')
  const [board, setBoard] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const venues = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), enabled: open === 'dashboard' })
  const list = useQuery({
    queryKey: ['keep-dashboards', venue],
    queryFn: () => api.get('/custom-dashboards/dashboards?venue_id=' + encodeURIComponent(venue)),
    enabled: open === 'dashboard' && !!venue,
  })
  useEffect(() => {
    if (!venue && venues.data?.length === 1) setVenue(venues.data[0].id)
  }, [venues.data, venue])
  useEffect(() => { setBoard('') }, [venue])

  const canSave = reports.canUse
  // A plan card is saved as a report first, which needs Use on Reports.
  const canBoard = boards.canManage && (report ? reports.canView : reports.canUse)
  if (!canSave && !canBoard) return null

  const go = async body => {
    setBusy(true); setError(null)
    try {
      const res = await onKeep(item.tool_use_id, body)
      if (res?.already && body.action === 'dashboard') setError('That report is already on that dashboard.')
      else setOpen(null)
    } catch (err) {
      setError(keepProblem(err))
    } finally { setBusy(false) }
  }
  const toggle = which => { setError(null); setOpen(o => (o === which ? null : which)) }
  const reportLink = report ? '/reports/' + encodeURIComponent(report.id) : null
  const onBoards = kept?.dashboards || []

  return (
    <div className="space-y-2 border-t pt-3" data-testid="keep-bar">
      {(report || onBoards.length > 0) && (
        <div className="text-sm space-y-1" role="status" data-testid="keep-done">
          {report && !existing && (
            <p className="flex items-start gap-1.5"><Check className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
              <span className="min-w-0 break-words">Saved as the report <span className="font-medium">{report.name}</span>. It reads the data again each time it is opened.</span>
            </p>
          )}
          {onBoards.map((d, i) => (
            <p key={d.id + '-' + i} className="flex items-start gap-1.5"><Check className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
              <span className="min-w-0 break-words">On the dashboard <span className="font-medium">{d.name}</span>{d.venue ? ' at ' + d.venue : ''}.</span>
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {reportLink && (
          <Go to={reportLink} linkFor={linkFor} className={BTN} data-testid="keep-open-report">
            <FileBarChart className="w-4 h-4" /> Open the report
          </Go>
        )}
        {!report && !existing && canSave && (
          <button type="button" className={BTN} onClick={() => toggle('report')} aria-expanded={open === 'report'} data-testid="keep-report">
            <FileBarChart className="w-4 h-4" /> Save as a report
          </button>
        )}
        {canBoard && (
          <button type="button" className={BTN} onClick={() => toggle('dashboard')} aria-expanded={open === 'dashboard'} data-testid="keep-dashboard">
            <LayoutDashboard className="w-4 h-4" /> Add to a dashboard
          </button>
        )}
      </div>

      {open === 'report' && (
        <div className="rounded-md border bg-muted/30 p-3 space-y-2" data-testid="keep-report-panel">
          <label className="block text-sm font-medium" htmlFor={'keep-name-' + item.tool_use_id}>Name of the report</label>
          <input id={'keep-name-' + item.tool_use_id} value={name} maxLength={120} onChange={e => setName(e.target.value)}
            className={FIELD} data-testid="keep-name" />
          <p className="text-xs text-muted-foreground">The report is made from the same question, so it shows the latest figures each time. It is yours until you share it.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={busy || !name.trim()} onClick={() => go({ action: 'report', name: name.trim() })} data-testid="keep-report-save">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save the report
            </button>
            <button type="button" className={BTN} onClick={() => setOpen(null)}>Cancel</button>
          </div>
        </div>
      )}

      {open === 'dashboard' && (
        <div className="rounded-md border bg-muted/30 p-3 space-y-2" data-testid="keep-dashboard-panel">
          {!report && !existing && (
            <>
              <label className="block text-sm font-medium" htmlFor={'keep-dname-' + item.tool_use_id}>Name of the report</label>
              <input id={'keep-dname-' + item.tool_use_id} value={name} maxLength={120} onChange={e => setName(e.target.value)}
                className={FIELD} data-testid="keep-dashboard-name" />
              <p className="text-xs text-muted-foreground">It is saved as a report first: the dashboard shows the report, with the latest figures.</p>
            </>
          )}
          {(venues.data?.length || 0) > 1 && (
            <>
              <label className="block text-sm font-medium" htmlFor={'keep-venue-' + item.tool_use_id}>Venue</label>
              <select id={'keep-venue-' + item.tool_use_id} value={venue} onChange={e => setVenue(e.target.value)} className={FIELD} data-testid="keep-venue">
                <option value="">Pick a venue</option>
                {venues.data.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </>
          )}
          {venue && (
            list.isLoading
              ? <p className="text-sm text-muted-foreground">Loading the dashboards…</p>
              : (list.data?.length
                ? (
                  <>
                    <label className="block text-sm font-medium" htmlFor={'keep-board-' + item.tool_use_id}>Dashboard</label>
                    <select id={'keep-board-' + item.tool_use_id} value={board} onChange={e => setBoard(e.target.value)} className={FIELD} data-testid="keep-board">
                      <option value="">Pick a dashboard</option>
                      {list.data.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </>
                )
                : (
                  <p className="text-sm text-muted-foreground" data-testid="keep-no-boards">
                    This venue has no dashboards yet. Make one on the <Go to="/dashboards" linkFor={linkFor} className="underline">Dashboards page</Go>, then come back to this card.
                  </p>
                ))
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={busy || !board || (!report && !existing && !name.trim())}
              onClick={() => go({ action: 'dashboard', dashboard_id: board, ...(!report && !existing ? { name: name.trim() } : {}) })} data-testid="keep-dashboard-save">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Add it
            </button>
            <button type="button" className={BTN} onClick={() => setOpen(null)}>Cancel</button>
          </div>
          <p className="text-xs text-muted-foreground">People who open the dashboard see the report only once it is shared with them (on the report's page).</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="keep-error">{error}</p>}
    </div>
  )
}

/** A refusal in words: the API's own sentence, else the connection. */
function keepProblem(err) {
  const m = String(err?.message || '')
  if (!m || /^HTTP \d|Failed to fetch|Load failed|NetworkError/i.test(m)) return 'Couldn\'t reach the server. Check the connection and try again.'
  return /[.!?]$/.test(m) ? m : m + '.'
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

// ── A slide deck or a handout (make_deck) ──────────────────
//
// The server writes the whole document from fixed layouts (deckHtml() in
// shared/pepperDecks.js); the model never writes HTML. Here it is only ever
// the srcdoc of a sandboxed frame, never put in this page and never opened as
// an address of its own:
// - sandbox exactly allow-scripts for a slide deck (its one script is the
//   hash-pinned runtime that shows one slide at a time), empty for a handout.
//   Never allow-same-origin: main.jsx keeps the sign-in tokens in localStorage.
// - The frame is drawn only once its HTML is in hand, with srcDoc and sandbox
//   on the element before React puts it in the page, so its first load is the
//   deck. A second load is the deck going somewhere else: the frame is
//   removed and the card says it was stopped. It is keyed by the deck's id and
//   never moved (a moved frame loads again).
// - A slide deck's frame takes no tap and no focus (pointer-events-none,
//   tabIndex -1): keys pressed in a frame never reach this window, so the
//   slide bar, the arrow keys and Escape stay the app's. A handout's frame
//   keeps pointer events so it scrolls; Close is the way out after a tap in it.
// - Messages: the frame tells its slide with { type: 'pepper-deck:at', slide,
//   count }, taken only from that frame's own window with whole numbers in
//   range; the bar sends { type: 'pepper-deck:go', slide }.
// Download .html fetches the file version (no script) and saves it as an
// octet-stream Blob, so the browser saves it and never opens it here.

const AT = 'pepper-deck:at'
const GO = 'pepper-deck:go'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function deckStem(deck) {
  return fileStem(deck.title, 'deck') + (deck.version > 1 ? '-v' + deck.version : '')
}

function deckLine(deck, count) {
  const version = 'version ' + (Number(deck.version) || 1)
  return deck.kind === 'handout'
    ? 'Handout \u00B7 ' + version
    : 'Slide deck \u00B7 ' + count + (count === 1 ? ' slide' : ' slides') + ' \u00B7 ' + version
}

const deckWord = deck => (deck?.kind === 'handout' ? 'handout' : 'deck')

/**
 * What went wrong, in a sentence that ends with a full stop: gone (404), the
 * API's own sentence (a refusal under 500), else the connection (fetch's own
 * words, an HTML error page from the proxy, a 5xx).
 */
function deckProblem(err, deck, doing = 'loaded') {
  const word = deckWord(deck)
  if (appSaid(err)) return appSaid(err)
  if (err?.status === 404) return 'This ' + word + ' is no longer kept.'
  const said = typeof err?.body?.error === 'string' ? err.body.error.trim() : ''
  if (said && err.status < 500) return /[.!?]$/.test(said) ? said : said + '.'
  return 'The ' + word + ' couldn\'t be ' + doing + '. Check the connection and try again.'
}

/** The element's width, measured before the first paint and on every resize. */
function useWidth(ref) {
  const [width, setWidth] = useState(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

/** The nearest box that scrolls (the chat's list), else the window. */
function scrollBox(el) {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY
    if (y === 'auto' || y === 'scroll') return p
  }
  return null
}

/** True once the element comes within 600 px of what shows: a long chat doesn't fetch every deck. */
function useNear(ref) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver(seen => { if (seen.some(e => e.isIntersecting)) setNear(true) },
      { root: scrollBox(el), rootMargin: '600px 0px 600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, near])
  return near
}

/** Tells a deck's frame to show a slide (the runtime checks it came from here). */
function goTo(frame, slide) {
  frame?.contentWindow?.postMessage({ type: GO, slide }, '*')
}

/**
 * Moves one deck frame: move(slide) and step(by). A move asked for before the
 * frame has answered the last one counts from the slide asked for (a key held
 * down, quick taps), not from the one still showing.
 */
function useMover(frameRef, at, count, ready) {
  const s = useRef({ at, count, ready, asked: null })
  s.current.at = at
  s.current.count = count
  s.current.ready = ready
  useEffect(() => { if (s.current.asked === at) s.current.asked = null }, [at])
  const move = useCallback(to => {
    const now = s.current
    if (!now.ready) return
    const slide = Math.min(now.count, Math.max(1, to))
    if (slide === (now.asked ?? now.at)) return
    now.asked = slide
    goTo(frameRef.current, slide)
  }, [frameRef])
  const step = useCallback(by => move((s.current.asked ?? s.current.at) + by), [move])
  return useMemo(() => ({ move, step }), [move, step])
}

/**
 * One sandboxed frame for the deck's HTML. frameRef gets the element (to send
 * it go messages); onAt(slide) hears where it is; onStopped() is called on a
 * second load.
 */
function DeckFrame({ deck, html, slides, count, frameRef, onAt, onStopped, className }) {
  const ref = useRef(null)
  const loads = useRef(0)
  const said = useRef({ onAt, onStopped })
  said.current = { onAt, onStopped }
  const setRef = useCallback(el => {
    ref.current = el
    if (frameRef) frameRef.current = el
  }, [frameRef])
  // Listening from the commit on, before the frame's document can run.
  useLayoutEffect(() => {
    const take = e => {
      const win = ref.current?.contentWindow
      if (!win || e.source !== win) return
      const d = e.data
      if (!d || typeof d !== 'object' || d.type !== AT) return
      if (!Number.isInteger(d.slide) || !Number.isInteger(d.count) || d.slide < 1 || d.slide > count) return
      said.current.onAt?.(d.slide)
    }
    window.addEventListener('message', take)
    return () => window.removeEventListener('message', take)
  }, [count])
  return (
    <iframe key={deck.id} ref={setRef} title={deck.title || 'Slide deck'}
      sandbox={slides ? 'allow-scripts' : ''} srcDoc={html} allow="" referrerPolicy="no-referrer"
      tabIndex={slides ? -1 : undefined}
      onLoad={() => { loads.current += 1; if (loads.current > 1) said.current.onStopped?.() }}
      data-testid="deck-frame"
      className={cn('block w-full h-full border-0 bg-white', slides && 'pointer-events-none', className)} />
  )
}

/** Previous, where it is, Next: icons only when the bar is narrow (the words stay as labels). */
function SlideBar({ at, count, ready, onStep, compact }) {
  const btn = cn(BTN, 'min-w-[48px] justify-center disabled:opacity-40')
  return (
    <div className="flex items-center gap-2" data-testid="deck-bar">
      <button type="button" className={btn} aria-label="Previous slide" data-testid="deck-prev"
        disabled={!ready || at <= 1} onClick={() => onStep(-1)}>
        <ChevronLeft className="w-4 h-4" />{!compact && 'Previous'}
      </button>
      <span className="flex-1 text-center text-sm tabular-nums" aria-live="polite" data-testid="deck-at">{at} of {count}</span>
      <button type="button" className={btn} aria-label="Next slide" data-testid="deck-next"
        disabled={!ready || at >= count} onClick={() => onStep(1)}>
        {!compact && 'Next'}<ChevronRight className="w-4 h-4" />
      </button>
    </div>
  )
}

/**
 * Download .html: the file version, fetched on press and saved as an
 * octet-stream Blob, never opened here. In the Office app it goes to the
 * app's share sheet as an HTML file (saveFile()); a build of the app from
 * before 23 Dec 2026 can't save files, so there it says where to download
 * instead; `quiet` leaves that note out (full screen, the card has it).
 */
function DeckDownload({ deck, quiet = false }) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(null)
  if (inOfficeApp() && !canSaveInApp()) {
    if (quiet) return null
    return (
      <p className="text-sm text-muted-foreground" data-testid="deck-office-note">
        To download this {deck.kind === 'handout' ? 'handout' : 'deck'}, update the Macaroonie Office app, or open Macaroonie in your browser.
      </p>
    )
  }
  const run = async () => {
    setBusy(true); setFailed(null)
    try {
      const res = await api.get('/ai/decks/' + deck.id + '?as=file')
      if (typeof res?.html !== 'string' || !res.html) throw new Error('empty')
      await save(new Blob([res.html], { type: 'application/octet-stream' }), deckStem(deck) + '.html', { appType: 'text/html' })
    } catch (err) {
      setFailed(deckProblem(err, deck, 'downloaded'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BTN} disabled={busy} onClick={run} data-testid="deck-download">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download .html
      </button>
      {failed && <span role="status" className="text-sm text-destructive" data-testid="deck-download-failed">{failed}</span>}
    </div>
  )
}

/** What shows in the frame's place while there is no frame. */
function DeckBox({ slides, children, testid }) {
  return (
    <div data-testid={testid}
      className={cn('w-full rounded-md border bg-muted/40 flex flex-col items-center justify-center gap-2 p-4 text-sm text-muted-foreground text-center', slides ? 'aspect-video' : 'h-[420px]')}>
      {children}
    </div>
  )
}

function DeckCard({ deck }) {
  const api = useApi()
  const box = useRef(null)
  const cardFrame = useRef(null)
  const fullFrame = useRef(null)
  const near = useNear(box)
  const width = useWidth(box)
  const ok = UUID.test(String(deck?.id || ''))
  const slides = deck?.kind !== 'handout'
  const count = Math.max(1, Math.floor(Number(deck?.count)) || 1)
  // The frames keep the first document they got, whatever comes after: a
  // new srcdoc would load the frame again, which the guard takes for the
  // deck going somewhere else. Once it is in hand the query is off, so a
  // bare invalidateQueries() (a form saved, a person changed on a shared
  // tablet) doesn't fetch it again; a new version is a new card anyway.
  const [html, setHtml] = useState(null)
  const { data, error, isError, refetch, isFetching } = useQuery({
    queryKey: ['ai-deck', deck?.id],
    queryFn: () => api.get('/ai/decks/' + deck.id + '?as=view'),
    enabled: ok && near && !html,
    staleTime: Infinity,
    retry: (n, err) => err?.status !== 404 && n < 1,
  })
  const got = typeof data?.html === 'string' && data.html ? data.html : null
  if (got && !html) setHtml(got)
  const [at, setAt] = useState(1)
  const [ready, setReady] = useState(false)
  const [full, setFull] = useState(false)
  const [fullAt, setFullAt] = useState(1)
  const [fullReady, setFullReady] = useState(false)
  const [stopped, setStopped] = useState(false)
  const mover = useMover(cardFrame, at, count, ready)
  // Where each frame is, for the hand-over between the card and full screen.
  const where = useRef({ card: 1, full: null })
  const onCardAt = useCallback(slide => { where.current.card = slide; setAt(slide); setReady(true) }, [])
  const onFullAt = useCallback(slide => {
    // Full screen opens where the card was: its first answer is answered with a go.
    if (where.current.full == null) {
      where.current.full = slide
      if (slide !== where.current.card) { goTo(fullFrame.current, where.current.card); return }
    }
    where.current.full = slide
    setFullAt(slide)
    setFullReady(true)
  }, [])
  const open = useCallback(() => {
    where.current.full = null
    setFullAt(where.current.card)
    setFullReady(false)
    setFull(true)
  }, [])
  const close = useCallback(() => {
    setFull(false)
    // The card follows where full screen was left.
    const left = where.current.full
    if (left != null && left !== where.current.card) goTo(cardFrame.current, left)
  }, [])
  const stop = useCallback(() => { setStopped(true); setFull(false) }, [])
  if (!ok) return null
  // Under 480 px of card width (the card's padding is 24) the bar's words go.
  const compact = width != null && width + 24 < 480
  const live = !!html && !stopped
  const word = deckWord(deck)
  const body = stopped
    ? <DeckBox slides={slides} testid="deck-stopped">This {word} tried to open something else, so it was stopped.</DeckBox>
    : html
      ? (
        <div className={cn('w-full rounded-md border overflow-hidden', slides ? 'aspect-video' : 'h-[420px]')}>
          <DeckFrame deck={deck} html={html} slides={slides} count={count} frameRef={cardFrame} onAt={onCardAt} onStopped={stop} />
        </div>
      )
      : isError
        ? (
          <DeckBox slides={slides} testid={error?.status === 404 ? 'deck-gone' : 'deck-error'}>
            <p>{deckProblem(error, deck)}</p>
            {error?.status !== 404 && (
              <button type="button" className={BTN} onClick={() => refetch()} disabled={isFetching} data-testid="deck-retry">
                {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCw className="w-4 h-4" />} Try again
              </button>
            )}
          </DeckBox>
        )
        : <DeckBox slides={slides} testid="deck-loading"><Loader2 className="w-5 h-5 animate-spin" /> Getting the {word} ready...</DeckBox>
  return (
    <>
      <Frame kind={<Presentation className="w-4 h-4" aria-hidden="true" />} title={deck.title} testid="deck-card"
        onOpen={live ? open : null} openLabel="Open full screen"
        downloads={live ? <DeckDownload deck={deck} /> : null}>
        <div ref={box} className="space-y-3">
          <p className="text-xs text-muted-foreground" data-testid="deck-line">{deckLine(deck, count)}</p>
          {body}
          {live && slides && <SlideBar at={at} count={count} ready={ready} compact={compact} onStep={mover.step} />}
        </div>
      </Frame>
      {full && live && (
        <FullSize fill title={deck.title} onClose={close}>
          <DeckFull deck={deck} html={html} slides={slides} count={count} at={fullAt} ready={fullReady}
            frameRef={fullFrame} onAt={onFullAt} onStopped={stop} />
        </FullSize>
      )}
    </>
  )
}

/**
 * The line under a slide held upright, only where turning the screen gives a
 * bigger slide: a touch screen whose view turns with it and can go full
 * screen. Not in the Office app (it stays upright: DeckFull turns the slide
 * there) nor in a browser without full screen (an iPhone's: its bars take
 * the height when sideways). Else null.
 */
function turnWords() {
  if (typeof window === 'undefined' || inOfficeApp()) return null
  if (!window.matchMedia?.('(pointer: coarse)').matches) return null
  if (!(document.fullscreenEnabled || document.webkitFullscreenEnabled)) return null
  const short = Math.min(window.screen?.width || 0, window.screen?.height || 0)
  return 'Turn your ' + (short > 0 && short < 600 ? 'phone' : 'tablet') + ' sideways for a bigger slide.'
}

// The room a line above or under the slide takes.
const LINE = 40

/**
 * Full screen: the slide as large as fits (a handout fills the space and
 * scrolls), the slide bar and Download in one row under it, and the keys on
 * this window (the frame never has the focus): arrows, Page Up / Page Down,
 * Home and End, stopped here so the page under the view never acts on them
 * (a designer nudging its selected block). Space is left to the focused
 * button; Escape is FullSize's. Upright, the slide sits at the top with a
 * line about turning the screen where that helps; in the Office app, which
 * stays upright, the slide is turned on its side to fill the height when
 * that is much bigger. The frame sits in one box whatever the shape, so it
 * never moves (a moved frame loads again).
 */
function DeckFull({ deck, html, slides, count, at, ready, frameRef, onAt, onStopped }) {
  const stage = useRef(null)
  const [room, setRoom] = useState(null)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const read = () => setRoom({ w: el.clientWidth, h: el.clientHeight })
    read()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', read)
      return () => window.removeEventListener('resize', read)
    }
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const mover = useMover(frameRef, at, count, ready)
  useEffect(() => {
    const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }
    const key = e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      if (!Object.hasOwn(by, e.key) && e.key !== 'Home' && e.key !== 'End') return
      e.stopImmediatePropagation()
      if (!slides || e.defaultPrevented) return
      e.preventDefault()
      if (Object.hasOwn(by, e.key)) mover.step(by[e.key])
      else mover.move(e.key === 'Home' ? 1 : Infinity)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [slides, mover])
  const portrait = !!room && room.h > room.w
  const turn = slides && portrait ? turnWords() : null
  // 16:9 as large as the space allows, less a line's room when there is one.
  const flat = room ? Math.max(0, Math.floor(Math.min(room.w, (room.h - (turn ? LINE : 0)) * 16 / 9))) : 0
  const onSide = room ? Math.max(0, Math.floor(Math.min(room.h - LINE, room.w * 16 / 9))) : 0
  const turned = slides && portrait && inOfficeApp() && onSide > flat * 1.25
  const w = turned ? onSide : flat
  const h = Math.floor(w * 9 / 16)
  const place = !room ? null
    : turned ? { top: LINE + (room.h - LINE) / 2, transform: 'translate(-50%, -50%) rotate(90deg)' }
      : portrait ? { top: 0, transform: 'translateX(-50%)' }
        : { top: '50%', transform: 'translate(-50%, -50%)' }
  return (
    <>
      <div ref={stage} className="flex-1 min-h-0 relative overflow-hidden" data-testid="deck-stage">
        {slides
          ? room && (
            <div className="absolute rounded-md border overflow-hidden" data-testid="deck-slot" data-turned={turned ? 'yes' : 'no'}
              style={{ width: w, height: h, left: '50%', ...place }}>
              <DeckFrame deck={deck} html={html} slides count={count} frameRef={frameRef} onAt={onAt} onStopped={onStopped} />
            </div>
          )
          : (
            <div className="absolute inset-0 rounded-md border overflow-hidden">
              <DeckFrame deck={deck} html={html} slides={false} count={count} frameRef={frameRef} onAt={onAt} onStopped={onStopped} />
            </div>
          )}
        {turn && !turned && (
          <p className="absolute inset-x-0 text-sm text-muted-foreground text-center" style={{ top: h + 12 }} data-testid="deck-turn">{turn}</p>
        )}
        {turned && (
          <p className="absolute inset-x-0 top-0 text-sm text-muted-foreground text-center" data-testid="deck-turned">The slide is on its side to fill the screen: turn your phone to read it.</p>
        )}
      </div>
      <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2">
        {slides && (
          <div className="flex-[1_1_16rem] min-w-0">
            <SlideBar at={at} count={count} ready={ready} compact={!!room && room.w < 480} onStep={mover.step} />
          </div>
        )}
        <DeckDownload deck={deck} quiet />
      </div>
    </>
  )
}
