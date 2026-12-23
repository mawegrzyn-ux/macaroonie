// src/components/dashboards/widgetTypes.jsx
//
// The one widget catalog for every dashboard (migration 152): the H&S, Cash
// and Rota dashboards and the blank ones on the Dashboards page all offer
// every type here, desktop and phone. Keep it in step with WIDGET_MODULE in
// api/src/routes/hsDashboards.js and the hs_dashboard_widgets.widget_type
// CHECK.
//
// Each type adds to its own definition (CASH_WIDGET_TYPES in
// cashRecon/widgets.jsx, ROTA_WIDGET_TYPES in staff/rotaWidgets.jsx,
// STOCK_WIDGET_TYPES in stock/widgetTypes.js with its bodies lazy in
// stock/widgets.jsx, the H&S and Menus ones below):
//   group   which heading it sits under in Add a card (WIDGET_GROUPS)
//   module  the module whose data it shows; without view on it the widget
//           isn't offered and shows "no access" instead of its body
//   nav     'day' | 'week' | 'both' | null, what the shared navigator must
//           provide (components/dashboards/nav.jsx); cash widgets are 'week'
//           unless their CASH_WIDGET_TYPES entry says otherwise
// renderWidget() draws any type's body from { widget, venueId, ctx,
// template, onChecklistState }.

import { lazy, Suspense } from 'react'
import {
  ListChecks, Thermometer, Truck, Flame, ChefHat, ClipboardCheck, Grid3x3, CloudSun,
  BarChart3,
} from 'lucide-react'
import { ChecklistRunPanel } from '@/components/checklists/shared'
import { LocalInfoWidget } from '@/components/localInfo/shared'
import {
  TempChecksTable, DeliveryChecksPanel, HoldChecksTable, CookingChecksPanel,
} from '@/components/foodSafety/shared'
import { HSActionLogPanel } from '@/components/hsActionLog/shared'
import { AllergenLookup } from '@/components/menus/AllergenMatrix'
import { CASH_WIDGET_TYPES, renderCashWidget } from '@/components/cashRecon/widgets'
import { ROTA_WIDGET_TYPES, renderRotaWidget } from '@/components/staff/rotaWidgets'
import { STOCK_WIDGET_TYPES } from '@/components/stock/widgetTypes'

// The report widget draws charts and tables: its code loads only on a dashboard that has one.
const ReportWidget = lazy(() => import('@/components/reports/ReportWidget').then(m => ({ default: m.ReportWidget })))
// The stock and costing widgets (inventory phase 6b): their bodies load only on a dashboard that has one.
const StockWidget = lazy(() => import('@/components/stock/widgets'))

export const WIDGET_GROUPS = [
  { key: 'hs',    label: 'Health & safety' },
  { key: 'menus', label: 'Menus' },
  { key: 'cash',  label: 'Cash' },
  { key: 'rota',  label: 'Rota' },
  { key: 'local', label: 'Local info' },
  { key: 'reports', label: 'Reports' },
  { key: 'stock', label: 'Stock and costing' },
]

const HS_TYPES = [
  { key: 'checklist',       label: 'Checklist',               icon: ListChecks,     defaultTitle: 'Checklist', needsChecklist: true, module: 'checklists',    nav: 'day' },
  { key: 'temp_checks',     label: 'Temperature checks',      icon: Thermometer,    defaultTitle: 'Temperature checks',      module: 'food_safety',   nav: 'day' },
  { key: 'delivery_checks', label: 'Delivery checks',         icon: Truck,          defaultTitle: 'Delivery checks',         module: 'food_safety',   nav: 'day' },
  { key: 'hold_checks',     label: 'Hot / cold hold checks',  icon: Flame,          defaultTitle: 'Hot / cold hold checks',  module: 'food_safety',   nav: 'day' },
  { key: 'cooking_checks',  label: 'Cooking / reheat checks', icon: ChefHat,        defaultTitle: 'Cooking / reheat checks', module: 'food_safety',   nav: 'day' },
  { key: 'action_log',      label: 'Action log',              icon: ClipboardCheck, defaultTitle: 'Action log',              module: 'hs_action_log', nav: null },
].map(t => ({ ...t, group: 'hs' }))

const MENU_TYPES = [
  { key: 'allergen_lookup', label: 'Allergy check', icon: Grid3x3, defaultTitle: 'Allergy check', module: 'allergens', nav: null, group: 'menus' },
]

// The week from the dashboard's selected day (Look back: the week up to it),
// ahead for planning, back for a retrospective.
const LOCAL_TYPES = [
  { key: 'local_info', label: 'Local info', icon: CloudSun, defaultTitle: 'Local info', module: 'local_info', nav: 'day', group: 'local',
    options: [
      { key: 'look_back', label: 'Look back', hint: 'The week up to the selected day, instead of the week ahead' },
      { key: 'hide_weather', label: 'Hide the weather' },
      { key: 'hide_traffic', label: 'Hide traffic' },
      { key: 'hide_events', label: 'Hide events' },
      { key: 'hide_incidents', label: 'Hide incidents' },
    ] },
]

