// src/components/brand/ApplyBrand.jsx
//
// Brand & theme's Use the brand on other designs: the group's saved brand
// (kitFromBrand()) onto kiosk and customer display designs, signage screen boards and printed menu
// designs the person ticks. Each design keeps everything but its colours and
// fonts: the same mappers the designers' Use the brand uses
// (kioskBrandFromKit(), displayFromKit(), boardFromKit(), printFromKit() in shared/themeKit.js),
// saved through each design's own save route, so its own checks apply. Only
// designs the person can change are offered (Store tech, Digital signage, Menus
// manage).

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Loader2, Monitor, MonitorCheck, Printer, Tablet } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Ask, Btn, Check, Chip, ErrorNote, Note, Section, errorText } from '@/components/kit'
import { KitPreview, KitSwatches, useBrandKit, useFontLink } from '@/components/themes/ThemeMaker'
import { applyResult, designs } from '@/components/website/brandWords'
import {
  kioskBrandFromKit, boardFromKit, printFromKit, displayFromKit, kitFromKioskBrand, kitFromPrint, kitFontsUrl,
} from '@shared/themeKit.js'

const NONE = []

// A board's list row has no layout, so no colours to show before.
const KINDS = {
  kiosk: { label: 'Kiosks', icon: Tablet, before: d => kitFromKioskBrand(d.settings?.brand || {}) },
  display: { label: 'Customer displays', icon: MonitorCheck, before: () => null },
  board: { label: 'Signage screens', icon: Monitor, before: () => null },
  print: { label: 'Printed menus', icon: Printer, before: d => kitFromPrint(d.layout || {}) },
}

/** Whether there is a kind of design the person can change: with none the card draws nothing. */
export function useCanApplyBrand() {
  const kiosk = usePermission('pos_setup'), screens = usePermission('screens'), menus = usePermission('menus')
  return kiosk.canManage || screens.canManage || menus.canManage
}

