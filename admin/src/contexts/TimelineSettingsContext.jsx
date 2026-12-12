// src/contexts/TimelineSettingsContext.jsx
//
// Shared state for Timeline view settings that live in the AppShell sidebar.
// venueId, hideInactive, groupBySections, panelMode are managed here so
// AppShell can render the controls and Timeline can read/react without prop drilling.
// Boolean view preferences are persisted to localStorage so they survive page reloads.
// selectedDate is kept while moving between the Timeline and Bookings pages, but
// never saved: it starts null on each load, and the pages read
// `selectedDate ?? venueToday(tz)` once the venues have loaded, so the app opens
// on the venue's today (never the browser's UTC date, never a stale day; BK2 R10).

import { createContext, useContext, useState, useCallback, useEffect } from 'react'

const TimelineSettingsCtx = createContext(null)

const TL_KEY = 'maca_timeline_prefs'

function loadPrefs() {
  try {
    const s = JSON.parse(localStorage.getItem(TL_KEY))
    return {
      hideInactive:    s?.hideInactive    ?? false,
      groupBySections: s?.groupBySections ?? true,
      panelMode:       s?.panelMode       ?? true,
      tileMode:        s?.tileMode        ?? 'compact',
      compactFontSize: s?.compactFontSize ?? 'sm',
      wideColumns:     s?.wideColumns     ?? false,
      timelineStart:   s?.timelineStart   ?? 9,
      timelineEnd:     s?.timelineEnd     ?? 24,
      manualMode:      s?.manualMode      ?? false,
    }
  } catch {
    return { hideInactive: false, groupBySections: true, panelMode: true, tileMode: 'compact', compactFontSize: 'sm', wideColumns: false, timelineStart: 9, timelineEnd: 24, manualMode: false }
  }
}

function savePrefs(prefs) {
  try { localStorage.setItem(TL_KEY, JSON.stringify(prefs)) } catch {}
}

export function TimelineSettingsProvider({ children }) {
  const prefs = loadPrefs()
  const [venueId,          setVenueId]          = useState(null)
  const [hideInactive,     setHideInactive]     = useState(prefs.hideInactive)
  const [groupBySections,  setGroupBySections]  = useState(prefs.groupBySections)
  const [panelMode,        setPanelMode]        = useState(prefs.panelMode)
  const [tileMode,         setTileMode]         = useState(prefs.tileMode)
  const [compactFontSize,  setCompactFontSize]  = useState(prefs.compactFontSize)
  const [selectedDate,     setSelectedDate]     = useState(null)   // null: the venue's today
  const [wideColumns,      setWideColumns]      = useState(prefs.wideColumns)
  const [timelineStart,    setTimelineStart]    = useState(prefs.timelineStart)
  const [timelineEnd,      setTimelineEnd]      = useState(prefs.timelineEnd)
  const [manualMode,       setManualMode]       = useState(prefs.manualMode)
  // Counter that Timeline watches to trigger a manual refetch
  const [refetchTrigger,   setRefetchTrigger]   = useState(0)

  const triggerRefetch = useCallback(() => setRefetchTrigger(n => n + 1), [])

  // Persist view prefs whenever they change
  useEffect(() => {
    savePrefs({ hideInactive, groupBySections, panelMode, tileMode, compactFontSize, wideColumns, timelineStart, timelineEnd, manualMode })
  }, [hideInactive, groupBySections, panelMode, tileMode, compactFontSize, wideColumns, timelineStart, timelineEnd, manualMode])

  return (
    <TimelineSettingsCtx.Provider value={{
      venueId,          setVenueId,
      hideInactive,     setHideInactive,
      groupBySections,  setGroupBySections,
      panelMode,        setPanelMode,
      tileMode,         setTileMode,
      compactFontSize,  setCompactFontSize,
      selectedDate,     setSelectedDate,
      wideColumns,      setWideColumns,
      timelineStart,    setTimelineStart,
      timelineEnd,      setTimelineEnd,
      manualMode,       setManualMode,
      refetchTrigger,   triggerRefetch,
    }}>
      {children}
    </TimelineSettingsCtx.Provider>
  )
}

export function useTimelineSettings() {
  return useContext(TimelineSettingsCtx)
}
