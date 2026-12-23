// src/pages/Timeline.jsx
// Gantt-style timeline:
//  - Rows = tables (grouped by section)
//  - Columns = time slots across the selected day
//  - Bookings rendered as draggable cards positioned by time
//  - Drag to new slot or new table → PATCH booking (admin override); what a drag
//    saves, the words on the dragged tile and the Undo: components/bookings/timelineDrag.js
//  - Click booking → detail drawer
//  - Live WS updates via useRealtimeBookings
//
// B1: Grey background strips on fully-unavailable slots (covers=1 overlay)
// B2: Inline "Confirm" button on unconfirmed cards when enable_unconfirmed_flow is on
//
// Every booking time is placed and shown on the venue's clock (venues.timezone,
// components/bookings/venueTime.js), whatever the browser's zone is: the bars,
// the now line, today and the sitting figures. The hour axis is venue hours, so
// a click on the canvas is already a venue time.
// A walk-in (source walk_in, BK2 R13) has the Walk-in chip on its tile.

import { useState, useMemo, useCallback, useEffect, useRef, createContext, useContext } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, addDays, subDays, parseISO, startOfDay } from 'date-fns'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors, useDroppable, useDraggable } from '@dnd-kit/core'
import { restrictToWindowEdges } from '@dnd-kit/modifiers'
import { ChevronLeft, ChevronRight, Plus, TriangleAlert, Phone, Info, Lock, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useRealtimeBookings } from '@/hooks/useRealtimeBookings'
import { usePermission } from '@/hooks/usePermission'
import { cn, formatTime, STATUS_COLOURS, STATUS_LABELS, openPicker } from '@/lib/utils'
import BookingDrawer from '@/components/bookings/BookingDrawer'
import NewBookingModal from '@/components/bookings/NewBookingModal'
import { tableRuns } from '@/components/bookings/tableRuns'
import { DRAG_AUTO_SCROLL, dragMinutes, dropOf, dropWords, movedWords, sameDrop, sideScroll, undoMove } from '@/components/bookings/timelineDrag'
import { WalkInChip } from '@/components/bookings/walkIn'
import { venueHours, venueTime, venueToday } from '@/components/bookings/venueTime'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'
import { useSettings, hexToRgba } from '@/contexts/SettingsContext'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'

// ── Constants ────────────────────────────────────────────────
const HOUR_WIDTH   = 80     // px per hour
const START_HOUR   = 9      // timeline starts at 09:00

// Row height per tile mode / compact font size.
// Compact heights give slightly larger tiles vs the original 32 px for readability.
// Extensive height fits 3 lines of booking info.
const ROW_HEIGHT_MAP = {
  compact: { sm: 36, md: 44, lg: 52 },
  extensive: 72,
}
// Fallback used anywhere that still references the old constant (e.g. initial render)
const ROW_HEIGHT   = 36
const END_HOUR     = 24     // timeline ends at 24:00
const TOTAL_HOURS  = END_HOUR - START_HOUR
const TOTAL_WIDTH  = TOTAL_HOURS * HOUR_WIDTH
const LABEL_WIDTH  = 80    // px — must match .timeline-grid { grid-template-columns: 80px 1fr }
const MOVED_LINE_MS = 30_000  // how long "Moved ... Undo" stays after a drag

// The x of a moment on the venue's clock (tz: the venue's zone).
function timeToX(iso, hw = HOUR_WIDTH, sh = START_HOUR, tz) {
  return (venueHours(iso, tz) - sh) * hw
}

// Convert a Postgres TIME string ('HH:MM' or 'HH:MM:SS') to canvas x position.
// Used to convert sitting opens_at/closes_at (not full timestamps) to pixels.
function sittingTimeToX(t, hw = HOUR_WIDTH, sh = START_HOUR) {
  const [h, m] = t.split(':').map(Number)
  return (h + m / 60 - sh) * hw
}

function durationToWidth(startIso, endIso, hw = HOUR_WIDTH) {
  const start = parseISO(startIso)
  const end   = parseISO(endIso)
  const mins  = (end - start) / 60_000
  return (mins / 60) * hw
}

// ── Draggable booking card ────────────────────────────────────
// spanRows: 1 = normal single-row card
//           N = spans N consecutive table rows (height multiplied)
// tileMode: 'compact' | 'extensive'
// compactFontSize: 'sm' | 'md' | 'lg'  (ignored in extensive mode)
// tableById: Map<uuid, table> — used in extensive mode for table label display
// Bookings = View: the timeline can be looked at and bookings opened, but
// tiles don't drag or resize and empty slots don't start a new booking.
const TimelineReadOnly = createContext(false)
// The venue's time zone, for placing the bookings on its clock.
const TimelineZone = createContext('UTC')