// `unsaved`: the page holds brand changes that aren't saved, so aren't in what is put on.
export function ApplyBrandCard({ className, unsaved = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const kit = useBrandKit()
  const kiosk = usePermission('pos_setup')
  const screens = usePermission('screens')
  const menus = usePermission('menus')

  // Someone with only some venues can't change the boards every venue shares.
  const limited = !!useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 }).data?.venues_limited
  const kioskList = useQuery({ queryKey: ['kiosk-designs'], queryFn: () => api.get('/pos/kiosk-designs'), enabled: kiosk.canManage })
  const displayList = useQuery({ queryKey: ['display-designs'], queryFn: () => api.get('/customer-displays/designs'), enabled: kiosk.canManage })
  const boardList = useQuery({ queryKey: ['screen-designs'], queryFn: () => api.get('/screens/designs'), enabled: screens.canManage })
  const printList = useQuery({ queryKey: ['menu-print-designs'], queryFn: () => api.get('/menus/print-designs'), enabled: menus.canManage })
  const lists = [kioskList, displayList, boardList, printList]
  const loading = lists.some(q => q.isLoading)
  const listError = lists.find(q => q.error && !q.data)?.error

  const rows = useMemo(() => [
    ...(kiosk.canManage ? (kioskList.data || NONE).map(d => ({ key: 'kiosk:' + d.id, kind: 'kiosk', id: d.id, name: d.name, data: d })) : []),
    ...(kiosk.canManage ? (displayList.data?.designs || NONE).map(d => ({ key: 'display:' + d.id, kind: 'display', id: d.id, name: d.name, data: d })) : []),
    ...(screens.canManage ? (boardList.data || NONE).filter(d => d.venue_id || !limited).map(d => ({ key: 'board:' + d.id, kind: 'board', id: d.id, name: d.name, data: d })) : []),
    ...(menus.canManage ? (printList.data || NONE).map(d => ({ key: 'print:' + d.id, kind: 'print', id: d.id, name: d.name, sub: d.menu_name, data: d })) : []),
  ], [limited, kiosk.canManage, screens.canManage, menus.canManage, kioskList.data, displayList.data, boardList.data, printList.data])

  const [picked, setPicked] = useState(() => new Set())
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState({})

  const beforeKits = useMemo(() => Object.fromEntries(rows.map(r => [r.key, KINDS[r.kind].before(r.data)])), [rows])
  useFontLink(useMemo(() => kitFontsUrl(kit ? [kit] : []), [kit]))

  if (!kiosk.canManage && !screens.canManage && !menus.canManage) return null

  const ticked = rows.filter(r => picked.has(r.key))
  const allPicked = rows.length > 0 && ticked.length === rows.length
  const pick = keys => { setAsking(false); setResults({}); setPicked(new Set(keys)) }
  const toggle = key => pick(picked.has(key) ? [...picked].filter(k => k !== key) : [...picked, key])

  // Each design as it is now, not as it was when this page opened: a save
  // sends the whole design, so an old copy would undo what was changed since.
  async function applyOne(r) {
    if (r.kind === 'board') {
      const b = await api.get('/screens/designs/' + r.id)
      await api.put('/screens/designs/' + r.id, { name: b.name, width: b.width, height: b.height, layout: boardFromKit(kit, b.layout || {}) })
      return
    }
    if (r.kind === 'display') {
      const d = await api.get('/customer-displays/designs/' + r.id)
      await api.put('/customer-displays/designs/' + r.id, { name: d.name, design: displayFromKit(kit, d.design) })
      return
    }
    const now = (await api.get(r.kind === 'kiosk' ? '/pos/kiosk-designs' : '/menus/print-designs')).find(d => d.id === r.id)
    if (!now) throw new Error('It was deleted.')
    if (r.kind === 'kiosk') {
      const settings = now.settings || {}
      await api.put('/pos/kiosk-designs/' + r.id, { name: now.name, settings: { ...settings, brand: kioskBrandFromKit(kit, settings.brand || {}) } })
    } else {
      await api.put('/menus/' + now.menu_id + '/designs/' + r.id, { layout: printFromKit(kit, now.layout || {}) })
    }
  }

  async function apply() {
    setBusy(true)
    const out = {}
    for (const r of ticked) {
      try { await applyOne(r); out[r.key] = { ok: true } } catch (e) { out[r.key] = { ok: false, error: errorText(e) } }
      setResults({ ...out })
    }
    setBusy(false)
    setAsking(false)
    setPicked(new Set(Object.entries(out).filter(([, v]) => !v.ok).map(([k]) => k)))
    qc.invalidateQueries({ queryKey: ['kiosk-designs'] })
    qc.invalidateQueries({ queryKey: ['display-designs'] })
    qc.invalidateQueries({ queryKey: ['display-design'] })
    qc.invalidateQueries({ queryKey: ['screen-designs'] })
    qc.invalidateQueries({ queryKey: ['menu-print-designs'] })
  }

  const done = Object.values(results).filter(r => r.ok).length
  const failed = Object.values(results).filter(r => !r.ok).length

  const row = r => {
    const res = results[r.key], on = picked.has(r.key)
    return (
      <li key={r.key} className="flex flex-wrap items-center gap-x-3 px-4 py-1">
        <Check className="flex-1 min-w-[10rem]" checked={on} onChange={() => toggle(r.key)} disabled={busy} testid={'apply-brand-' + r.key} label={r.name} hint={r.sub} />
        <span className="inline-flex items-center gap-2">
          {beforeKits[r.key] && <KitSwatches kit={beforeKits[r.key]} />}
          {on && <><ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" /><KitSwatches kit={kit} /></>}
          {res?.ok && <Chip tone="done">Done</Chip>}
        </span>
        {res && !res.ok && <p className="basis-full text-xs text-red-700 pb-2" role="alert">Not changed. {res.error}</p>}
      </li>
    )
  }

  const body = !kit ? <p className="text-sm text-muted-foreground">Pick the brand&apos;s colours and fonts first, and save them.</p>
    : loading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
      : listError ? <ErrorNote error={listError} />
        : !rows.length ? <p className="text-sm text-muted-foreground" data-testid="apply-brand-none">There are no kiosk, customer display, signage or printed menu designs yet.</p>
          : null
  return (
    <Section title="Use the brand on other designs" className={className} testid="apply-brand"
      hint="Kiosks, customer displays, signage screens and printed menus have colours and fonts of their own. Tick the ones that should take the brand's.">
      {unsaved && <Note>What you changed in Colours and fonts isn&apos;t saved yet, so it isn&apos;t in this. Save it first.</Note>}
      {body || (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Btn onClick={() => pick(allPicked ? [] : rows.map(r => r.key))} disabled={busy}>{allPicked ? 'Untick all' : 'Tick all'}</Btn>
            <span className="text-sm text-muted-foreground">{ticked.length ? designs(ticked.length) + ' ticked' : 'None ticked'}</span>
          </div>
          {Object.entries(KINDS).filter(([kind]) => rows.some(r => r.kind === kind)).map(([kind, { label, icon: Icon }]) => (
            <div key={kind} className="flex flex-wrap gap-4 items-start">
              <div className="flex-1 min-w-[18rem]">
                <p className="text-sm font-semibold flex items-center gap-2 mb-1"><Icon className="w-4 h-4" />{label}</p>
                <ul className="divide-y border rounded-xl bg-background overflow-hidden">
                  {rows.filter(r => r.kind === kind).map(row)}
                </ul>
              </div>
              <div className="w-60 space-y-1">
                <p className="text-xs text-muted-foreground">How the brand looks there</p>
                <KitPreview kit={kit} target={kind} />
              </div>
            </div>
          ))}
          {asking ? (
            <Ask title={'Put the brand on ' + designs(ticked.length) + '?'} yes="Yes, use the brand" danger={false} busy={busy} testid="apply-brand-confirm"
              text="Their colours and fonts change to the brand's. Layouts, pictures and words stay. The old colours and fonts aren't kept."
              onYes={apply} onNo={() => setAsking(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Btn kind="main" onClick={() => { setResults({}); setAsking(true) }} disabled={!ticked.length || busy} data-testid="apply-brand-go">
                {ticked.length ? 'Use the brand on ' + designs(ticked.length) : 'Use the brand on the ticked designs'}
              </Btn>
              {(done > 0 || failed > 0) && (
                <p className={failed ? 'text-sm text-red-700' : 'text-sm text-emerald-700'} data-testid="apply-brand-result" role="status">{applyResult(done, failed)}</p>
              )}
            </div>
          )}
        </>
      )}
    </Section>
  )
}
