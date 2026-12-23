// src/pages/MenuDeliveroo.jsx
//
// Menus > Deliveroo menu (/menus/deliveroo, migration 157): read the
// bulk-management CSV a venue downloads from the Deliveroo Hub, match each
// Deliveroo item to a dish, fill prices (menu price + the venue's uplift),
// VAT, descriptions, allergens and calories from our menus, review and edit
// item by item, then download the file again for Deliveroo (CSV, same
// columns and line endings) or for Excel.
//
// All the rules (matching, filling, checks, CSV) are in shared/deliveroo.js.
// Saved per venue: the settings (explicit Save) and each item's match, kept
// columns and typed values (Save matches). The file is kept in this browser
// tab only (sessionStorage), never on the server.

import { useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight, Download, FileSpreadsheet, Loader2, Percent, Search, Tags, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
// A browser's download, or the Office app's share sheet.
import { saveFile } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useSavedDraft } from '@/hooks/useSavedDraft'
import { inRole } from '@/components/InRole'
import {
  Btn, Check, ErrorNote, Field, Note, NumberBox, PageHeader, Pick, SaveRow, Section, Segmented, ViewOnly, inputCls,
} from '@/components/kit'
import {
  FIELD_LABEL, ROUND_OPTIONS, StateBadge, DishPicker, ItemEditor, CodesModal, PriceModal, dishLine, money,
} from '@/components/menus/DeliverooParts'
import { deliverooSentence, fillSays } from '@/components/menus/deliverooWords'
import {
  FILL_FIELDS, matchRow, buildRow, dishValues, toCsv, priceRule, pricePence,
} from '@shared/deliveroo.js'
import { usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'

const fileKey = venueId => 'maca_deliveroo_file_' + venueId
const MAX_FILE = 8 * 1024 * 1024
const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)) } catch { return null } },
  set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* full or private */ } },
}

const SETTINGS_KEYS = ['menu_ids', 'price_uplift_pct', 'price_round_pence', 'price_round_mode', 'fill', 'allergen_map', 'dietary_map', 'include_may_contain', 'include_removable', 'order_type_id', 'revenue_stream_id']
const pickSettings = s => Object.fromEntries(SETTINGS_KEYS.map(k => [k, s?.[k]]))
const linkKey = l => JSON.stringify([l?.menu_item_id || null, !!l?.skip, [...(l?.keep || [])].sort(), Object.entries(l?.overrides || {}).sort()])

const baseName = n => (n || 'deliveroo-menu').replace(/\.(csv|xlsx?)$/i, '')

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('That file couldn\'t be opened'))
    r.readAsDataURL(file)
  })
}

function MenuDeliveroo() {
  const api = useApi()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  // Everything below is one venue's: another starts afresh, and a save still on its way answers the one it was for.
  return <VenueDeliveroo key={venueId} venueId={venueId} />
}