function BookingCard({ booking, onClick, onLongPress, isDragging, resizePreviewMs, onResizeStart, spanRows = 1, enableUnconfirmedFlow = false, onConfirm, overCapacity = false, isOverlap = false, rowHeight, tileMode = 'compact', compactFontSize = 'sm', tableById, hourWidth = HOUR_WIDTH, startHour = START_HOUR }) {
  const readOnly = useContext(TimelineReadOnly)
  const tz = useContext(TimelineZone)
  const { attributes, listeners, setNodeRef, transform } = useDraggable({
    id:   booking.id,
    data: { booking },
    disabled: readOnly,
  })

  // ── Long-press: 5 s hold → open the stacked booking beneath ──
  const longPressTimer    = useRef(null)
  const longPressOrigin   = useRef({ x: 0, y: 0 })
  const longPressActivated = useRef(false)

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current)
      longPressTimer.current = null
    }
  }, [])

  // Pull dnd-kit's onPointerDown out so we can merge our handler with it
  const { onPointerDown: dndPointerDown, ...restListeners } = listeners ?? {}

  const handlePointerDown = useCallback((e) => {
    dndPointerDown?.(e)
    if (!onLongPress) return
    longPressOrigin.current   = { x: e.clientX, y: e.clientY }
    longPressActivated.current = false
    longPressTimer.current = setTimeout(() => {
      longPressActivated.current = true
      onLongPress(booking)
    }, 5000)
  }, [dndPointerDown, onLongPress, booking])

  const handlePointerMove = useCallback((e) => {
    if (!longPressTimer.current) return
    const dx = e.clientX - longPressOrigin.current.x
    const dy = e.clientY - longPressOrigin.current.y
    if (dx * dx + dy * dy > 64) cancelLongPress()  // cancel if finger drifts > 8 px
  }, [cancelLongPress])

  const x         = timeToX(booking.starts_at, hourWidth, startHour, tz)
  const endsAtIso = resizePreviewMs ? new Date(resizePreviewMs).toISOString() : booking.ends_at
  const w         = durationToWidth(booking.starts_at, endsAtIso, hourWidth)

  const style = {
    left:      x,
    width:     Math.max(w - 4, 40),
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    ...(spanRows > 1 ? { height: rowHeight * spanRows - 8, bottom: 'auto' } : {}),
    zIndex: isDragging ? 20 : spanRows > 1 ? 5 : (['cancelled','no_show','checked_out'].includes(booking.status) ? 0 : 1),
  }

  const showConfirmBtn = !readOnly && enableUnconfirmedFlow && booking.status === 'unconfirmed'
  const hasNotes = !!(booking.operator_notes || booking.guest_notes)

  // Table label string for extensive mode
  const tableDisplay = (() => {
    const ids = booking.member_table_ids?.length
      ? booking.member_table_ids
      : booking.table_id ? [booking.table_id] : []
    if (!ids.length) return null
    return ids.map(id => tableById?.get(id)?.label ?? '?').join(' + ')
  })()

  // ── Compact tile ──────────────────────────────────────────
  // Font/padding scales with compactFontSize setting
  const compactCfg = {
    sm: { covers: 'text-[11px]', name: 'text-[12px]', pl: 'pl-2',   gap: 'gap-1'   },
    md: { covers: 'text-[12px]', name: 'text-[13px]', pl: 'pl-2.5', gap: 'gap-1.5' },
    lg: { covers: 'text-[14px]', name: 'text-[15px]', pl: 'pl-3',   gap: 'gap-1.5' },
  }[compactFontSize] ?? { covers: 'text-[11px]', name: 'text-[12px]', pl: 'pl-2', gap: 'gap-1' }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...restListeners}
      {...attributes}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onClick={(e) => {
        e.stopPropagation()
        // If the 5-second long-press already fired, swallow this click
        if (longPressActivated.current) { longPressActivated.current = false; return }
        onClick(booking)
      }}
      className={cn('timeline-slot overflow-hidden', booking.status, isDragging && 'dragging', isOverlap && 'ring-2 ring-red-500 ring-inset')}
    >
      {isOverlap && (
        <span
          className="absolute top-0.5 right-0.5 text-[10px] leading-none pointer-events-none z-10"
          title="Double-booked — overlapping table assignment"
        >⛔</span>
      )}
      {booking.table_locked && (
        <Lock
          className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 text-amber-500 pointer-events-none z-10"
          title="Table locked — cascade displacement will not move this booking"
        />
      )}
      {tileMode === 'extensive' ? (
        /* ── Extensive layout: 3 info lines ─────────────────── */
        <div className="flex flex-col justify-center h-full pl-2 pr-[18px] py-1 gap-[3px] min-w-0">
          {/* Line 1: covers · name · overCapacity · notes icon · confirm btn */}
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[11px] font-bold tabular-nums shrink-0 opacity-80 leading-none">
              {booking.covers}
            </span>
            {overCapacity && <TriangleAlert className="w-2.5 h-2.5 text-orange-600 shrink-0" />}
            <span className="text-[12px] font-semibold truncate leading-none flex-1">
              {booking.guest_name}
            </span>
            <WalkInChip booking={booking} className="px-1 py-px text-[9px]" />
            {hasNotes && (
              <Info className="w-3 h-3 shrink-0 opacity-50" />
            )}
            {showConfirmBtn && (
              <button
                onClick={(e) => { e.stopPropagation(); onConfirm(booking.id) }}
                className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold leading-none touch-manipulation"
              >✓</button>
            )}
          </div>
          {/* Line 2: phone */}
          <div className="flex items-center gap-1 min-w-0">
            <Phone className="w-2.5 h-2.5 shrink-0 opacity-50" />
            <span className="text-[10px] opacity-70 truncate leading-none">
              {booking.guest_phone || '—'}
            </span>
          </div>
          {/* Line 3: table allocation */}
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[10px] font-medium opacity-50 shrink-0 leading-none">T</span>
            <span className="text-[10px] opacity-70 truncate leading-none font-medium">
              {tableDisplay || '—'}
            </span>
          </div>
        </div>
      ) : (
        /* ── Compact layout: single row ─────────────────────── */
        <div className={cn('flex items-center h-full pr-[18px] gap-1 min-w-0 py-[3px]', compactCfg.pl, compactCfg.gap)}>
          <span className={cn('font-bold tabular-nums shrink-0 opacity-70 leading-none', compactCfg.covers)}>
            {booking.covers}
          </span>
          {overCapacity && <TriangleAlert className="w-2.5 h-2.5 text-orange-600 shrink-0" />}
          <span className={cn('font-semibold truncate leading-none', compactCfg.name)}>
            {booking.guest_name}
          </span>
          <WalkInChip booking={booking} className="px-1 py-px text-[9px]" />
          {showConfirmBtn && (
            <button
              onClick={(e) => { e.stopPropagation(); onConfirm(booking.id) }}
              className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold leading-none touch-manipulation"
            >✓</button>
          )}
        </div>
      )}

      {/* Resize handle */}
      {!readOnly && (
        <div
          className="absolute right-[8px] top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/10"
          onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); onResizeStart(booking, e.clientX) }}
        />
      )}
    </div>
  )
}

// ── Droppable table row ───────────────────────────────────────
// comboSpanMap: Map<bookingId, Map<tableId, spanRows>>
//   spanRows > 1  → this row is the "primary" of a contiguous group; render tall card
//   spanRows === 0 → this row is "secondary" (covered by a spanning card above); skip
//   undefined     → normal single-table booking; render normally
//
// isUnallocated: if true this is the system Unallocated row — bookings can be
//   dragged OUT but not dropped INTO it (rejected in handleDragEnd).
function TableRow({ table, bookings, date, onBookingClick, onLongPress, activeId, onResizeStart, resizeBookingId, resizePreviewMs, comboSpanMap, isUnallocated = false, onCanvasClick, enableUnconfirmedFlow = false, onConfirm, nowX, overCapacityIds = new Set(), overlappingIds = null, rowHeight = ROW_HEIGHT, tileMode = 'compact', compactFontSize = 'sm', tableById, hourWidth = HOUR_WIDTH, startHour = START_HOUR, totalHours = TOTAL_HOURS }) {
  const readOnly = useContext(TimelineReadOnly)
  const { setNodeRef, isOver } = useDroppable({
    id:   `row-${table.id}`,
    data: { tableId: table.id, isUnallocated },
  })

  // If any booking in this row spawns a multi-row card, the canvas needs its own
  // stacking context (z-index) so it paints above the subsequent row dividers.
  const hasSpanningCard = bookings.some(b => {
    const si = comboSpanMap?.get(b.id)
    return si && (si.get(table.id) ?? 1) > 1
  })

  // For secondary combo rows (spanRows === 0), a spanning card rendered in
  // the primary row above visually covers part of this canvas. Grey strips
  // must be clipped to exclude ONLY that booking's time window — outside the
  // booking the row should show the same grey as every other row so time
  // columns remain visually consistent (no partial-column grey).
  //
  // Secondary row: this table is the lower leg of a spanning combo card rendered
  // by the primary row above.  pointer-events:none lets clicks/drags pass through
  // to the primary row's spanning card which visually covers this area.
  const isSecondaryRow = bookings.some(b => {
    const si = comboSpanMap?.get(b.id)
    return si && si.get(table.id) === 0
  })

  return (
    <div className="timeline-grid border-b last:border-b-0">
      {/* Table label — sticky left + z above spanning cards */}
      <div className={cn(
        'flex items-center justify-between px-2 border-r sticky left-0 z-[10] shrink-0',
        isUnallocated ? 'bg-orange-50' : 'bg-muted',
      )}>
        {isUnallocated ? (
          <span className="text-[10px] font-semibold text-orange-700 flex items-center gap-0.5 truncate">
            <TriangleAlert className="w-2.5 h-2.5 shrink-0" /> Unalloc.
          </span>
        ) : (
          <>
            <span className="text-xs font-semibold truncate">{table.label}</span>
            <span className="text-[10px] text-muted-foreground tabular-nums shrink-0 ml-1">
              {table.max_covers}
            </span>
          </>
        )}
      </div>

      {/* Booking canvas — overflow:visible so spanning cards can extend into adjacent rows */}
      <div
        ref={setNodeRef}
        className={cn(
          'relative transition-colors',
          isUnallocated
            ? 'bg-orange-50/40 border-b border-orange-200'
            : isOver ? 'bg-blue-50' : !readOnly && 'cursor-cell',
        )}
        style={{
          height: rowHeight,
          width:  totalHours * hourWidth,
          // Primary rows with spanning cards need a stacking context above row dividers
          ...(hasSpanningCard ? { zIndex: 3 } : {}),
          // Secondary rows pass clicks/drags through to the primary row's spanning card
          ...(isSecondaryRow ? { pointerEvents: 'none' } : {}),
        }}
        onClick={isUnallocated || !onCanvasClick ? undefined : (e) => onCanvasClick(e, table)}
      >
        {/* Hour grid lines */}
        {Array.from({ length: totalHours + 1 }, (_, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0 border-l border-border/40"
            style={{ left: i * hourWidth }}
          />
        ))}

        {/* Current-time vertical line — only in today's view */}
        {nowX != null && (
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-red-400 pointer-events-none"
            style={{ left: nowX, zIndex: 15 }}
          />
        )}

        {/* Bookings */}
        {bookings.map(b => {
          const spanInfo = comboSpanMap?.get(b.id)
          const spanRows = spanInfo ? (spanInfo.get(table.id) ?? 1) : 1
          // Skip secondary rows — the primary row above renders a tall spanning card
          if (spanRows === 0) return null
          return (
            <BookingCard
              key={b.id}
              booking={b}
              onClick={onBookingClick}
              onLongPress={onLongPress}
              isDragging={b.id === activeId}
              onResizeStart={onResizeStart}
              resizePreviewMs={b.id === resizeBookingId ? resizePreviewMs : null}
              spanRows={spanRows}
              enableUnconfirmedFlow={enableUnconfirmedFlow}
              onConfirm={onConfirm}
              overCapacity={overCapacityIds.has(b.id)}
              isOverlap={overlappingIds?.has(b.id) ?? false}
              rowHeight={rowHeight}
              tileMode={tileMode}
              compactFontSize={compactFontSize}
              tableById={tableById}
              hourWidth={hourWidth}
              startHour={startHour}
            />
          )
        })}
      </div>

    </div>
  )
}

