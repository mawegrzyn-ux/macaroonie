// src/pages/HSDashboard.jsx
//
// Customisable Health & Safety dashboard, and DashboardPage, the engine
// every dashboard runs on. Any number of named dashboards (shown as tabs)
// per venue, each holding any number of widgets behind one date navigator.
// Widgets are directly interactive in place (enter temps, tick tasks, log a
// check, edit the reconciliation grid) with no drill-down.
//
// Every dashboard can hold every widget (migration 152): the catalog,
// renderers and per-widget module checks live in
// components/dashboards/widgetTypes.jsx, the navigator in
// components/dashboards/nav.jsx. Each widget reuses the same component as
// its own page (Checklists, Food safety, Cash Recon, Rota), so there is
// only one implementation of each anywhere in the app.
//
// The page shell (tabs, edit mode, widget CRUD, row-spanning grid, full
// screen) is DashboardPage, driven by a config object. The H&S Dashboard is
// one config (below); Cash (CashDashboard.jsx), Rota (RotaDashboard.jsx)
// and the blank Dashboards page (Dashboards.jsx) are the others. A config
// only picks the API mount, title, which widget group Add a card lists
// first, and the navigator to show while a dashboard is empty.

import { Fragment, useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, ArrowRight, Check as Tick, EyeOff, LayoutGrid, Loader2, Maximize2, Minimize2, Pencil, Plus, SlidersHorizontal, Users,
} from 'lucide-react'
import { lastTried } from '@/hooks/lastTried'
import { useApi } from '@/lib/api'
import { inRole } from '@/components/InRole'
import { cn } from '@/lib/utils'
import { MIN_ROWS, MAX_ROWS, rowSpanFor, heightForRows, gridStyle } from '@/lib/dashboardGrid'
import { ChecklistHeaderAction, FREQUENCY_LABELS } from '@/components/checklists/shared'
import { LayoutCard, Steps, growingRows } from '@/components/dashboards/LayoutCard'
import { RoleVisibilityModal } from '@/components/dashboards/RoleVisibilityModal'
import { countCards, seenByWords } from '@/components/dashboards/dashboardWords'
import { HsSettingsButton, ClosedDayNotice } from '@/components/hs/HsSettings'
import {
  WIDGET_TYPES, WIDGET_TYPE_BY_KEY, WIDGET_GROUPS, canUseWidget, hasHsDayWidget, renderWidget, NoAccess,
} from '@/components/dashboards/widgetTypes'
import { useDashboardNav, navModeFor, DashboardNav } from '@/components/dashboards/nav'
import { useMe } from '@/components/staff/rota'
import { usePageVenue } from '@/components/layout/venue'
import { Ask, Btn, EmptyPage, ErrorNote, Field, Modal, PageHeader, Pick, Switch, Tabs, inputCls } from '@/components/kit'

// ── A dashboard's name ─────────────────────────────────────────