function VenueDeliveroo({ venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const perm = usePermission('menus')
  const canEdit = perm.canManage

  const setupQ = useQuery({
    queryKey: ['deliveroo', venueId], queryFn: () => api.get(`/deliveroo/venues/${venueId}`), enabled: !!venueId,
  })
  const setup = setupQ.data

  // The file (this tab only)
  const [file, setFile] = useState(() => (venueId ? store.get(fileKey(venueId)) : null))
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState(null)
  const inputRef = useRef(null)
  async function openFile(f) {
    if (!f) return
    setReadError(null)
    if (f.size > MAX_FILE) { setReadError(new Error('That file is over 8 MB, which Deliveroo won\'t take either')); return }
    setReading(true)
    try {
      const data = await readBase64(f)
      const out = await api.post('/deliveroo/read', { file_name: f.name, data })
      setFile(out)
      store.set(fileKey(venueId), out)
      setDraftLinks({})
      setDownloaded(null)
    } catch (e) { setReadError(e) } finally { setReading(false) }
  }
  function closeFile() { setFile(null); store.set(fileKey(venueId), null); setDraftLinks({}); setDownloaded(null) }

  // Settings draft (live on the review, saved with Save)
  const [draft, setDraft, savedAs] = useSavedDraft(setup?.settings, pickSettings)
  const settings = useMemo(() => ({ ...(setup?.settings || {}), ...(draft || {}) }), [setup?.settings, draft])
  const settingsDirty = !!setup && !!draft && JSON.stringify(pickSettings(setup.settings)) !== JSON.stringify(draft)
  const patch = p => setDraft(d => ({ ...d, ...p }))
  const saveSettings = useMutation({
    mutationFn: sent => api.put(`/deliveroo/venues/${venueId}/settings`, sent),
    onSuccess: (data, sent) => { savedAs(sent); qc.setQueryData(['deliveroo', venueId], data) },
  })

  // Item links: saved (server) + this page's changes
  const savedLinks = useMemo(() => Object.fromEntries((setup?.links || []).map(l => [l.deliveroo_item_id, l])), [setup?.links])
  const [draftLinks, setDraftLinks] = useState({})
  const linkFor = id => draftLinks[id] ?? savedLinks[id] ?? null
  const setLink = (id, name, change) => setDraftLinks(d => {
    const cur = d[id] ?? savedLinks[id] ?? { deliveroo_item_id: id, keep: [], overrides: {} }
    return { ...d, [id]: { ...cur, deliveroo_item_id: id, deliveroo_name: name, keep: cur.keep || [], overrides: cur.overrides || {}, ...change } }
  })

  // Every row worked out
  const dishes = setup?.dishes || []
  const byId = useMemo(() => Object.fromEntries(dishes.map(d => [d.id, d])), [dishes])
  const ctx = useMemo(() => ({ settings, tags: setup?.tags || [] }), [settings, setup?.tags])
  const rows = useMemo(() => {
    if (!file || !setup) return []
    return file.rows.map((row, index) => {
      const link = linkFor(row.item_id) || {}
      const match = matchRow(row, link, dishes, byId)
      const built = buildRow(row, { columns: file.columns, match, link, fill: settings.fill || {}, ctx })
      const ours = match.dish ? dishValues(match.dish, ctx) : null
      // What Save matches would store for this row
      const effective = {
        deliveroo_item_id: row.item_id, deliveroo_name: row.item_name,
        menu_item_id: link.skip ? null : (match.dish?.id ?? link.menu_item_id ?? null),
        skip: !!link.skip, keep: link.keep || [], overrides: link.overrides || {},
      }
      const errors = built.problems.filter(p => p.level === 'error').length
      return { index, row, link, match, built, ours, values: built.values, effective, errors, changed: built.changes.some(c => c.changed) }
    })
    // linkFor reads draftLinks / savedLinks
  }, [file, setup, dishes, byId, settings, ctx, draftLinks, savedLinks]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dishes picked by hand. The ones matched by name can be saved too, but leaving loses nothing.
  const touched = Object.keys(draftLinks).length > 0
  const unsavedLinks = useMemo(() => rows.filter(r => r.row.item_id && linkKey(r.effective) !== linkKey(savedLinks[r.row.item_id] || {})), [rows, savedLinks])
  const saveLinks = useMutation({
    mutationFn: () => api.put(`/deliveroo/venues/${venueId}/links`, { links: unsavedLinks.map(r => r.effective) }),
    onSuccess: (data, sent) => {
      qc.setQueryData(['deliveroo', venueId], old => old ? { ...old, links: data.links } : old)
      // An item changed while they saved stays, and is not saved yet.
      setDraftLinks(d => Object.fromEntries(Object.entries(d).filter(([id, link]) => sent[id] !== link)))
    },
  })

  // Filters
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const counts = useMemo(() => ({
    all: rows.length,
    changed: rows.filter(r => r.changed).length,
    check: rows.filter(r => ['suggested', 'none', 'missing'].includes(r.match.state)).length,
    problems: rows.filter(r => r.built.problems.length).length,
    auto: rows.filter(r => r.match.state === 'auto').length,
    linked: rows.filter(r => r.match.state === 'linked').length,
    skipped: rows.filter(r => r.match.state === 'skipped').length,
    errors: rows.reduce((n, r) => n + r.errors, 0),
  }), [rows])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return rows.filter(r => {
      if (filter === 'changed' && !r.changed) return false
      if (filter === 'check' && !['suggested', 'none', 'missing'].includes(r.match.state)) return false
      if (filter === 'problems' && !r.built.problems.length) return false
      if (t && !(r.row.item_name || '').toLowerCase().includes(t) && !(r.match.dish?.name || '').toLowerCase().includes(t)) return false
      return true
    })
  }, [rows, filter, q])

  // Modals
  const [picking, setPicking] = useState(null)   // row id
  const [editing, setEditing] = useState(null)   // row id
  const [codesOpen, setCodesOpen] = useState(false)
  const [priceOpen, setPriceOpen] = useState(false)
  const pickRow = rows.find(r => r.row.item_id === picking)
  const editRow = rows.find(r => r.row.item_id === editing)

  const usedCodes = useMemo(() => new Set(rows.flatMap(r => r.match.dish?.dietary || [])), [rows])
  const allergenGaps = (setup?.tags || []).filter(t => t.kind === 'allergen' && usedCodes.has(t.code) && !(settings.allergen_map?.[t.code] || []).length)

  // Downloads
  const [downloaded, setDownloaded] = useState(null)
  const [xlsxError, setXlsxError] = useState(null)
  // The download's errors (the .xlsx made on the server, or a file the Office app refused) show under the buttons.
  async function downloadCsv() {
    setXlsxError(null)
    const text = toCsv(file.columns, rows.map(r => r.values), { eol: file.eol || '\r\n', trailing: !!file.trailing })
    const name = baseName(file.file_name) + '-updated.csv'
    try {
      await saveFile(new Blob([text], { type: 'text/csv;charset=utf-8' }), name)
      setDownloaded(name)
    } catch (e) { setXlsxError(e) }
  }
  async function downloadXlsx() {
    setXlsxError(null)
    try {
      const blob = await api.postBlob('/deliveroo/xlsx', { columns: file.columns, rows: rows.map(r => r.values), file_name: file.file_name })
      await saveFile(blob, baseName(file.file_name) + '-updated.xlsx')
    } catch (e) { setXlsxError(e) }
  }

  const exampleDish = dishes.find(d => d.price_pence != null)
  const loading = setupQ.isLoading || (!!venueId && !setup && !setupQ.error)
  // The rules are open until this venue has saved some or a file is open, then one line.
  const [rulesOpen, setRulesOpen] = useState(null)
  const showRules = rulesOpen ?? (!!setup && !settings.exists && !file)
  const toggleMenu = id => patch({ menu_ids: draft.menu_ids.includes(id) ? draft.menu_ids.filter(x => x !== id) : [...draft.menu_ids, id] })

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Deliveroo menu" says={deliverooSentence(file && setup ? counts : null)}>
        <ViewOnly perm={perm} />
        {file && setup && <Btn onClick={downloadXlsx}><FileSpreadsheet className="w-4 h-4" /> Excel, to edit</Btn>}
        {file && setup && <Btn kind="main" disabled={counts.errors > 0} onClick={downloadCsv}><Download className="w-4 h-4" /> File for Deliveroo</Btn>}
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="space-y-6 max-w-5xl">
          <ErrorNote error={setupQ.error || xlsxError} />
          {loading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {downloaded && (
            <Note tone="done">
              {'Downloaded ' + downloaded + '. Upload it in the Deliveroo Hub: Menu, Menu Manager, Bulk management. An upload can\'t be undone there, so keep the file you started from.'}
              {unsavedLinks.length > 0 && ' Save the matches below to keep this for next time.'}
            </Note>
          )}
          {file && counts.errors > 0 && (
            <Note tone="late">
              <span className="flex flex-wrap items-center gap-3"><span className="flex-1 basis-60">{counts.errors + (counts.errors === 1 ? ' problem' : ' problems') + ' to put right before the file can go to Deliveroo.'}</span>
                <Btn className="text-foreground" onClick={() => setFilter('problems')}>Show {counts.errors === 1 ? 'it' : 'them'}</Btn></span>
            </Note>
          )}

          {/* 1. The file */}
          <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls,text/csv" className="hidden"
            onChange={e => { openFile(e.target.files?.[0]); e.target.value = '' }} />
          {!file ? (
            // kit-ok: a place to drop a file, which is also the button that picks one
            <button type="button" onClick={() => inputRef.current?.click()} disabled={reading || !venueId} data-testid="deliveroo-drop"
              onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); openFile(e.dataTransfer.files?.[0]) }}
              className="w-full min-h-[180px] px-6 rounded-xl border-2 border-dashed bg-muted hover:bg-accent flex flex-col items-center justify-center gap-2 text-center touch-manipulation disabled:opacity-50">
              <Upload className="w-7 h-7 text-muted-foreground" />
              <span className="text-lg font-semibold">{reading ? 'Reading it' : 'Choose the file from Deliveroo, or drop it here'}</span>
              <span className="text-sm text-muted-foreground max-w-lg">Get it in the Deliveroo Hub: Menu, Menu Manager, Bulk management, then download the menu file. The same file saved from Excel works too.</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <FileSpreadsheet className="w-5 h-5 text-muted-foreground shrink-0" />
              <span className="flex-1 basis-60 min-w-0 text-sm break-words"><b>{file.file_name}</b>, {file.rows.length} items</span>
              <Btn onClick={() => leave(() => inputRef.current?.click())} busy={reading}><Upload className="w-4 h-4" /> Another file</Btn>
              <Btn kind="quiet" onClick={() => leave(closeFile)}>Close it</Btn>
            </div>
          )}
          <ErrorNote error={readError} />
          {(file?.problems || []).map((p, i) => <Note key={i} tone="late">{p}</Note>)}

          {/* 2. How it's filled */}
          {setup && draft && (
            <Section title="How it is filled in" hint={showRules ? null : fillSays(settings)} bodyClass={showRules ? undefined : 'p-0'} testid="deliveroo-rules"
              actions={<>
                {allergenGaps.length > 0 && !showRules && <span className="text-sm text-red-700">{allergenGaps.length === 1 ? 'An allergen needs' : allergenGaps.length + ' allergens need'} a code</span>}
                <Btn onClick={() => setRulesOpen(!showRules)} aria-expanded={showRules}>{showRules ? 'Close' : canEdit ? 'Change' : 'Look'}</Btn>
              </>}>
              {showRules && <>
                <Field group label="Menus the dishes come from" hint={(draft.menu_ids.length ? 'Only the ones ticked.' : 'None ticked: every published menu of this venue and the company.')
                  + ' Prices come from what is live.' + (settingsDirty ? ' Save to load another menu\'s dishes.' : '')}>
                  <div className="grid sm:grid-cols-2 gap-x-6">
                    {setup.menus.map(m => (
                      <Check key={m.id} checked={draft.menu_ids.includes(m.id)} disabled={!canEdit} onChange={() => toggleMenu(m.id)}
                        label={m.name} hint={!m.is_live ? 'Never published' : !m.live_published ? 'Hidden from guests' : null} />
                    ))}
                  </div>
                </Field>
                <Field group label="Delivery price" hint={exampleDish && exampleDish.name + ': ' + money(exampleDish.price_pence) + ' on the menu, '
                  + money(priceRule(exampleDish.price_pence, draft.price_uplift_pct, draft.price_round_pence, draft.price_round_mode)) + ' on Deliveroo. A dish priced by its options uses the cheapest.'}>
                  <fieldset disabled={!canEdit} className="flex flex-wrap items-center gap-2 text-sm">
                    The menu price plus
                    <NumberBox value={draft.price_uplift_pct} decimals={2} max={200} ariaLabel="Uplift percent" className="w-20"
                      onChange={v => patch({ price_uplift_pct: v ?? 0 })} />
                    %, rounded
                    <Segmented value={draft.price_round_mode} label="Round" onChange={v => patch({ price_round_mode: v })}
                      options={[{ value: 'up', label: 'Up to' }, { value: 'nearest', label: 'To the nearest' }]} />
                    <Segmented value={draft.price_round_pence} label="Rounded to" onChange={v => patch({ price_round_pence: v })} options={ROUND_OPTIONS} />
                  </fieldset>
                </Field>
                <Field group label="What is filled in from the menu" hint="Something empty on the menu never clears what Deliveroo has.">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
                    {FILL_FIELDS.map(f => (
                      <Check key={f.key} label={f.label} hint={f.hint} disabled={!canEdit}
                        checked={!!draft.fill?.[f.key]} onChange={v => patch({ fill: { ...draft.fill, [f.key]: v } })} />
                    ))}
                  </div>
                </Field>
                <div className="flex flex-wrap gap-4" data-testid="deliveroo-tax">
                  <Field label="VAT as when it is sold as" hint={settingsDirty ? 'Save to see the new rates.' : 'Each dish\'s rate is set in Tax rates and its menu.'}>
                    <Pick value={draft.order_type_id || ''} label="Order type for VAT" disabled={!canEdit} onChange={v => patch({ order_type_id: v || null })}
                      options={[...(!draft.order_type_id ? [{ value: '', label: 'No order type' }] : []),
                        ...(setup.order_types || []).filter(t => t.is_active || t.id === draft.order_type_id).map(t => ({ value: t.id, label: t.name }))]} />
                  </Field>
                  {(setup.revenue_streams || []).length > 0 && (
                    <Field label="Revenue stream">
                      <Pick value={draft.revenue_stream_id || ''} label="Revenue stream for VAT" disabled={!canEdit} onChange={v => patch({ revenue_stream_id: v || null })}
                        options={[{ value: '', label: 'None' }, ...setup.revenue_streams.map(r => ({ value: r.id, label: r.name }))]} />
                    </Field>
                  )}
                </div>
                <Field group label="Allergens">
                  <div className="grid sm:grid-cols-2 gap-x-6">
                    <Check label="Send the ones a dish may contain" checked={draft.include_may_contain} disabled={!canEdit} onChange={v => patch({ include_may_contain: v })} />
                    <Check label="Send the ones that can be left out" checked={draft.include_removable} disabled={!canEdit} onChange={v => patch({ include_removable: v })} />
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Btn onClick={() => setCodesOpen(true)}><Tags className="w-4 h-4" /> Deliveroo&apos;s codes for them</Btn>
                    {allergenGaps.length > 0 && (
                      <span className="text-sm text-red-700 inline-flex items-center gap-1"><AlertTriangle className="w-4 h-4 shrink-0" /> {allergenGaps.map(t => t.label).join(', ')} {allergenGaps.length === 1 ? 'needs' : 'need'} a code</span>
                    )}
                  </div>
                </Field>
              </>}
              {canEdit && (showRules || settingsDirty) && (
                <div className={cn(!showRules && 'px-4 pb-4')}>
                  <SaveRow dirty={settingsDirty || (settings.exists ? false : undefined)} mutation={saveSettings} onSave={() => saveSettings.mutate(draft)} testid="deliveroo-save-rules" />
                </div>
              )}
            </Section>
          )}

          {/* 3. Item by item */}
          {file && setup && (
            <div className="space-y-3" data-testid="deliveroo-review">
              <div className="flex flex-wrap items-center gap-3">
                <Segmented value={filter} onChange={setFilter} label="Which items" options={[
                  { value: 'all', label: 'All ' + counts.all },
                  { value: 'changed', label: 'Changing ' + counts.changed },
                  { value: 'check', label: 'To match ' + counts.check },
                  { value: 'problems', label: 'Problems ' + counts.problems },
                ]} />
                <label className="relative flex-1 min-w-[12rem]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find an item" aria-label="Find an item" className={cn(inputCls, 'pl-9')} />
                </label>
                {canEdit && <Btn onClick={() => setPriceOpen(true)} disabled={!shown.length}><Percent className="w-4 h-4" /> Change these prices</Btn>}
              </div>
              {canEdit && (unsavedLinks.length > 0 || saveLinks.isSuccess || saveLinks.error) && (
                <SaveRow dirty={touched || (unsavedLinks.length ? undefined : false)} mutation={saveLinks} onSave={() => saveLinks.mutate(draftLinks)} testid="deliveroo-save-matches"
                  label={unsavedLinks.length ? 'Save ' + unsavedLinks.length + (unsavedLinks.length === 1 ? ' match' : ' matches') : 'Save the matches'} />
              )}
              {shown.length > 0 ? (
                <div className="rounded-xl border divide-y overflow-hidden">
                  {shown.map(r => <ReviewRow key={r.row.item_id + ':' + r.index} r={r} canEdit={canEdit}
                    onPick={() => setPicking(r.row.item_id)} onEdit={() => setEditing(r.row.item_id)}
                    onUse={dish => setLink(r.row.item_id, r.row.item_name, { menu_item_id: dish.id, skip: false })} />)}
                </div>
              ) : <p className="text-sm text-muted-foreground py-6">{q ? 'No item matches that.' : filter === 'check' ? 'Every item is matched.' : filter === 'problems' ? 'No problems.' : 'Nothing changes.'}</p>}
              <p className="text-sm text-muted-foreground">The file keeps Deliveroo&apos;s columns, order and item numbers. Anything not filled in from the menu is left exactly as it was.</p>
            </div>
          )}
        </div>
      </div>

      {pickRow && (
        <DishPicker row={pickRow.row} match={pickRow.match} dishes={dishes} onClose={() => setPicking(null)}
          canAuto={!!(pickRow.link.menu_item_id || pickRow.link.skip)}
          onPick={d => { setLink(pickRow.row.item_id, pickRow.row.item_name, { menu_item_id: d.id, skip: false }); setPicking(null) }}
          onSkip={() => { setLink(pickRow.row.item_id, pickRow.row.item_name, { menu_item_id: null, skip: true }); setPicking(null) }}
          onAuto={() => { setLink(pickRow.row.item_id, pickRow.row.item_name, { menu_item_id: null, skip: false }); setPicking(null) }} />
      )}
      {editRow && !pickRow && (
        <ItemEditor canEdit={canEdit} row={editRow.row} built={editRow.built} ours={editRow.ours} link={editRow.link} match={editRow.match}
          columns={file.columns} fill={settings.fill || {}} problems={editRow.built.problems}
          onChange={change => setLink(editRow.row.item_id, editRow.row.item_name, change)}
          onMatch={() => setPicking(editRow.row.item_id)} onClose={() => setEditing(null)} />
      )}
      {codesOpen && setup && draft && (
        <CodesModal canEdit={canEdit} tags={setup.tags} settings={draft} usedCodes={usedCodes}
          onChange={next => canEdit && setDraft(pickSettings(next))} onClose={() => setCodesOpen(false)} />
      )}
      {priceOpen && (
        <PriceModal rows={shown} settings={settings} onClose={() => setPriceOpen(false)}
          onApply={fn => {
            for (const r of shown) {
              if (pricePence(r.values.delivery_price) == null) continue
              setLink(r.row.item_id, r.row.item_name, { overrides: { ...(r.link.overrides || {}), delivery_price: fn(r) } })
            }
            setPriceOpen(false)
          }}
          onUndo={() => {
            for (const r of shown) {
              if (!('delivery_price' in (r.link.overrides || {}))) continue
              const { delivery_price, ...rest } = r.link.overrides
              setLink(r.row.item_id, r.row.item_name, { overrides: rest })
            }
            setPriceOpen(false)
          }} />
      )}
    </div>
  )
}