// ── Timeline header (hour labels + optional now marker) ────────
function TimelineHeader({ nowX, nowLabel, hourWidth = HOUR_WIDTH, headerBgStrips = false, backgroundStyle = {}, showStartLine = false, sessionStartXs = [], startLineColour = '#630812', startHour = START_HOUR, totalHours = TOTAL_HOURS }) {
  // When headerBgStrips is on, apply the same closed-area shading to the header row.
  // bg-background class is always present; backgroundStyle.backgroundColor overrides it when strips are on.
  // The sticky label cell always keeps its own bg-background to mask scrolling content behind it.
  const outerStyle = headerBgStrips ? backgroundStyle : {}
  return (
    <div className="timeline-grid border-b sticky top-0 z-10 bg-background" style={outerStyle}>
      {/* Sticky label cell — z-[12] keeps it above spanning cards (z=5) and canvas stacking contexts (z=3) */}
      <div className="border-r sticky left-0 bg-background z-[12]" style={{ height: 40 }} />
      <div className="relative overflow-hidden" style={{ width: totalHours * hourWidth, height: 40 }}>
        {Array.from({ length: totalHours }, (_, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0 flex items-center border-l border-border/40"
            style={{ left: i * hourWidth, width: hourWidth }}
          >
            <span className="text-xs text-muted-foreground pl-1">
              {String(startHour + i).padStart(2, '0')}:00
            </span>
          </div>
        ))}

        {/* Session-start lines inside header — only drawn when headerBgStrips is on
            (otherwise the header's bg-background hides the lines from the wrapper below) */}
        {headerBgStrips && showStartLine && sessionStartXs.map((x, i) => (
          <div
            key={i}
            className="absolute inset-y-0 pointer-events-none"
            style={{ left: x, width: 3, backgroundColor: startLineColour, zIndex: 2 }}
          />
        ))}

        {/* Current-time marker: label at top, line down, dot at bottom */}
        {nowX != null && (
          <div
            className="absolute inset-y-0 flex flex-col items-center pointer-events-none z-20"
            style={{ left: nowX, transform: 'translateX(-50%)' }}
          >
            <span className="text-[10px] font-bold text-red-500 leading-none bg-background px-0.5 pt-0.5 shrink-0">
              {nowLabel}
            </span>
            <div className="flex-1 w-0.5 bg-red-400" />
            <div className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
          </div>
        )}
      </div>
    </div>
  )
}