export function DashboardModal({ initial, onClose, onSave, isSaving, error }) {
  const [name, setName] = useState(initial?.name ?? '')
  const ready = name.trim() && name.trim() !== initial?.name
  return (
    <Modal title={initial ? 'Rename the dashboard' : 'New dashboard'} onClose={onClose} dirty={name !== (initial?.name ?? '')}
      footer={<>
        <Btn kind="main" busy={isSaving} disabled={!ready} onClick={() => onSave(name.trim())}>{initial ? 'Save the name' : 'Make the dashboard'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name">
        <input value={name} onChange={e => setName(e.target.value)} autoFocus maxLength={100} className={inputCls} placeholder="Kitchen"
          onKeyDown={e => { if (e.key === 'Enter' && ready && !isSaving) onSave(name.trim()) }} />
      </Field>
      <ErrorNote error={error} />
    </Modal>
  )
}

// ── Add a card ──────────────────────────────────────────────────

export function AddWidgetModal({ venueId, api, me, primaryGroup, onClose, onSave, isSaving, error }) {
  // Every kind of card, grouped, with the page's own group first. Kinds the
  // person can't see (no view on the card's module) aren't offered.
  const groups = [...WIDGET_GROUPS]
    .sort((a, b) => (b.key === primaryGroup) - (a.key === primaryGroup))
    .map(g => ({ ...g, types: WIDGET_TYPES.filter(t => t.group === g.key && canUseWidget(t, me)) }))
    .filter(g => g.types.length)
  const available = groups.flatMap(g => g.types)
  const hiddenCount = WIDGET_TYPES.length - available.length

  const [widgetType, setWidgetType] = useState('')   // nothing picked: Add it never adds one nobody chose
  const [templateId, setTemplateId] = useState('')
  const [titleOverride, setTitleOverride] = useState('')
  const meta = WIDGET_TYPE_BY_KEY[widgetType]
  const needsChecklist = !!meta?.needsChecklist

  const { data: templates = [] } = useQuery({
    queryKey: ['checklist-templates', venueId],
    queryFn: () => api.get(`/checklists/templates?venue_id=${venueId}`),
    enabled: !!venueId && available.some(w => w.needsChecklist),
  })

  const asksRef = useRef(null)
  useEffect(() => { asksRef.current?.scrollIntoView({ block: 'nearest' }) }, [widgetType])

  useEffect(() => {
    if (needsChecklist && !templateId && templates.length) setTemplateId(templates[0].id)
  }, [needsChecklist, templates, templateId])

  const ready = meta && (!needsChecklist || templateId)
  const save = () => onSave({
    widget_type: widgetType,
    checklist_template_id: needsChecklist ? templateId : null,
    title_override: titleOverride.trim() || null,
  })

  // What the picked kind asks for, right under it: at the foot of a long list nobody saw it.
  const asks = meta && (
    <div ref={asksRef} className="sm:col-span-2 rounded-lg bg-muted px-3 py-3 space-y-3" data-testid="dash-card-asks">
      {needsChecklist && (
        <Field label="Which checklist">
          {templates.length ? <Pick value={templateId} onChange={setTemplateId} className="w-full" options={templates.map(t => ({ value: t.id, label: t.name }))} />
            : <p className="text-sm">This venue has no checklists yet. Make one on the Checklists page first.</p>}
        </Field>
      )}
      <Field label="A name of your own" hint="Empty: the one shown in grey.">
        <input value={titleOverride} onChange={e => setTitleOverride(e.target.value)} maxLength={200} className={inputCls}
          placeholder={needsChecklist ? (templates.find(t => t.id === templateId)?.name ?? '') : meta.defaultTitle} />
      </Field>
    </div>
  )

  return (
    <Modal title="Add a card" onClose={onClose} dirty={false} wide
      footer={<>
        {error && <div className="basis-full"><ErrorNote error={error} /></div>}
        <Btn kind="main" busy={isSaving} disabled={!ready} onClick={save} data-testid="dash-card-add">Add it</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {!meta && available.length > 0 && <span className="text-sm text-muted-foreground">Pick a card first.</span>}
      </>}>
      {!available.length && <p className="text-sm">Your role doesn&apos;t open any of the areas cards show.</p>}
      {groups.map(g => (
        <Field key={g.key} group label={g.label}>
          <div className="grid sm:grid-cols-2 gap-2 grid-flow-dense">
            {g.types.map(({ key, label, icon: Icon }) => (
              <Fragment key={key}>
                {/* kit-ok: a tile that picks one kind of card */}
                <button type="button" onClick={() => setWidgetType(key)} aria-pressed={widgetType === key}
                  className={cn('flex items-center gap-2.5 border rounded-lg px-3 min-h-[48px] text-sm font-medium text-left touch-manipulation',
                    widgetType === key ? 'bg-foreground text-background border-foreground' : 'bg-background hover:border-foreground/40')}>
                  <Icon className="w-4 h-4 shrink-0" /> {label}
                </button>
                {widgetType === key && asks}
              </Fragment>
            ))}
          </div>
        </Field>
      ))}
      {available.length > 0 && hiddenCount > 0 && (
        <p className="text-sm text-muted-foreground">{hiddenCount} more {hiddenCount === 1 ? 'needs an area' : 'need areas'} your role doesn&apos;t open.</p>
      )}
    </Modal>
  )
}

// ── One card ─────────────────────────────────────────────────────

function WidgetCard({
  widget, venueId, ctx, editing, columnCount, me,
  onRemove, onMoveUp, onMoveDown, isFirst, isLast,
  onResizeWidth, onResizeRows, onSetting, onRename, isRenaming, isNew, isRemoving, removeError, onKeep, isSaving, saveError,
}) {
  const isChecklist = widget.widget_type === 'checklist'
  const meta  = WIDGET_TYPE_BY_KEY[widget.widget_type] ?? { label: widget.widget_type, icon: LayoutGrid, defaultTitle: widget.widget_type }
  // A dashboard can hold any widget, so someone may see a dashboard with a
  // widget from an area they can't open: show a note instead of its body.
  const allowed = !!me && canUseWidget(meta, me)
  const defaultTitle = isChecklist ? widget.checklist_name : meta.defaultTitle
  const title = widget.title_override || defaultTitle
  const template = isChecklist
    ? { id: widget.checklist_template_id, name: widget.checklist_name, frequency: widget.checklist_frequency }
    : null

  // Handed up by ChecklistRunPanel (via its hideHeader mode) so Tick all
  // can live in this card's own title bar (ChecklistHeaderAction).
  const [checklistState, setChecklistState] = useState(null)
  const [optionsOpen, setOptionsOpen] = useState(false)

  const colSpan  = Math.min(widget.col_span ?? 1, columnCount)
  const rows     = rowSpanFor(widget.height_px ?? 480)

  // What this kind of card can show or leave out (meta.options), kept in
  // hs_dashboard_widgets.settings. In a window: a narrow card has no room for
  // the words. The whole object is saved, so one switch at a time.
  const settings = meta.options?.length > 0 && <>
    <Btn onClick={() => setOptionsOpen(true)} data-testid="dash-card-options"><SlidersHorizontal className="w-4 h-4" /> What it shows</Btn>
    {optionsOpen && (
      <Modal title={'What ' + title + ' shows'} onClose={() => setOptionsOpen(false)} dirty={false}
        footer={<Btn kind="main" onClick={() => setOptionsOpen(false)}>Done</Btn>}>
        {meta.options.map(opt => (
          <div key={opt.key} className="flex items-center gap-3">
            <span className="flex-1 min-w-0 text-sm"><span className="font-medium">{opt.label}</span>{opt.hint && <span className="block text-muted-foreground">{opt.hint}</span>}</span>
            <Switch words checked={!!widget.settings?.[opt.key]} label={opt.label} disabled={isSaving} onChange={v => onSetting(opt.key, v)} />
          </div>
        ))}
        <ErrorNote error={saveError} />
      </Modal>
    )}
  </>

  return (
    <LayoutCard type={widget.widget_type} style={{ gridColumn: `span ${colSpan}`, gridRow: `span ${rows}` }} flush={meta.flush}
      title={title} says={isChecklist ? FREQUENCY_LABELS[widget.checklist_frequency] : null} defaultTitle={defaultTitle} isCustom={!!widget.title_override}
      editing={editing} from="this dashboard" isFirst={isFirst} isLast={isLast} colSpan={colSpan} columns={columnCount} rows={rows} isRenaming={isRenaming}
      isNew={isNew} isRemoving={isRemoving} removeError={removeError} onKeep={onKeep}
      onRename={onRename} onRemove={onRemove} onMoveUp={onMoveUp} onMoveDown={onMoveDown} onResizeWidth={onResizeWidth} onResizeRows={onResizeRows}
      actions={allowed && <>
        {meta.HeaderValue && <meta.HeaderValue widget={widget} venueId={venueId} ctx={ctx} />}
        {isChecklist && <ChecklistHeaderAction state={checklistState} />}
      </>}
      settings={settings}>
      {!me ? null
        : allowed ? renderWidget({ widget, venueId, ctx, template, onChecklistState: setChecklistState, editing, onSetting })
        : <NoAccess meta={meta} />}
    </LayoutCard>
  )
}

// ── H&S config ───────────────────────────────────────────────

export const HS_DASHBOARD_CONFIG = {
  apiBase:      '/hs-dashboards',
  keyPrefix:    'hs',
  // Module whose Manage permission lets someone change the layout.
  moduleKey:    'hs_dashboard',
  title:        'H&S dashboard',
  says:         'Checks and checklists on one screen.',
  icon:         LayoutGrid,
  primaryGroup: 'hs',
  defaultNav:   'day',
  // Optional per-config extra in the page header.
  HeaderExtra: HsSettingsButton,
  emptyText:   'A dashboard puts the checks you do on one screen: temperatures, checklists and the action log. Make one for the kitchen, one for the bar.',
}

export default inRole('hs_dashboard', HS_DASHBOARD_CONFIG.title, () => <DashboardPage config={HS_DASHBOARD_CONFIG} />)

// ── Generic dashboard page ─────────────────────────────────────

export function DashboardPage({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const containerRef = useRef(null)
  const { apiBase, keyPrefix } = config
  const nav = useDashboardNav()
  const { data: me } = useMe()

  const [activeDashboardId, setActiveDashboardId] = useState('')
  const [editingOn, setEditing] = useState(false)
  // Changing the layout (tabs, widgets, sizes, options) needs Manage on the
  // dashboard's module; View can open and use the dashboards. The API
  // refuses layout changes without Manage too (routes/hsDashboards.js).
  const canEditLayout = !!me?.is_platform_admin || me?.permissions?.[config.moduleKey] === 'manage'
  const editing = canEditLayout && editingOn
  const [dashModal, setDashModal] = useState(null) // 'new' | dashboard row | null
  // Who can see a dashboard (migration 229): the roles window for this row.
  const [rolesFor, setRolesFor] = useState(null)
  const [confirmDeleteDash, setConfirmDeleteDash] = useState(false)
  const [addWidgetOpen, setAddWidgetOpen] = useState(false)
  const [newId, setNewId] = useState(null) // the card just added: the page goes to it
  // Full screen: the real Fullscreen API where the browser offers it
  // (webkit-prefixed on iPad Safari), otherwise a "pseudo" full screen that
  // pins the dashboard over the whole app (fixed, above the rail).
  // An iPad home-screen app has no Fullscreen API at all, and there the
  // pseudo mode is effectively full screen anyway since there's no browser
  // chrome to hide.
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false)
  const isFullscreen = nativeFullscreen || pseudoFullscreen

  useEffect(() => {
    function handler() {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement
      setNativeFullscreen(!!fsEl && fsEl === containerRef.current)
    }
    document.addEventListener('fullscreenchange', handler)
    document.addEventListener('webkitfullscreenchange', handler)
    return () => {
      document.removeEventListener('fullscreenchange', handler)
      document.removeEventListener('webkitfullscreenchange', handler)
    }
  }, [])
  function toggleFullscreen() {
    if (pseudoFullscreen) { setPseudoFullscreen(false); return }
    if (nativeFullscreen) {
      (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
      return
    }
    const el = containerRef.current
    const request = el?.requestFullscreen ?? el?.webkitRequestFullscreen
    if (!request) { setPseudoFullscreen(true); return }
    try {
      const result = request.call(el)
      if (result && typeof result.catch === 'function') result.catch(() => setPseudoFullscreen(true))
    } catch {
      setPseudoFullscreen(true)
    }
  }


  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
  })

  // The dashboard open is the venue's own: another venue opens its first.
  const [venueId] = usePageVenue(venues, { onPick: () => setActiveDashboardId('') })

  // Editing the layout lists every dashboard (all=1), also those hidden from
  // the editor's own role; otherwise the ones their role sees.
  const { data: dashboards = [], isFetched, isFetching, error } = useQuery({
    queryKey: [`${keyPrefix}-dashboards`, venueId, editing ? 'all' : 'mine'],
    queryFn: () => api.get(`${apiBase}/dashboards?venue_id=${venueId}${editing ? '&all=1' : ''}`),
    enabled: !!venueId,
    // Keep the tabs while switching edit mode (same venue), so the open
    // dashboard stays open.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey?.[1] === venueId ? prev : undefined),
  })
  const { data: allRoles = [] } = useQuery({
    queryKey: ['access-roles'],
    queryFn: () => api.get('/access/roles'),
    enabled: editing,
  })
  const roles = allRoles.filter(r => r.is_active !== false)
  const myRoleId = me?.effective_role?.id ?? null

  // The first one, when none is open or the open one has gone. Not while the
  // list is being read again: after Done it is an older copy for a moment, and
  // a dashboard just made isn't in it.
  useEffect(() => {
    if (activeDashboardId && isFetching) return
    if (!dashboards.some(d => d.id === activeDashboardId)) {
      setActiveDashboardId(dashboards[0]?.id ?? '')
    }
  }, [dashboards, activeDashboardId, isFetching])

  const { data: widgets = [], isFetched: cardsRead, error: cardsError } = useQuery({
    queryKey: [`${keyPrefix}-dashboard-widgets`, activeDashboardId],
    queryFn: () => api.get(`${apiBase}/dashboards/${activeDashboardId}/widgets`),
    enabled: !!activeDashboardId,
  })

  const invalidateDashboards = () => qc.invalidateQueries({ queryKey: [`${keyPrefix}-dashboards`, venueId] })
  const invalidateWidgets    = () => qc.invalidateQueries({ queryKey: [`${keyPrefix}-dashboard-widgets`, activeDashboardId] })

  const createDashboard = useMutation({
    mutationFn: name => api.post(`${apiBase}/dashboards`, { venue_id: venueId, name }),
    // Opened once it is in the list: one that isn't sends the page back to the first.
    onSuccess: async row => { setDashModal(null); await invalidateDashboards(); setActiveDashboardId(row.id) },
  })
  const patchDashboard = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`${apiBase}/dashboards/${id}`, body),
    onSuccess: () => { setDashModal(null); setRolesFor(null); return invalidateDashboards() },
  })
  const deleteDashboard = useMutation({
    mutationFn: id => api.delete(`${apiBase}/dashboards/${id}`),
    onSuccess: async () => { await invalidateDashboards(); setConfirmDeleteDash(false) },
  })
  const reorderDashboards = useMutation({
    mutationFn: ids => api.put(`${apiBase}/dashboards/reorder`, { venue_id: venueId, ids }),
    onSuccess: invalidateDashboards,
  })

  const createWidget = useMutation({
    mutationFn: body => api.post(`${apiBase}/dashboards/${activeDashboardId}/widgets`, body),
    onSuccess: row => { setAddWidgetOpen(false); setNewId(row.id); return invalidateWidgets() },
  })
  const removeWidget = useMutation({
    mutationFn: id => api.delete(`${apiBase}/dashboards/${activeDashboardId}/widgets/${id}`),
    onSuccess: invalidateWidgets,
  })
  const reorderWidgets = useMutation({
    mutationFn: ids => api.put(`${apiBase}/dashboards/${activeDashboardId}/widgets/reorder`, { ids }),
    onSuccess: invalidateWidgets,
  })
  const patchWidget = useMutation({
    mutationFn: ({ id, ...body }) => api.patch(`${apiBase}/dashboards/${activeDashboardId}/widgets/${id}`, body),
    onSuccess: invalidateWidgets,
  })

  function moveWidget(idx, dir) {
    const next = [...widgets]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return
    ;[next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    reorderWidgets.mutate(next.map(w => w.id))
  }

  function moveDashboard(dir) {
    const idx = dashboards.findIndex(d => d.id === activeDashboardId)
    const next = [...dashboards]
    const swapIdx = idx + dir
    if (idx < 0 || swapIdx < 0 || swapIdx >= next.length) return
    ;[next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    reorderDashboards.mutate(next.map(d => d.id))
  }

  const activeDashboard = dashboards.find(d => d.id === activeDashboardId) ?? null
  const activeIdx = dashboards.findIndex(d => d.id === activeDashboardId)
  const columnCount = activeDashboard?.column_count ?? 4

  function setColumnCount(delta) {
    if (!activeDashboard) return
    const next = Math.min(6, Math.max(1, columnCount + delta))
    if (next === columnCount) return
    patchDashboard.mutate({ id: activeDashboard.id, column_count: next })
  }

  function resizeWidget(widget, field, value) {
    patchWidget.mutate({ id: widget.id, [field]: value })
  }

  // The last thing tried, when it failed. The windows and the questions say their own.
  const last = lastTried(reorderDashboards, reorderWidgets, patchWidget, patchDashboard, createDashboard, deleteDashboard, createWidget, removeWidget)
  const problem = [reorderDashboards, reorderWidgets, patchWidget].includes(last) || (last === patchDashboard && !rolesFor && !dashModal) ? last.error : null
  // Editing marks the dashboards some roles don't see.
  const tabs = dashboards.map(d => ({ key: d.id, label: d.name, icon: editing && d.hidden_role_ids?.length ? EyeOff : undefined }))
  const notMine = !!myRoleId && !!activeDashboard?.hidden_role_ids?.includes(myRoleId)
  const openDashboard = id => { setActiveDashboardId(id); setConfirmDeleteDash(false) }
  // One filled button: Done, or adding the first card.
  const empty = cardsRead && widgets.length === 0
  const addCard = <Btn kind={empty ? 'main' : 'plain'} onClick={() => { createWidget.reset(); setAddWidgetOpen(true) }} data-testid="dash-add-card"><Plus className="w-4 h-4" /> Add a card</Btn>
  const newDashboard = kind => <Btn kind={kind} onClick={() => { createDashboard.reset(); setDashModal('new') }} data-testid="dash-new"><Plus className="w-4 h-4" /> New dashboard</Btn>

  return (
    <div ref={containerRef}
      className={cn('flex flex-col overflow-hidden bg-page',
        pseudoFullscreen ? 'fixed inset-0 z-50' : nativeFullscreen ? 'w-screen h-screen' : 'h-full w-full')}>
      <PageHeader title={config.title} says={editing ? 'Each change is kept as you make it.' : config.says}>
        {!editing && config.HeaderExtra && <config.HeaderExtra venueId={venueId || null} />}
        <Btn onClick={toggleFullscreen}>{isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}{isFullscreen ? 'Leave full screen' : 'Full screen'}</Btn>
        {canEditLayout && dashboards.length > 0 && (editing
          ? <Btn kind={empty ? 'plain' : 'main'} onClick={() => { setEditing(false); setNewId(null) }} data-testid="dash-edit-done"><Tick className="w-4 h-4" /> Done</Btn>
          : <Btn onClick={() => setEditing(true)} data-testid="dash-edit"><Pencil className="w-4 h-4" /> Change the layout</Btn>)}
      </PageHeader>

      {dashboards.length > 0 && (
        <div className="px-4 sm:px-6 pb-3 shrink-0 flex flex-wrap items-center gap-3">
          <DashboardNav nav={nav} mode={navModeFor(widgets, WIDGET_TYPE_BY_KEY, config.defaultNav)} />
          {(tabs.length > 1 || editing) && <Tabs value={activeDashboardId} tabs={tabs} onChange={openDashboard} label="Dashboards" testid="dash-tabs" />}
          {editing && newDashboard('plain')}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10 space-y-4">
        <ErrorNote error={error || cardsError || problem} />
        {venueId && !error && !cardsError && (!isFetched || (activeDashboard && !cardsRead)) && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        {/* Any dashboard with an H&S check on it: say when the venue is closed
            that day and H&S follows opening days (hs_settings). */}
        {venueId && hasHsDayWidget(widgets) && <ClosedDayNotice venueId={venueId} date={nav.date} />}

        {editing && activeDashboard && (
          <section className="rounded-xl bg-muted px-4 py-3 space-y-2" data-testid="dash-editing">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-base font-extrabold mr-auto">{activeDashboard.name}</h2>
              <Steps label="Columns" value={columnCount} less="Fewer columns" more="More columns" atLeast={columnCount <= 1} atMost={columnCount >= 6}
                onLess={() => setColumnCount(-1)} onMore={() => setColumnCount(1)} />
              {addCard}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn onClick={() => { patchDashboard.reset(); setDashModal(activeDashboard) }}><Pencil className="w-4 h-4" /> Rename</Btn>
              <Btn onClick={() => { patchDashboard.reset(); setRolesFor(activeDashboard) }} data-testid="dash-roles"><Users className="w-4 h-4" /> Seen by: {seenByWords(activeDashboard.hidden_role_ids, roles)}</Btn>
              {dashboards.length > 1 && <>
                <Btn onClick={() => moveDashboard(-1)} disabled={activeIdx <= 0}><ArrowLeft className="w-4 h-4" /> Earlier</Btn>
                <Btn onClick={() => moveDashboard(1)} disabled={activeIdx < 0 || activeIdx >= dashboards.length - 1}>Later <ArrowRight className="w-4 h-4" /></Btn>
              </>}
              {!confirmDeleteDash && <Btn kind="quiet" onClick={() => { deleteDashboard.reset(); setConfirmDeleteDash(true) }}>Delete this dashboard</Btn>}
            </div>
            {notMine && <p className="text-sm text-amber-800">Your own role doesn&apos;t see this one: it is here because you are changing the layout.</p>}
            {confirmDeleteDash && (
              <Ask title={'Delete ' + activeDashboard.name + '?'} text={'It goes for everyone, with ' + countCards(widgets.length) + ' on it. What the cards show is kept.'} yes="Yes, delete it" no="Keep it"
                busy={deleteDashboard.isPending} error={deleteDashboard.error} onYes={() => deleteDashboard.mutate(activeDashboard.id)} onNo={() => setConfirmDeleteDash(false)} testid="dash-delete-ask" />
            )}
          </section>
        )}

        {venueId && isFetched && !error && dashboards.length === 0 && (
          <EmptyPage icon={config.icon} title="No dashboards yet" text={canEditLayout ? config.emptyText : 'Someone with Manage on this page can make one.'}>
            {canEditLayout && newDashboard('main')}
          </EmptyPage>
        )}
        {activeDashboard && cardsRead && !cardsError && widgets.length === 0 && (
          <EmptyPage icon={config.icon} title={'Nothing on ' + activeDashboard.name + ' yet'} text={canEditLayout ? 'Add a card for each thing you want to see here.' : 'Someone with Manage on this page can add cards to it.'}>
            {canEditLayout && !editing && addCard}
          </EmptyPage>
        )}
        {/* Always exactly column_count columns, shrinking to fit the screen, so
            the layout somebody built (two half-width cards side by side) is kept
            on a narrower tablet. Rows are a fixed unit (lib/dashboardGrid.js) and
            a card spans as many as its height needs, with dense packing so
            shorter cards fill in beside a tall one. */}
        {widgets.length > 0 && (
          <div style={{ ...gridStyle(columnCount), ...(editing && growingRows) }}>
            {widgets.map((w, idx) => (
              <WidgetCard
                key={w.id}
                widget={w}
                venueId={venueId}
                ctx={nav.ctx}
                editing={editing}
                columnCount={columnCount}
                me={me}
                isFirst={idx === 0}
                isLast={idx === widgets.length - 1}
                onMoveUp={() => moveWidget(idx, -1)}
                onMoveDown={() => moveWidget(idx, 1)}
                onRemove={() => removeWidget.mutate(w.id)}
                isNew={w.id === newId}
                isRemoving={removeWidget.isPending && removeWidget.variables === w.id}
                removeError={removeWidget.variables === w.id ? removeWidget.error : null}
                onKeep={removeWidget.reset}
                isSaving={patchWidget.isPending}
                saveError={patchWidget.variables?.id === w.id ? patchWidget.error : null}
                onResizeWidth={delta => resizeWidget(w, 'col_span', Math.min(columnCount, Math.max(1, (w.col_span ?? 1) + delta)))}
                onResizeRows={rows => resizeWidget(w, 'height_px', heightForRows(Math.min(MAX_ROWS, Math.max(MIN_ROWS, rows))))}
                onSetting={(key, value) => patchWidget.mutate({ id: w.id, settings: { ...(w.settings ?? {}), [key]: value } })}
                onRename={title_override => patchWidget.mutate({ id: w.id, title_override })}
                isRenaming={patchWidget.isPending && patchWidget.variables?.id === w.id && 'title_override' in (patchWidget.variables ?? {})}
              />
            ))}
          </div>
        )}
      </div>

      {rolesFor && (
        <RoleVisibilityModal
          title={'Who can see ' + rolesFor.name}
          note="People who can change the layout still see every dashboard while they do. A card also needs its own area: hiding the dashboard doesn't take that away."
          hiddenRoleIds={rolesFor.hidden_role_ids}
          roles={roles}
          error={patchDashboard.error}
          onClose={() => setRolesFor(null)}
          onSave={hidden_role_ids => patchDashboard.mutate({ id: rolesFor.id, hidden_role_ids })}
          isSaving={patchDashboard.isPending}
        />
      )}

      {dashModal && (
        <DashboardModal
          initial={dashModal === 'new' ? null : dashModal}
          isSaving={createDashboard.isPending || patchDashboard.isPending}
          error={dashModal === 'new' ? createDashboard.error : patchDashboard.error}
          onClose={() => setDashModal(null)}
          onSave={name => dashModal === 'new'
            ? createDashboard.mutate(name)
            : patchDashboard.mutate({ id: dashModal.id, name })}
        />
      )}

      {addWidgetOpen && (
        <AddWidgetModal
          venueId={venueId}
          api={api}
          me={me}
          primaryGroup={config.primaryGroup}
          isSaving={createWidget.isPending}
          error={createWidget.error}
          onClose={() => setAddWidgetOpen(false)}
          onSave={body => createWidget.mutate(body)}
        />
      )}
    </div>
  )
}