const short = (field, v) => {
  const t = String(v ?? '').trim()
  if (!t) return 'empty'
  if (field === 'item_description') return t.length > 40 ? t.slice(0, 40) + '...' : t
  if (field === 'allergens' || field === 'dietary_information') return t.split(',').join(', ')
  return t
}

// Deliveroo writes 3.5; what isn't a price is shown as it is.
const pounds = v => (pricePence(v) == null ? String(v ?? '') : money(pricePence(v)))

// One item of the file: the whole row opens it, column by column. An item
// with no dish offers the closest name, or the list of dishes.
function ReviewRow({ r, canEdit, onPick, onEdit, onUse }) {
  const price = r.built.changes.find(c => c.field === 'delivery_price')
  const others = r.built.changes.filter(c => c.field !== 'delivery_price' && c.changed)
  const kept = r.built.changes.filter(c => c.source === 'keep').length
  const best = r.match.suggestions?.[0]
  const unmatched = !r.match.dish && r.match.state !== 'skipped'
  return (
    <div className="bg-background" data-testid="deliveroo-item" data-item={r.row.item_name}>
      {/* kit-ok: a whole row that opens */}
      <button type="button" onClick={onEdit} className="w-full text-left flex items-start gap-3 px-4 py-3 min-h-[64px] touch-manipulation hover:bg-muted">
        <span className="flex-1 min-w-0 space-y-1">
          <span className="text-base font-semibold flex flex-wrap items-center gap-2 break-words">{r.row.item_name || 'No name'}{r.match.state !== 'linked' && <StateBadge state={r.match.state} />}</span>
          {r.match.dish && <span className="block text-sm text-muted-foreground">{(r.match.dish.name === r.row.item_name ? '' : r.match.dish.name + ', ') + dishLine(r.match.dish)}</span>}
          {others.map(c => (
            <span key={c.field} className="block text-sm">
              {FIELD_LABEL[c.field]}: <span className="text-muted-foreground">{c.field === 'item_description' ? (c.from ? 'replaced' : 'added') : short(c.field, c.from) + ' becomes ' + short(c.field, c.to)}{c.source === 'edit' ? ', typed' : ''}</span>
            </span>
          ))}
          {kept > 0 && <span className="block text-sm text-muted-foreground">Keeps Deliveroo&apos;s own for {kept} {kept === 1 ? 'thing' : 'things'}</span>}
          {r.built.problems.map((p, i) => (
            <span key={i} className={cn('flex items-start gap-1.5 text-sm', p.level === 'error' ? 'text-red-700' : 'text-amber-800')}>
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {p.text}
            </span>
          ))}
        </span>
        <span className="text-right tabular-nums shrink-0">
          <span className="block text-base font-semibold">{pounds(price?.changed ? price.to : r.values.delivery_price)}</span>
          {price?.changed && <span className="block text-sm text-muted-foreground">was {pounds(r.row.delivery_price)}</span>}
          {price?.changed && price.source === 'edit' && <span className="block text-xs text-muted-foreground">typed</span>}
        </span>
        <ChevronRight className="w-5 h-5 mt-0.5 text-muted-foreground shrink-0" aria-hidden="true" />
      </button>
      {unmatched && canEdit && (
        <div className="px-4 pb-3 flex flex-wrap gap-2">
          {best && <Btn onClick={() => onUse(best.dish)}>It is {best.dish.name}</Btn>}
          <Btn kind={best ? 'quiet' : 'plain'} onClick={onPick}>{best ? 'Another dish' : 'Choose the dish'}</Btn>
        </div>
      )}
    </div>
  )
}

export default inRole('menus', 'Deliveroo menu', MenuDeliveroo)