// A saved or starter report, picked with Change the layout (settings.report).
const REPORT_TYPES = [
  { key: 'report', label: 'A report', icon: BarChart3, defaultTitle: 'Report', module: 'reports', nav: null, group: 'reports',
    options: [
      { key: 'chart_only', label: 'Chart only', hint: 'Leave the table out' },
      { key: 'table_only', label: 'Table only', hint: 'Leave the chart out' },
    ] },
]

const ROTA_MODULE = { rota_grid: 'rota', rota_today: 'rota', rota_week_pay: 'rota_pay', rota_tips: 'rota_tips' }

export const WIDGET_TYPES = [
  ...HS_TYPES,
  ...MENU_TYPES,
  ...LOCAL_TYPES,
  ...REPORT_TYPES,
  ...CASH_WIDGET_TYPES.map(t => ({
    ...t, group: 'cash', nav: t.nav ?? 'week',
    module: t.key === 'cash_tips_payout' ? 'rota_tips' : 'cash_recon',
  })),
  ...ROTA_WIDGET_TYPES.map(t => ({ ...t, group: 'rota', nav: 'week', module: ROTA_MODULE[t.key] })),
  ...STOCK_WIDGET_TYPES,
]

export const WIDGET_TYPE_BY_KEY = Object.fromEntries(WIDGET_TYPES.map(w => [w.key, w]))

/** Whether the person (from /me) can see this widget type's data. */
export function canUseWidget(meta, me) {
  if (!meta) return false
  if (me?.is_platform_admin) return true
  const level = me?.permissions?.[meta.module]
  return !!level && level !== 'none'
}

/** True when the widgets include an H&S check that follows the selected day. */
export function hasHsDayWidget(widgets) {
  return widgets.some(w => {
    const meta = WIDGET_TYPE_BY_KEY[w.widget_type]
    return meta?.group === 'hs' && meta.nav === 'day'
  })
}

function renderHsWidget({ widget, venueId, ctx, template, onChecklistState, editing, onSetting, phone }) {
  const { date } = ctx
  switch (widget.widget_type) {
    case 'checklist':       return <ChecklistRunPanel template={template} date={date} hideHeader onStateChange={onChecklistState} />
    case 'temp_checks':     return <TempChecksTable venueId={venueId} date={date} />
    case 'delivery_checks': return <DeliveryChecksPanel venueId={venueId} date={date} />
    case 'hold_checks':     return <HoldChecksTable venueId={venueId} date={date} />
    case 'cooking_checks':  return <CookingChecksPanel venueId={venueId} date={date} />
    case 'action_log':      return <HSActionLogPanel venueId={venueId} />
    case 'allergen_lookup': return <AllergenLookup storeKey={`maca_allergen_lookup_${widget.id}`} />
    case 'local_info':      return <LocalInfoWidget widget={widget} venueId={venueId} ctx={ctx} />
    case 'report':          return <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}><ReportWidget widget={widget} editing={editing} onSetting={onSetting} phone={phone} /></Suspense>
    default:                return null
  }
}

export function renderWidget(props) {
  const meta = WIDGET_TYPE_BY_KEY[props.widget.widget_type]
  if (!meta) return null
  if (meta.group === 'cash') return renderCashWidget(props)
  if (meta.group === 'rota') return renderRotaWidget(props)
  if (meta.group === 'stock') {
    return <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}><StockWidget widget={props.widget} venueId={props.venueId} ctx={props.ctx} /></Suspense>
  }
  return renderHsWidget(props)
}

// Same wording as MODULE_LABEL in hsDashboards.js (the 403 on adding one).
export const MODULE_LABEL = {
  checklists: 'Checklists', food_safety: 'Food safety', hs_action_log: 'the H&S Action Log',
  menus: 'Menus', cash_recon: 'Cash-up', rota: 'the Rota', allergens: 'the Allergy check',
  rota_pay: 'Rota pay', rota_tips: 'Rota tips', local_info: 'Local info', reports: 'Reports',
  stock: 'Stock', costing: 'Costing', bookings: 'Bookings',
}

/** Shown in place of a widget's body when the viewer lacks its module. */
export function NoAccess({ meta }) {
  const about = MODULE_LABEL[meta?.module]
  return (
    <p className="text-sm text-muted-foreground py-6 text-center">
      {about ? 'This card is about ' + about + ', which your role doesn\'t open.' : 'Your role doesn\'t open what this card shows.'}
    </p>
  )
}