// ── Main Timeline page ─────────────────────────────────────────
export default function Timeline() {
  const api         = useApi()
  const queryClient = useQueryClient()
  const { canManage } = usePermission('bookings')

  // View settings shared with AppShell sidebar (panelMode now lives in context)
  const tlSettings = useTimelineSettings()
  const { hideInactive, groupBySections, panelMode, refetchTrigger } = tlSettings
  const { timelineBg, greyColour, startLineColour, showStartLine, headerBgStrips } = useSettings()

  // date / setDate — kept in the shared context so the day picked survives
  // navigation between Timeline and Bookings pages (never saved: a load opens
  // on the venue's today, `date` below once the venues are in; BK2 R10)
  const setDate = tlSettings.setSelectedDate
  const [activeId,        setActiveId]      = useState(null)
  const [selected,        setSelected]      = useState(null)
  const [showNew,         setShowNew]       = useState(false)
  const [resizeState,     setResizeState]   = useState(null)  // { bookingId, startX, originalEndMs, originalStartMs }
  const [resizePreviewMs, setResizePreviewMs] = useState(null) // ms timestamp for live preview
  const [relocateError,  setRelocateError]  = useState(null)   // message | null
  const [drop,  setDrop]  = useState(null)  // while dragging: what letting go now saves (dropOf()); the tile shows it, the drop saves it
  const [edge,  setEdge]  = useState(0)     // while dragging: the way the grid scrolls sideways (sideScroll())
  const [moved, setMoved] = useState(null)  // the line after a drag: { text, undo: what undoMove() takes | null }
  const gridRef = useRef(null)              // the scrolling grid
  const dragRef = useRef(null)              // while dragging: { pressX, sideways }
  const [newBookingPrefill, setNewBookingPrefill] = useState(null) // { time, tableId } | null
  const [panelWidth,       setPanelWidth]       = useState(420)    // px — resizable when docked
  const [nowMs,            setNowMs]            = useState(() => Date.now())
  const isPanelResizing = useRef(false)
  // Set to true by the resize pointerup handler so the subsequent click event
  // on the booking card does not open the drawer after a resize drag.
  const wasResizingRef  = useRef(false)
  // Ref bridge for overlapPeerMap — avoids TDZ since the useMemo declaring it
  // lives ~600 lines below handleLongPress. Synced in render, read in handler.
  const overlapPeerMapRef = useRef(new Map())

  // Wrapper used as onBookingClick — swallows the first click that follows a resize.
  const handleBookingClick = useCallback((booking) => {
    if (wasResizingRef.current) { wasResizingRef.current = false; return }
    setSelected(booking)
  }, [])

  // Long-press (5 s hold) on a stacked booking → open the peer booking beneath.
  // Reads overlapPeerMapRef rather than the memo value directly to avoid TDZ
  // (the memo is declared hundreds of lines below this callback).
  const handleLongPress = useCallback((booking) => {
    const peer = overlapPeerMapRef.current.get(booking.id)
    if (peer) setSelected(peer)
  }, [])

  const onPanelResizeStart = useCallback((e) => {
    e.preventDefault()
    isPanelResizing.current = true
    document.body.style.cursor     = 'col-resize'
    document.body.style.userSelect = 'none'
    function onMove(ev) {
      if (!isPanelResizing.current) return
      const x = ev.touches ? ev.touches[0].clientX : ev.clientX
      setPanelWidth(Math.min(700, Math.max(280, window.innerWidth - x)))
    }
    function onUp() {
      isPanelResizing.current = false
      document.body.style.cursor     = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup',   onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend',  onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup',   onUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend',  onUp)
  }, [])

  // ── Current-time indicator ───────────────────────────────
  // Update every 30 seconds. Only shown when the selected date is today.
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  // Row height + column width derived from tile mode / wide-columns setting.
  // Declared early so nowX useMemo (below) can reference hourWidth/totalWidth
  // without hitting the Temporal Dead Zone.
  const { tileMode, compactFontSize, wideColumns, timelineStart, timelineEnd, manualMode } = tlSettings
  const startHour  = timelineStart ?? START_HOUR
  const endHour    = timelineEnd   ?? END_HOUR
  const totalHours = endHour - startHour
  const rowHeight  = tileMode === 'extensive'
    ? ROW_HEIGHT_MAP.extensive
    : (ROW_HEIGHT_MAP.compact[compactFontSize] ?? ROW_HEIGHT_MAP.compact.sm)
  // Column width: wide mode is 50% wider than the standard 80 px
  const hourWidth  = wideColumns ? 120 : HOUR_WIDTH
  const totalWidth = totalHours * hourWidth

  // ── Data fetching ────────────────────────────────────────
  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  // ?venue=&date= from a link (Pepper's open_page, lib/deepLink.js): set once,
  // a venue only when it is one of the tenant's.
  useDeepLink('/timeline', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) tlSettings.setVenueId(l.venue)
      if (l.date) setDate(l.date)
    },
  })

  // Computed venueId — AppShell venue selector writes to context; fall back to first venue
  const venueId = tlSettings.venueId ?? venues[0]?.id ?? null
  // The venue's clock (venueTime.js): today, now and every booking time.
  const tz = venues.find(v => v.id === venueId)?.timezone

  const today = venueToday(tz)
  // The day shown: the one picked, else the venue's today. The day's queries
  // wait for the venues, so nothing is fetched for the browser's day first.
  const date = tlSettings.selectedDate ?? today
  const nowX = useMemo(() => {
    if (date !== today) return null
    const x = (venueHours(new Date(nowMs), tz) - startHour) * hourWidth
    return x >= 0 && x <= totalWidth ? x : null
  }, [date, today, nowMs, startHour, hourWidth, totalWidth, tz])

  const nowLabel = useMemo(() => venueTime(new Date(nowMs), tz), [nowMs, tz])
  usePepperPage({ venueId, date })

  useRealtimeBookings(venueId)

  // Mouse: drag activates after 8px movement (immediate feel on desktop)
  // Touch: drag activates after 250ms hold (tap → click, hold → drag on mobile)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )

  const { data: tables = [] } = useQuery({
    queryKey: ['tables', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/tables`),
    enabled:  !!venueId,
  })

  // Fast id → table lookup used by BookingCard in extensive mode to show table labels
  const tableById = useMemo(() => {
    const m = new Map()
    for (const t of tables) m.set(t.id, t)
    return m
  }, [tables])

  const { data: bookingsRes = [], isLoading, refetch } = useQuery({
    queryKey: ['bookings', venueId, date],
    queryFn:  () => api.get(`/bookings?venue_id=${venueId}&date=${date}`),
    enabled:  !!venueId && venuesLoaded,
    refetchInterval: 60_000,
  })

  // B1a: Resolved sittings for the selected date — used for precise grey boundaries.
  // Applies Priority 1→2→3 resolution server-side; returns exact opens_at/closes_at
  // strings ('HH:MM:SS') unaffected by slot_duration_mins filtering.
  const { data: sittingsForDate } = useQuery({
    queryKey: ['sittings-for-date', venueId, date],
    queryFn:  () => api.get(`/venues/${venueId}/schedule/sittings-for-date?date=${date}`),
    enabled:  !!venueId && venuesLoaded,
  })

  // B1b: Slot overlay — used only to detect cap=0 slots (reason='unavailable').
  // The staff grid (BK2 R5): a cap-0 time is listed even when the venue hides
  // them from guests, and on past days and started times; no moves asked.
  const { data: slotsOverlay } = useQuery({
    queryKey: ['slots-overlay', venueId, date],
    queryFn:  () => api.get(`/bookings/slots?venue_id=${venueId}&date=${date}&covers=1&moves=false`),
    enabled:  !!venueId && venuesLoaded,
    staleTime: 0,
  })

  // Refresh triggered from the AppShell sidebar button
  useEffect(() => {
    if (refetchTrigger > 0) refetch()
  }, [refetchTrigger])

  // B2: Booking rules — check enable_unconfirmed_flow
  const { data: rulesData } = useQuery({
    queryKey: ['rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/rules`),
    enabled:  !!venueId,
  })
  const enableUnconfirmedFlow = rulesData?.enable_unconfirmed_flow ?? false

  // B1: Compute grey strips.
  //
  // Grey rules (exactly two):
  //   1. Hours outside sitting open→close times → grey
  //      Uses exact opens_at/closes_at from the resolved sittings endpoint,
  //      so slot_duration_mins has no effect on where grey starts/ends.
  //   2. Slot cap explicitly set to 0 (reason='unavailable') → grey
  //
  // Fully-booked slots (reason='full') are NOT greyed — they stay white.
  const unavailableStrips = useMemo(() => {
    const sittings = sittingsForDate?.sittings ?? null
    const slots    = slotsOverlay?.slots        ?? []

    // Not loaded yet — show nothing (avoid flash of full-grey before data arrives)
    if (sittings === null) return []

    // No sittings on this date → entire timeline grey
    if (sittings.length === 0) return [{ x: 0, width: totalWidth }]

    const strips = []

    // Rule 1: outside sitting hours
    const sorted = [...sittings].sort((a, b) => a.opens_at.localeCompare(b.opens_at))

    // Before first sitting
    const firstOpenX = sittingTimeToX(sorted[0].opens_at, hourWidth, startHour)
    if (firstOpenX > 0) strips.push({ x: 0, width: firstOpenX })

    // Gaps between sittings + after last sitting.
    // Use doors_close_time (if set) as the solid-grey boundary so the zone
    // between closes_at and doors_close_time gets diagonal stripes instead.
    for (let i = 0; i < sorted.length; i++) {
      const effectiveClose = sorted[i].doors_close_time ?? sorted[i].closes_at
      const closeX    = sittingTimeToX(effectiveClose, hourWidth, startHour)
      const nextOpenX = i < sorted.length - 1
        ? sittingTimeToX(sorted[i + 1].opens_at, hourWidth, startHour)
        : totalWidth   // grey from doors-close to right edge of canvas
      if (nextOpenX > closeX) {
        strips.push({ x: closeX, width: nextOpenX - closeX })
      }
    }

    // Rule 2: cap=0 slots within sittings
    if (slots.length >= 1) {
      // Compute minimum interval between slots; fallback to 15 min if only one slot exists
      let intervalMs = 15 * 60 * 1000
      for (let i = 1; i < slots.length; i++) {
        const gap = new Date(slots[i].slot_time) - new Date(slots[i - 1].slot_time)
        if (gap < intervalMs) intervalMs = gap
      }
      const intervalPx = (intervalMs / 3_600_000) * hourWidth
      for (const slot of slots) {
        if (slot.reason === 'unavailable') {
          strips.push({ x: timeToX(slot.slot_time, hourWidth, startHour, tz), width: intervalPx })
        }
      }
    }

    return strips
  }, [sittingsForDate, slotsOverlay, hourWidth, totalWidth, startHour, tz])

  // Diagonal-stripe zone: from sitting closes_at (last orders) to doors_close_time.
  // Uses doors_close_time as the solid-grey boundary in unavailableStrips so the
  // fully-grey area only starts after the venue physically closes.
  const doorsCloseStrips = useMemo(() => {
    const sittings = sittingsForDate?.sittings ?? []
    return sittings
      .filter(s => s.doors_close_time && s.doors_close_time > s.closes_at)
      .map(s => ({
        x:     sittingTimeToX(s.closes_at,       hourWidth, startHour),
        width: sittingTimeToX(s.doors_close_time, hourWidth, startHour) - sittingTimeToX(s.closes_at, hourWidth, startHour),
      }))
      .filter(s => s.width > 0)
  }, [sittingsForDate, hourWidth, startHour])

  // X positions of each sitting's opens_at — one line per sitting (e.g. lunch + dinner).
  const sessionStartXs = useMemo(() => {
    const sittings = sittingsForDate?.sittings ?? []
    return sittings.map(s => sittingTimeToX(s.opens_at, hourWidth, startHour))
  }, [sittingsForDate, hourWidth, startHour])

  // Build combined wrapper background style:
  //   Layer 1 (top)    — diagonal stripe for each doors-close zone
  //   Layer 2 (bottom) — solid grey linear-gradient for truly-closed columns
  // Layers are combined via CSS multiple-backgrounds (comma-separated image / position / size).
  // Wrapped in try/catch so any unexpected data shape falls back to plain backgroundColor.
  const backgroundStyle = useMemo(() => {
    try {
    const stripeCol = hexToRgba(greyColour, 0.38)

    // Solid grey gradient (all unavailable / outside-sitting strips)
    let greyGradient = null
    if (unavailableStrips.length) {
      const stops = []
      let prev = 0
      const sorted = [...unavailableStrips].sort((a, b) => a.x - b.x)
      for (const { x, width } of sorted) {
        const ax = x + LABEL_WIDTH
        const ae = ax + width
        if (ax > prev) stops.push(`transparent ${prev}px`, `transparent ${ax}px`)
        stops.push(`${stripeCol} ${ax}px`, `${stripeCol} ${ae}px`)
        prev = ae
      }
      stops.push(`transparent ${prev}px`)
      greyGradient = `linear-gradient(to right, ${stops.join(', ')})`
    }

    const images    = []
    const positions = []
    const sizes     = []
    const repeats   = []

    // Diagonal stripe layers (one per doors-close strip)
    const stripePattern = `repeating-linear-gradient(-45deg, ${timelineBg} 0px, ${timelineBg} 5px, ${stripeCol} 5px, ${stripeCol} 10px)`
    for (const { x, width } of doorsCloseStrips) {
      images.push(stripePattern)
      positions.push(`${x + LABEL_WIDTH}px 0`)
      sizes.push(`${width}px 100%`)
      repeats.push('no-repeat')
    }

    // Solid grey layer
    if (greyGradient) {
      images.push(greyGradient)
      positions.push('0 0')
      sizes.push('100% 100%')
      repeats.push('no-repeat')
    }

    return {
      backgroundColor: timelineBg,
      ...(images.length > 0 ? {
        backgroundImage:    images.join(', '),
        backgroundPosition: positions.join(', '),
        backgroundSize:     sizes.join(', '),
        backgroundRepeat:   repeats.join(', '),
      } : {}),
    }
    } catch (e) {
      // Defensive fallback — plain background colour, no strips
      return { backgroundColor: timelineBg }
    }
  }, [unavailableStrips, doorsCloseStrips, greyColour, timelineBg])

  // ── Resize handlers ───────────────────────────────────────
  const resizeMutation = useMutation({
    mutationFn: ({ bookingId, endsAt }) =>
      api.patch(`/bookings/${bookingId}/duration`, { ends_at: endsAt }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings', venueId, date] })
    },
  })

  function handleResizeStart(booking, clientX) {
    setResizeState({
      bookingId:       booking.id,
      startX:          clientX,
      originalEndMs:   new Date(booking.ends_at).getTime(),
      originalStartMs: new Date(booking.starts_at).getTime(),
    })
  }

  useEffect(() => {
    if (!resizeState) return
    function handleMove(e) {
      const deltaPx = e.clientX - resizeState.startX
      const deltaMs = (deltaPx / hourWidth) * 60 * 60 * 1000
      const rawMs   = resizeState.originalEndMs + deltaMs
      const minEnd  = resizeState.originalStartMs + 15 * 60 * 1000
      setResizePreviewMs(
        Math.round(Math.max(rawMs, minEnd) / (15 * 60 * 1000)) * (15 * 60 * 1000)
      )
    }
    function handleUp(e) {
      const deltaPx = e.clientX - resizeState.startX
      const deltaMs = (deltaPx / hourWidth) * 60 * 60 * 1000
      const rawMs   = resizeState.originalEndMs + deltaMs
      const minEnd  = resizeState.originalStartMs + 15 * 60 * 1000
      const snapped = Math.round(Math.max(rawMs, minEnd) / (15 * 60 * 1000)) * (15 * 60 * 1000)
      resizeMutation.mutate({
        bookingId: resizeState.bookingId,
        endsAt:    new Date(snapped).toISOString(),
      })
      // Flag so the click event that fires after pointerup does not open the drawer
      wasResizingRef.current = true
      setResizeState(null)
      setResizePreviewMs(null)
    }
    document.addEventListener('pointermove', handleMove)
    document.addEventListener('pointerup',   handleUp)
    return () => {
      document.removeEventListener('pointermove', handleMove)
      document.removeEventListener('pointerup',   handleUp)
    }
  }, [resizeState, hourWidth])

  // ── Drag handlers ─────────────────────────────────────────
  // The day's bookings, and the tables (the Unallocated table may have been made).
  function refreshMoves() {
    queryClient.invalidateQueries({ queryKey: ['bookings', venueId, date] })
    queryClient.invalidateQueries({ queryKey: ['tables', venueId] })
  }

  // Say what a drag (or its Undo) saved. `change` is what undoMove() takes, and
  // `others`, the bookings moved to make room as they are now. Each is read
  // again for its joined tables, which the save's answer hasn't; not from the
  // day's list, whose refetch a live update can cancel, leaving the old places.
  async function sayMoved(change, back = false) {
    setRelocateError(null)
    refreshMoves()
    const rows = back ? [change.before, ...change.displaced] : [change.after, ...change.others]
    const [booking, ...others] = await Promise.all(rows.map(b => api.get(`/bookings/${b.id}`).catch(() => b)))
    setMoved({
      text: movedWords({ booking, others, back }, tables, at => venueTime(at, tz)),
      // Someone moved whose old place isn't known (another day's booking): no Undo.
      undo: back || change.displaced.length < change.others.length ? null : change,
    })
  }
  // Refused: say why, and refresh so the Timeline shows what the server has.
  function sayRefused(text) {
    setMoved(null)
    setRelocateError(text)
    refreshMoves()
  }

  useEffect(() => {
    if (!moved) return
    const id = setTimeout(() => setMoved(null), MOVED_LINE_MS)
    return () => clearTimeout(id)
  }, [moved])
  useEffect(() => { setMoved(null) }, [venueId, date])

  // PATCH /move  — same-table time-only shift (lightweight, no conflict cascade)
  const moveMutation = useMutation({
    mutationFn: ({ drop: d }) =>
      // always the canonical table_id, not a secondary member
      api.patch(`/bookings/${d.booking.id}/move`, { table_id: d.booking.table_id, starts_at: d.startsAt }),
    onSuccess: (row, { drop: d }) => sayMoved({ before: d.booking, after: row, displaced: [], others: [] }),
    onError: err => sayRefused(err?.message ?? 'Could not move booking'),
  })

  // PATCH /relocate — cross-table drop (finds best allocation, cascades conflicts)
  const relocateMutation = useMutation({
    mutationFn: ({ drop: d, manual }) =>
      api.patch(`/bookings/${d.booking.id}/relocate`, {
        target_table_id: d.tableIds[0],
        starts_at:       d.startsAt,
        ...(manual ? { manual_mode: true } : {}),
      }),
    // `day`: the bookings before the move, for putting back whoever made room.
    onSuccess: (res, { drop: d, day }) => sayMoved({
      before: d.booking, after: res.moved, others: res.displaced,
      displaced: res.displaced.map(o => day.find(b => b.id === o.id)).filter(Boolean),
    }),
    onError: err => sayRefused(err?.message ?? 'Could not relocate booking'),
  })

  const undoMutation = useMutation({
    mutationFn: change => undoMove(api.patch, change),
    onSuccess: (_, change) => sayMoved(change, true),
    onError: err => sayRefused(`Could not put everything back as it was: ${err?.message ?? 'try again'}`),
  })

  // B2: Quick-confirm unconfirmed booking
  const confirmStatusMutation = useMutation({
    mutationFn: (bookingId) =>
      api.patch(`/bookings/${bookingId}/status`, { status: 'confirmed' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bookings', venueId, date] })
    },
  })

  function handleDragStart({ active, activatorEvent }) {
    dragRef.current = { pressX: (activatorEvent.touches?.[0] ?? activatorEvent).clientX, sideways: false }
    setActiveId(active.id)
    setDrop(dropOf({ booking: active.data.current.booking }))
  }

  // Also on drag over: the row under the tile is only known then.
  function handleDragMove({ active, over, delta }) {
    const { initial, translated } = active.rect.current
    if (!dragRef.current || !initial || !translated) return
    // The pointer's own travel; `delta` has what the grid scrolled on top.
    const travel = translated.left - initial.left
    const { mins, sideways } = dragMinutes({ travel, scrolled: delta.x - travel, sideways: dragRef.current.sideways, hourWidth })
    dragRef.current.sideways = sideways
    const next = dropOf({ booking: active.data.current.booking, row: over?.data.current ?? null, mins })
    setDrop(d => (sameDrop(d, next) ? d : next))
    const grid = gridRef.current.getBoundingClientRect()
    setEdge(sideScroll({ travel, x: dragRef.current.pressX + travel, left: grid.left + LABEL_WIDTH, right: grid.right }))
  }

  function endDrag() {
    dragRef.current = null
    setActiveId(null)
    setDrop(null)
    setEdge(0)
  }

  // The drop saves what the tile said, nothing worked out again.
  function handleDragEnd() {
    endDrag()
    if (!drop?.saves) return
    if (drop.newTable) relocateMutation.mutate({ drop, manual: manualMode, day: bookingsRes })
    else moveMutation.mutate({ drop })
  }

  // A steady sideways scroll while a tile is held at the edge: about 3 hours a second.
  useEffect(() => {
    if (!edge) return
    const id = setInterval(() => gridRef.current?.scrollBy(edge * 4, 0), 16)
    return () => clearInterval(id)
  }, [edge])

  // ── Click on empty canvas slot → open new booking at that time ─
  function handleCanvasClick(e, table) {
    if (!canManage) return
    const rect     = e.currentTarget.getBoundingClientRect()
    const x        = e.clientX - rect.left
    // Convert pixel offset → minutes since startHour, snapped to 15 min
    const rawMins  = (x / hourWidth) * 60 + startHour * 60
    // Clamp to valid timeline range so clicks at the edge never produce 24:xx or 28:xx
    const snapped  = Math.min(
      (endHour * 60) - 15,           // latest valid slot: endHour - 15 min
      Math.max(startHour * 60, Math.round(rawMins / 15) * 15)
    )
    const h        = Math.floor(snapped / 60)
    const m        = snapped % 60
    const timeStr  = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    setNewBookingPrefill({ time: timeStr, tableId: table.id })
    setShowNew(true)
  }

  // ── Group bookings by table ────────────────────────────────
  // Combination bookings appear on ALL member table rows (not just the primary)
  const bookingsByTable = useMemo(() => {
    const INACTIVE = new Set(['cancelled', 'no_show', 'checked_out'])
    const source = hideInactive ? bookingsRes.filter(b => !INACTIVE.has(b.status)) : bookingsRes
    const map = {}
    for (const b of source) {
      const tableIds = Array.isArray(b.member_table_ids) && b.member_table_ids.length > 0
        ? b.member_table_ids
        : [b.table_id]
      for (const tid of tableIds) {
        if (!map[tid]) map[tid] = []
        map[tid].push(b)
      }
    }
    return map
  }, [bookingsRes, hideInactive])

  // ── Group tables by section ────────────────────────────────
  // NOTE: must be computed BEFORE comboSpanMap (which depends on sections)
  // Unallocated table is excluded from sections — rendered separately at top.
  const sections = useMemo(() => {
    const map = {}
    for (const t of tables) {
      if (t.is_unallocated) continue
      const key = t.section_name ?? 'No section'
      if (!map[key]) map[key] = []
      map[key].push(t)
    }
    return Object.entries(map)
  }, [tables])

  // The single "Unallocated" system table for this venue (may not exist yet)
  const unallocatedTable = useMemo(
    () => tables.find(t => t.is_unallocated) ?? null,
    [tables],
  )

  // ── Combination span map ───────────────────────────────────
  // For each combination booking, determines which table row renders the card
  // and how tall it should be (spanRows), based on row adjacency in the timeline.
  //
  // Result: Map<bookingId, Map<tableId, spanRows>>
  //   spanRows  > 1  → primary row; render a card spanning this many rows
  //   spanRows === 0 → secondary row covered by the card above; render nothing
  //   not in map     → normal single-table booking
  const comboSpanMap = useMemo(() => {
    // Build the full ordered list of table IDs as they appear top-to-bottom
    const orderedIds = sections.flatMap(([, ts]) => ts.map(t => t.id))
    const rowIndex   = new Map(orderedIds.map((id, i) => [id, i]))
    const result     = new Map()

    for (const b of bookingsRes) {
      if (!Array.isArray(b.member_table_ids) || b.member_table_ids.length < 2) continue

      // Runs of member tables on neighbouring rows (a gap in the rows = a
      // separate tile); the phone timeline draws its boxes from the same rule.
      const runs = tableRuns(b.member_table_ids, rowIndex)
      if (runs.reduce((n, r) => n + r.ids.length, 0) < 2) continue

      // First table of each run → spanRows = run size; rest → 0 (hidden)
      const spanInfo = new Map()
      for (const r of runs) {
        spanInfo.set(r.ids[0], r.ids.length)
        for (let k = 1; k < r.ids.length; k++) spanInfo.set(r.ids[k], 0)
      }
      result.set(b.id, spanInfo)
    }
    return result
  }, [bookingsRes, sections])

  // Per-sitting booking stats for the top bar.
  // Maps each active booking to a sitting by checking if booking start time (HH:MM,
  // the venue's clock) falls within the sitting's opens_at–closes_at window.
  const sittingStats = useMemo(() => {
    const active = bookingsRes.filter(b =>
      !['cancelled', 'no_show', 'checked_out'].includes(b.status)
    )
    const totalCount  = active.length
    const totalCovers = active.reduce((s, b) => s + (b.covers ?? 0), 0)
    const sittings = sittingsForDate?.sittings ?? []
    const bySitting = sittings.map(sitting => {
      const label = sitting.name
        ?? `${sitting.opens_at.slice(0, 5)}–${sitting.closes_at.slice(0, 5)}`
      const sittingBookings = active.filter(b => {
        const hhmm = venueTime(b.starts_at, tz)
        return hhmm >= sitting.opens_at.slice(0, 5) && hhmm < sitting.closes_at.slice(0, 5)
      })
      return {
        label,
        count:  sittingBookings.length,
        covers: sittingBookings.reduce((s, b) => s + (b.covers ?? 0), 0),
      }
    })
    return { totalCount, totalCovers, bySitting }
  }, [bookingsRes, sittingsForDate, tz])

  // Set of booking IDs where covers exceeds the table/combination capacity
  const overCapacityIds = useMemo(() => {
    const ids = new Set()
    for (const b of bookingsRes) {
      const max = b.combination_max_covers ?? b.table_max_covers ?? null
      if (max !== null && b.covers > max) ids.add(b.id)
    }
    return ids
  }, [bookingsRes])

  // Detect bookings that share a table and have overlapping time windows.
  // These are highlighted with a stop sign on their tile.
  const { overlappingIds, overlapPeerMap } = useMemo(() => {
    const active = bookingsRes.filter(b =>
      !['cancelled', 'no_show', 'checked_out'].includes(b.status)
    )
    const ids     = new Set()
    const peerMap = new Map()  // bookingId → first overlapping peer booking
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i], b = active[j]
        const aTables = new Set(
          Array.isArray(a.member_table_ids) && a.member_table_ids.length
            ? a.member_table_ids : a.table_id ? [a.table_id] : []
        )
        const bTables = new Set(
          Array.isArray(b.member_table_ids) && b.member_table_ids.length
            ? b.member_table_ids : b.table_id ? [b.table_id] : []
        )
        const shared = [...aTables].some(t => bTables.has(t))
        if (!shared) continue
        const aStart = new Date(a.starts_at), aEnd = new Date(a.ends_at)
        const bStart = new Date(b.starts_at), bEnd = new Date(b.ends_at)
        if (aStart < bEnd && bStart < aEnd) {
          ids.add(a.id)
          ids.add(b.id)
          if (!peerMap.has(a.id)) peerMap.set(a.id, b)
          if (!peerMap.has(b.id)) peerMap.set(b.id, a)
        }
      }
    }
    return { overlappingIds: ids, overlapPeerMap: peerMap }
  }, [bookingsRes])
  overlapPeerMapRef.current = overlapPeerMap

  const activeBooking = useMemo(() =>
    bookingsRes.find(b => b.id === activeId), [bookingsRes, activeId])

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      {/* Toolbar — date navigation only; view controls are in AppShell sidebar.
          max-lg:notouch:pl-14 offsets content past AppShell's floating burger button,
          which only exists on non-touch screens below lg (touch devices get a burger rail). */}
      <div className="flex items-center px-4 max-lg:notouch:pl-14 h-14 border-b shrink-0 gap-2 bg-background">
        <button onClick={() => setDate(format(subDays(parseISO(date), 1), 'yyyy-MM-dd'))}
          className="p-1.5 rounded hover:bg-accent touch-manipulation"><ChevronLeft className="w-4 h-4" /></button>
        <div className="relative">
          <button className="px-3 py-1.5 text-sm font-medium rounded-lg hover:bg-accent touch-manipulation min-w-[220px] text-center">
            {date === today ? 'Today' : format(parseISO(date), 'EEEE d MMMM yyyy')}
          </button>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            onClick={openPicker}
            className="absolute inset-0 opacity-0 cursor-pointer w-full"
          />
        </div>
        <button onClick={() => setDate(format(addDays(parseISO(date), 1), 'yyyy-MM-dd'))}
          className="p-1.5 rounded hover:bg-accent touch-manipulation"><ChevronRight className="w-4 h-4" /></button>
        {date !== today && (
          <button onClick={() => setDate(today)}
            className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-accent touch-manipulation">Today</button>
        )}

        {/* Per-sitting stats — hidden on mobile */}
        <div className="hidden sm:flex items-center gap-3 ml-4 text-sm text-muted-foreground">
          <span>
            <span className="font-semibold text-foreground">{sittingStats.totalCount}</span>
            {' '}bk
            {' · '}
            <span className="font-semibold text-foreground">{sittingStats.totalCovers}</span>
            {' '}cov
          </span>
          {sittingStats.bySitting.filter(s => s.count > 0).map((s, i) => (
            <span key={i} className="text-xs border-l pl-3">
              <span className="font-medium text-foreground">{s.label}</span>
              {': '}
              {s.count} bk · {s.covers} cov
            </span>
          ))}
        </div>
      </div>

      {/* Body row — timeline + optional docked panel */}
      <div className="flex-1 flex min-h-0">

      {/* Left column: error banner + scrollable timeline */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 relative">

      {/* Relocate error banner */}
      {relocateError && (
        <div className="flex items-center gap-2 px-4 py-2 bg-destructive/10 border-b border-destructive/20 text-sm text-destructive shrink-0">
          <TriangleAlert className="w-4 h-4 shrink-0" />
          <span className="flex-1">{relocateError}</span>
          <button
            onClick={() => setRelocateError(null)}
            className="text-xs underline opacity-70 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* What the last drag saved, with Undo: over the grid, so no row moves under a finger */}
      {moved && !activeId && (
        <div role="status" data-testid="moved-line"
          className={cn('absolute bottom-6 left-4 z-30 flex items-center gap-1 rounded-lg border bg-background pl-4 pr-1 py-1 text-sm shadow-xl', panelMode ? 'right-4' : 'right-24')}>
          <p className="flex-1 min-w-0">{moved.text}</p>
          {moved.undo && (
            <button type="button" disabled={undoMutation.isPending} onClick={() => undoMutation.mutate(moved.undo)}
              className="min-w-[48px] min-h-[48px] px-4 rounded-lg font-semibold text-primary hover:bg-accent disabled:opacity-50 touch-manipulation">
              Undo
            </button>
          )}
          <button type="button" aria-label="Close" onClick={() => setMoved(null)}
            className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-lg text-muted-foreground hover:bg-accent touch-manipulation">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Timeline */}
      <div ref={gridRef} className="flex-1 overflow-auto">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            Loading…
          </div>
        ) : (
          <TimelineReadOnly.Provider value={!canManage}>
          <TimelineZone.Provider value={tz}>
          <DndContext
            sensors={sensors}
            autoScroll={DRAG_AUTO_SCROLL}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragOver={handleDragMove}
            onDragEnd={handleDragEnd}
            onDragCancel={endDrag}
          >
            <div className="relative" style={{ minWidth: 160 + totalWidth, ...backgroundStyle }}>
              {/* ── Session-start vertical lines ─────────────────────
                  One line per sitting at its opens_at time.
                  Renders behind booking cards (pointer-events:none, z=2).
                  Lines inside the header row are drawn by TimelineHeader
                  when headerBgStrips is on (header bg-background hides
                  these wrapper-level lines from the header area). */}
              {showStartLine && sessionStartXs.map((x, i) => (
                <div
                  key={i}
                  className="absolute inset-y-0 pointer-events-none"
                  style={{ left: LABEL_WIDTH + x, width: 3, backgroundColor: startLineColour, zIndex: 2 }}
                />
              ))}
              <TimelineHeader
                nowX={nowX}
                nowLabel={nowLabel}
                hourWidth={hourWidth}
                headerBgStrips={headerBgStrips}
                backgroundStyle={backgroundStyle}
                showStartLine={showStartLine}
                sessionStartXs={sessionStartXs}
                startLineColour={startLineColour}
                startHour={startHour}
                totalHours={totalHours}
              />

              {/* ── Unallocated row ─────────────────────────────────────
                  Shown only when the system has pushed bookings here because no
                  real table was available during a smart-relocate cascade.
                  Bookings can be DRAGGED OUT; dropping INTO this row is blocked. */}
              {unallocatedTable && (bookingsByTable[unallocatedTable.id]?.length ?? 0) > 0 && (
                <div>
                  <div className="px-3 py-1 bg-orange-50 border-b border-orange-200 sticky top-[40px] z-[9]">
                    <span className="text-[10px] font-semibold text-orange-700 uppercase tracking-wider flex items-center gap-1">
                      <TriangleAlert className="w-2.5 h-2.5" />
                      Unallocated — drag to reassign
                    </span>
                  </div>
                  <TableRow
                    table={unallocatedTable}
                    bookings={bookingsByTable[unallocatedTable.id] ?? []}
                    date={date}
                    onBookingClick={handleBookingClick}
                    onLongPress={handleLongPress}
                    activeId={activeId}
                    onResizeStart={handleResizeStart}
                    resizeBookingId={resizeState?.bookingId}
                    resizePreviewMs={resizePreviewMs}
                    comboSpanMap={comboSpanMap}
                    isUnallocated={true}
                    enableUnconfirmedFlow={enableUnconfirmedFlow}
                    onConfirm={confirmStatusMutation.mutate}
                    nowX={nowX}
                    overCapacityIds={overCapacityIds}
                    overlappingIds={overlappingIds}
                    rowHeight={rowHeight}
                    tileMode={tileMode}
                    compactFontSize={compactFontSize}
                    tableById={tableById}
                    hourWidth={hourWidth}
                    startHour={startHour}
                    totalHours={totalHours}
                  />
                </div>
              )}

              {groupBySections ? (
                /* ── Grouped: section header + rows ─────────────── */
                sections.map(([sectionName, sectionTables]) => (
                  <div key={sectionName}>
                    <div className="px-3 py-1 bg-muted/50 border-b sticky top-[40px] z-[9]">
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                        {sectionName}
                      </span>
                    </div>
                    {sectionTables.map(table => (
                      <TableRow
                        key={table.id}
                        table={table}
                        bookings={bookingsByTable[table.id] ?? []}
                        date={date}
                        onBookingClick={handleBookingClick}
                        onLongPress={handleLongPress}
                        activeId={activeId}
                        onResizeStart={handleResizeStart}
                        resizeBookingId={resizeState?.bookingId}
                        resizePreviewMs={resizePreviewMs}
                        comboSpanMap={comboSpanMap}
                        onCanvasClick={handleCanvasClick}
                        enableUnconfirmedFlow={enableUnconfirmedFlow}
                        onConfirm={confirmStatusMutation.mutate}
                        nowX={nowX}
                        overCapacityIds={overCapacityIds}
                        overlappingIds={overlappingIds}
                        rowHeight={rowHeight}
                        tileMode={tileMode}
                        compactFontSize={compactFontSize}
                        tableById={tableById}
                        hourWidth={hourWidth}
                        startHour={startHour}
                        totalHours={totalHours}
                      />
                    ))}
                  </div>
                ))
              ) : (
                /* ── Flat: all tables in sort order, no dividers ─── */
                sections.flatMap(([, ts]) => ts).map(table => (
                  <TableRow
                    key={table.id}
                    table={table}
                    bookings={bookingsByTable[table.id] ?? []}
                    date={date}
                    onBookingClick={handleBookingClick}
                    onLongPress={handleLongPress}
                    activeId={activeId}
                    onResizeStart={handleResizeStart}
                    resizeBookingId={resizeState?.bookingId}
                    resizePreviewMs={resizePreviewMs}
                    comboSpanMap={comboSpanMap}
                    onCanvasClick={handleCanvasClick}
                    enableUnconfirmedFlow={enableUnconfirmedFlow}
                    onConfirm={confirmStatusMutation.mutate}
                    nowX={nowX}
                    overCapacityIds={overCapacityIds}
                    overlappingIds={overlappingIds}
                    rowHeight={rowHeight}
                    tileMode={tileMode}
                    compactFontSize={compactFontSize}
                    tableById={tableById}
                    hourWidth={hourWidth}
                    startHour={startHour}
                    totalHours={totalHours}
                  />
                ))
              )}
            </div>

            {/* Drag overlay — ghost card while dragging (explicit z-index beats sticky headers).
                Kept inside the window here, not on the DndContext: there it also changed the
                drag's travel, so a tile cut off by the window's edge changed its time. */}
            <DragOverlay style={{ zIndex: 999 }} modifiers={[restrictToWindowEdges]}>
              {activeBooking && (
                <div className={cn('timeline-slot w-36 shadow-xl', activeBooking.status)}
                  style={{ height: rowHeight - 4 }}>
                  {/* What letting go saves: above the tile, clear of the finger, and out of
                      its box, which decides the row under it */}
                  {drop && (
                    <div data-testid="drag-says" className="absolute bottom-full -left-[3px] right-0 mb-0.5 rounded bg-foreground text-background px-1.5 py-1 text-xs font-semibold tabular-nums shadow-lg">
                      {dropWords(drop, tables, at => venueTime(at, tz))}
                    </div>
                  )}
                  {tileMode === 'extensive' ? (
                    <div className="flex flex-col justify-center h-full pl-2 pr-2 py-1 gap-[3px] min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-[11px] font-bold opacity-80 shrink-0">{activeBooking.covers}</span>
                        <span className="text-[12px] font-semibold truncate">{activeBooking.guest_name}</span>
                      </div>
                      <div className="flex items-center gap-1 min-w-0">
                        <Phone className="w-2.5 h-2.5 shrink-0 opacity-50" />
                        <span className="text-[10px] opacity-70 truncate">{activeBooking.guest_phone || '—'}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center h-full pl-2 pr-4 gap-1.5">
                      <span className="text-[11px] font-bold opacity-70 shrink-0">{activeBooking.covers}</span>
                      <span className="text-[12px] font-semibold truncate">{activeBooking.guest_name}</span>
                    </div>
                  )}
                </div>
              )}
            </DragOverlay>
          </DndContext>
          </TimelineZone.Provider>
          </TimelineReadOnly.Provider>
        )}
      </div>
      {/* end timeline scroll */}
      </div>

      {/* FAB — New booking, anchored to the timeline content column */}
      {canManage && <button
        onClick={() => setShowNew(true)}
        disabled={!venueId}
        className="absolute bottom-6 right-6 z-30 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-xl flex items-center justify-center disabled:opacity-50 touch-manipulation hover:bg-primary/90 transition-colors"
        title="New booking"
      >
        <Plus className="w-6 h-6" />
      </button>}

      {/* end left column */}

      {/* ── Right panel (docked) ─────────────────────────────
           Always present when panelMode=true so h-full works correctly.
           Shows a placeholder when no booking is selected, drawer when one is. */}
      {panelMode && (
        <>
        {/* Resize handle */}
        <div
          onMouseDown={onPanelResizeStart}
          onTouchStart={onPanelResizeStart}
          className="relative w-3 shrink-0 cursor-col-resize group touch-manipulation select-none"
        >
          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px bg-border group-hover:bg-primary/30 transition-colors" />
          <div className="absolute bottom-[20%] left-1/2 -translate-x-1/2 flex flex-col gap-[3px]">
            {[0,1,2,3,4].map(i => (
              <div key={i} className="w-1 h-1 rounded-full bg-muted-foreground/40 group-hover:bg-primary/60 transition-colors" />
            ))}
          </div>
        </div>
        <div className="shrink-0 flex flex-col overflow-hidden border-l" style={{ width: panelWidth }}>
          {selected ? (() => {
            const liveBooking = bookingsRes.find(b => b.id === selected.id) ?? selected
            return (
              <BookingDrawer
                key={liveBooking.id}
                booking={liveBooking}
                onClose={() => setSelected(null)}
                onUpdated={() => queryClient.invalidateQueries({ queryKey: ['bookings', venueId, date] })}
                inlineMode={true}
              />
            )
          })() : (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground gap-2">
              <p className="text-sm">Select a booking to view details</p>
            </div>
          )}
        </div>
        </>
      )}

      </div>
      {/* end body row */}

      {/* Overlay drawer — floating, only when panelMode is off */}
      {!panelMode && selected && (() => {
        const liveBooking = bookingsRes.find(b => b.id === selected.id) ?? selected
        return (
          <BookingDrawer
            key={liveBooking.id}
            booking={liveBooking}
            onClose={() => setSelected(null)}
            onUpdated={() => queryClient.invalidateQueries({ queryKey: ['bookings', venueId, date] })}
          />
        )
      })()}

      {/* New booking modal */}
      {showNew && (
        <NewBookingModal
          venueId={venueId}
          date={date}
          prefillTime={newBookingPrefill?.time ?? null}
          prefillTableId={newBookingPrefill?.tableId ?? null}
          openManual={!!newBookingPrefill}
          onClose={() => { setShowNew(false); setNewBookingPrefill(null) }}
          onCreated={(createdDate) => {
            setShowNew(false)
            setNewBookingPrefill(null)
            // Navigate the timeline to whatever date the booking was made on
            // (may differ from current date if the operator changed it in the modal)
            setDate(createdDate)
            queryClient.invalidateQueries({ queryKey: ['bookings', venueId, createdDate] })
          }}
        />
      )}
    </div>
  )
}
