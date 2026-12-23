// src/components/vouchers/DesignEditor.jsx
//
// One gift voucher design (gift vouchers step V1; Gift vouchers page,
// ?tab=designs&design=<id>): its name, kind (money or item; fixed once it
// has vouchers) and status, then what it sells for (amounts dragged into the
// order buyers see, or an amount they type), what an item voucher covers
// (dishes picked with DishPicker, how many, the order types it is spent on
// and the VAT rate the API works out from the live menus when it is saved),
// how long it lasts, where it is spent, where it is sold and spent, and its
// words. One Save sends the whole design (PUT /api/vouchers/designs/:id),
// the card (layout) as it was loaded: the card is designed in the card
// designer (pages/VoucherDesigner.jsx, /vouchers/designs/:id; step V3),
// which The card here previews and opens once the changes are saved. A kind
// change is saved with the new kind's headline block on the card (the API's
// layoutForKind()), and a picture deleted from the Media library is left off
// the card when it is read (missing_pictures, noted under The card), so a save
// of the card as loaded is never refused for it.
// Unsaved changes are never lost to the page's own buttons without asking:
// Back asks, Copy waits for Save (it copies the saved design), and onDirty
// tells the page, whose tab buttons ask too (pages/Vouchers.jsx). One
// question at a time: a tab's question closes this one (tabAsking), and Back
// closes the tab's (onAsk). The sidebar and the search ask through the page's
// beforeunload; the browser's Back doesn't (no router blocker in the app). The card is drawn outside the read-only
// fieldset, so a Gift vouchers View role can still tap Look at the card.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Copy, CircleCheck, Plus, X, Banknote, Gift, CalendarClock, MapPin, Store, FileText, Receipt, Palette } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { SortableRows, ConfirmDelete, Field, ErrorNote, inputCls } from '@/components/staff/shared'
import { PriceInput } from '@/components/menus/shared'
import { DishPicker } from '@/components/menus/DishPicker'
import {
  normaliseProduct, moneyShort, MAX_AMOUNTS, MAX_ITEM_QTY, VALIDITY_MIN, VALIDITY_MAX, SELL_WORDS, SPEND_WORDS, MIN_PENCE, MAX_PENCE,
} from '@shared/vouchers.js'
import { sampleContext, SAMPLE_PENCE, showsValue, normaliseVoucherLayout } from '@shared/voucherLayout.js'
import { Card, Check, IntInput, Note, Segmented, StatusChip, btn, primaryBtn, textareaCls, pounds } from './parts'
import { CardPreview, useVoucherBrand } from './CardFace'

const STATUS_OPTIONS = [{ value: 'draft', label: 'Draft' }, { value: 'on_sale', label: 'On sale' }, { value: 'retired', label: 'Retired' }]
const KIND_OPTIONS = [{ value: 'money', label: 'Money' }, { value: 'item', label: 'Item' }]

const toDraft = d => ({ name: d.name, kind: d.kind, status: d.status, product: d.product, layout: d.layout || {} })

export default function DesignEditor({ id, catalog, canManage, onBack, onOpen, onDirty, tabAsking = false, onAsk }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: design, isLoading, error } = useQuery({ queryKey: ['vouchers', 'design', id], queryFn: () => api.get('/vouchers/designs/' + id) })
  const [draft, setDraft] = useState(null)
  const [saved, setSaved] = useState(false)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => { if (design) setDraft(toDraft(design)) }, [design])

  const save = useMutation({
    mutationFn: body => api.put('/vouchers/designs/' + id, body),
    onSuccess: res => {
      qc.setQueryData(['vouchers', 'design', id], res)
      qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] })
      setSaved(true)
    },
  })
  const copy = useMutation({
    mutationFn: () => api.post('/vouchers/designs/' + id + '/copy', {}),
    onSuccess: row => { qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] }); onOpen(row.id) },
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/vouchers/designs/' + id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['vouchers', 'designs'] }); onBack() },
  })

  const dirty = useMemo(() => !!(draft && design && JSON.stringify(draft) !== JSON.stringify(toDraft(design))), [draft, design])
  // The page's tabs ask before closing an editor with changes not saved.
  useEffect(() => { onDirty?.(dirty) }, [dirty, onDirty])
  // Saved (or put back): nothing left to discard, so the question goes.
  useEffect(() => { if (!dirty) setLeaving(false) }, [dirty])
  useEffect(() => () => onDirty?.(false), [onDirty])
  // The page's tabs asking "Open ... without saving?" close this editor's own question.
  useEffect(() => { if (tabAsking) setLeaving(false) }, [tabAsking])

  if (isLoading || (!draft && !error)) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />
  if (error) return <div className="space-y-3"><BackButton onClick={onBack} /><ErrorNote error={error} /></div>

  const p = draft.product
  const isItem = draft.kind === 'item'
  const locked = design.vouchers > 0
  const set = patch => { setDraft(d => ({ ...d, ...patch })); setSaved(false); setLeaving(false) }
  const setProduct = patch => set({ product: { ...draft.product, ...patch } })
  const setItem = patch => setProduct({ item: { ...p.item, ...patch } })
  const setKind = kind => set({
    kind,
    product: normaliseProduct({
      ...p,
      amounts: kind === 'item' ? p.amounts.slice(0, 1) : p.amounts,
      item: p.item || { label: draft.name },
    }, kind),
  })
  // Back asks first with changes; asking closes the tab's question (one at a time).
  const back = () => {
    if (!dirty || leaving) { onBack(); return }
    setLeaving(true)
    onAsk?.()
  }

  return (
    <div className="space-y-4" data-testid="vch-editor">
      <div className="flex flex-wrap items-center gap-2">
        <BackButton onClick={back} />
        {leaving && (
          <span className="inline-flex flex-wrap items-center gap-2" data-testid="vch-leave">
            <span className="text-sm">Back to Designs without saving?</span>
            <button type="button" className={btn} onClick={onBack}>Discard changes</button>
            <button type="button" className={btn} onClick={() => setLeaving(false)}>Keep editing</button>
          </span>
        )}
        <span className="flex-1" />
        {design.vouchers > 0 && <StatusChip>{design.vouchers + (design.vouchers === 1 ? ' voucher' : ' vouchers')}</StatusChip>}
        {canManage && (
          <>
            {dirty && <span className="text-xs text-muted-foreground" data-testid="vch-copy-note">Save your changes to copy it</span>}
            <button type="button" className={btn} onClick={() => copy.mutate()} disabled={copy.isPending || dirty} data-testid="vch-copy">
              <Copy className="w-4 h-4" /> Copy
            </button>
            {design.vouchers === 0 && <ConfirmDelete big onConfirm={() => remove.mutate()} label="Delete design" confirmLabel="Yes, delete it" />}
          </>
        )}
      </div>
      <ErrorNote error={copy.error || remove.error} />

      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Card title="The design" icon={Receipt} testId="vch-ed-design">
          <Field label="Name" hint="For you and on the website, for example Gift card or Afternoon tea for two.">
            <input value={draft.name} maxLength={80} onChange={e => set({ name: e.target.value })} className={inputCls} data-testid="vch-ed-name" />
          </Field>
          <div className="flex flex-wrap gap-6">
            <Field label="Kind" group hint={locked ? 'It has vouchers, so it stays this kind: copy it to make the other.' : 'Money: a value spent over several visits. Item: a set dish or experience, used once.'}>
              <Segmented value={draft.kind} options={KIND_OPTIONS} onChange={setKind} disabled={!canManage || locked} testid="vch-ed-kind" />
            </Field>
            <Field label="Status" group hint="On sale: ready to sell. Today it can be issued from the office (Issue vouchers on the Vouchers tab); selling at the till and on your website, and spending at the till, the kiosk and online, come in later updates. Retired: no longer sold; vouchers sold keep working.">
              <Segmented value={draft.status} options={STATUS_OPTIONS} onChange={status => set({ status })} disabled={!canManage} testid="vch-ed-status" />
            </Field>
          </div>
          {draft.status !== 'on_sale' && design.problems.length > 0 && (
            <Note testId="vch-ed-problems">
              <p className="font-medium">Before it can go on sale:</p>
              <ul className="list-disc pl-5">{design.problems.map(x => <li key={x}>{x}</li>)}</ul>
              <p className="text-xs mt-1">As it was last saved.</p>
            </Note>
          )}
        </Card>

        <Card title={isItem ? 'Price' : 'Amounts'} icon={Banknote} testId="vch-ed-amounts">
          {isItem ? (
            <Field label="What it costs" hint="One price. The VAT is charged when it is sold (an item voucher is single purpose).">
              <PriceInput pence={p.amounts[0] ?? null} onChange={v => setProduct({ amounts: v == null ? [] : [v] })} className="w-40 h-12" placeholder="0.00" aria-label="Price" data-testid="vch-ed-price" />
            </Field>
          ) : (
            <>
              <AmountsEditor amounts={p.amounts} onChange={amounts => setProduct({ amounts })} canManage={canManage} />
              <Check checked={!!p.open} onChange={on => setProduct({ open: on ? { min: 1000, max: 20000 } : null })} testId="vch-ed-open"
                hint="Buyers type an amount between the lowest and the highest.">
                Let buyers type an amount
              </Check>
              {p.open && (
                <div className="flex flex-wrap gap-4 pl-8">
                  <Field label="Lowest">
                    <PriceInput pence={p.open.min} onChange={v => setProduct({ open: { ...p.open, min: v ?? 0 } })} className="w-32 h-12" aria-label="Lowest amount" data-testid="vch-ed-open-min" />
                  </Field>
                  <Field label="Highest">
                    <PriceInput pence={p.open.max} onChange={v => setProduct({ open: { ...p.open, max: v ?? 0 } })} className="w-32 h-12" aria-label="Highest amount" data-testid="vch-ed-open-max" />
                  </Field>
                </div>
              )}
            </>
          )}
        </Card>

        {isItem && <ItemCover item={p.item} setItem={setItem} catalog={catalog} savedRate={design.kind === 'item' ? design.product.item?.vat_rate : null} />}
      </ReadOnlyFieldset>

      {/* Outside the read-only fieldset: a disabled fieldset disables every
          button in it, and View must still be able to tap Look at the card. */}
      <TheCard id={id} design={design} catalog={catalog} dirty={dirty} canManage={canManage} />

      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Card title="How long it lasts" icon={CalendarClock} testId="vch-ed-validity">
          <Field label="Months" hint={'From ' + VALIDITY_MIN + ' to ' + VALIDITY_MAX + ', from when it is sold, or from the day a gift is sent if that is later.'}>
            <IntInput value={p.validity_months} min={VALIDITY_MIN} max={VALIDITY_MAX} onChange={v => setProduct({ validity_months: v })}
              className="w-28" aria-label="Months it lasts" data-testid="vch-ed-months" />
          </Field>
        </Card>

        <Card title="Where it can be spent" icon={MapPin} testId="vch-ed-venues">
          <Segmented value={p.venue_ids ? 'some' : 'all'} testid="vch-ed-venue-mode" disabled={!canManage}
            options={[{ value: 'all', label: 'Every venue' }, { value: 'some', label: 'Chosen venues' }]}
            onChange={v => setProduct({ venue_ids: v === 'all' ? null : (p.venue_ids || []) })} />
          {p.venue_ids && (
            <div className="grid gap-1 sm:grid-cols-2" data-testid="vch-ed-venue-list">
              {(catalog?.venues || []).map(v => (
                <Check key={v.id} checked={p.venue_ids.includes(v.id)} disabled={!canManage}
                  onChange={on => setProduct({ venue_ids: on ? [...p.venue_ids, v.id] : p.venue_ids.filter(x => x !== v.id) })}>
                  {v.name}
                </Check>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {p.venue_ids ? 'Only the venues ticked. A venue you open later isn\'t included until you tick it.' : 'Every venue includes venues you open later.'}
          </p>
        </Card>

        <Card title="Where it is sold and spent" icon={Store} testId="vch-ed-channels">
          <div className="grid gap-4 sm:grid-cols-2">
            <div role="group" aria-label="Sold">
              <p className="text-xs font-medium text-muted-foreground mb-1">Sold</p>
              {Object.entries(SELL_WORDS).map(([k, label]) => (
                <Check key={k} checked={p.sell[k]} onChange={on => setProduct({ sell: { ...p.sell, [k]: on } })} testId={'vch-ed-sell-' + k}
                  hint={k === 'web' ? 'Your website\'s voucher shop.' : k === 'till' ? 'Sold at the till, and printed cards activated there.' : 'Issued from the office, paid outside Macaroonie.'}>
                  {label}
                </Check>
              ))}
            </div>
            <div role="group" aria-label="Spent">
              <p className="text-xs font-medium text-muted-foreground mb-1">Spent</p>
              {Object.entries(SPEND_WORDS).map(([k, label]) => (
                <Check key={k} checked={p.spend[k]} disabled={isItem && k !== 'till'} testId={'vch-ed-spend-' + k}
                  onChange={on => setProduct({ spend: { ...p.spend, [k]: on } })}>
                  {label}
                </Check>
              ))}
              {isItem && <p className="text-xs text-muted-foreground">Item vouchers are spent at the till only.</p>}
              {!isItem && <p className="text-xs text-muted-foreground">Printed cards are spent at the till only, whatever is ticked here.</p>}
            </div>
          </div>
        </Card>

        <Card title="Words" icon={FileText} testId="vch-ed-words">
          <Field label="Description" hint="Optional: shown with it on the website.">
            <textarea value={p.description} maxLength={500} rows={2} onChange={e => setProduct({ description: e.target.value })} className={textareaCls} data-testid="vch-ed-description" />
          </Field>
          <Field label="Terms" hint="Empty: the terms in Settings.">
            <textarea value={p.terms} maxLength={2000} rows={3} onChange={e => setProduct({ terms: e.target.value })} className={textareaCls} data-testid="vch-ed-terms" />
          </Field>
        </Card>
      </ReadOnlyFieldset>

      {canManage && (
        <div className="sticky bottom-0 bg-page/95 py-3 flex flex-wrap items-center gap-3 border-t">
          <button type="button" className={primaryBtn} onClick={() => save.mutate(draft)} disabled={save.isPending || !dirty || !draft.name.trim()} data-testid="vch-ed-save">
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save design
          </button>
          {saved && !dirty && <span className="text-sm text-emerald-700 inline-flex items-center gap-1" data-testid="vch-ed-saved"><CircleCheck className="w-4 h-4" /> Saved</span>}
          {dirty && <span className="text-xs text-muted-foreground">Changes not saved yet</span>}
          <div className="w-full" data-testid="vch-ed-error"><ErrorNote error={save.error} /></div>
        </div>
      )}
    </div>
  )
}

/**
 * The card as saved, with sample words, and the way into the card designer
 * (once changes here are saved). The caption names the amount the sample
 * shows, from sampleContext()'s amount_from: a design with none yet shows
 * SAMPLE_PENCE (£50) as a stand-in, and says so.
 */
function TheCard({ id, design, catalog, dirty, canManage }) {
  const navigate = useNavigate()
  const brand = useVoucherBrand()
  const item = design.kind === 'item'
  const amountWords = {
    first: item ? 'its price' : 'the first amount',
    lowest: 'the lowest amount a buyer can type',
    stand_in: showsValue(normaliseVoucherLayout(design.layout, design.kind))
      ? moneyShort(SAMPLE_PENCE) + ' as a stand-in (the design has ' + (item ? 'no price' : 'no amounts') + ' yet)'
      : (item ? 'what it buys (it has no price yet)' : 'no amount (the design has none yet, and the card shows none)'),
  }[sampleContext(design).amount_from]
  return (
    <Card title="The card" icon={Palette} testId="vch-ed-card"
      actions={(
        <button type="button" className={btn} onClick={() => navigate('/vouchers/designs/' + id)} disabled={dirty} data-testid="vch-ed-design-card">
          <Palette className="w-4 h-4" /> {canManage ? 'Design the card' : 'Look at the card'}
        </button>
      )}>
      {dirty && <p className="text-xs text-muted-foreground" data-testid="vch-ed-card-note">Save your changes to design the card.</p>}
      {design.missing_pictures > 0 && (
        <Note testId="vch-ed-missing-pictures">
          {design.missing_pictures === 1 ? 'A picture on this card was' : design.missing_pictures + ' pictures on this card were'} deleted
          from your Media library, so the card leaves {design.missing_pictures === 1 ? 'it' : 'them'} out.
          {canManage ? ' Pick another in the card designer.' : ''}
        </Note>
      )}
      <CardPreview design={design} brand={brand.data} venues={catalog?.venues} widthPx={280} testId="vch-ed-card-preview" />
      <p className="text-xs text-muted-foreground" data-testid="vch-ed-card-caption">
        A sample, marked Sample: the brand from Brand &amp; theme, {amountWords}, and a sample code and names. Each voucher
        shows its own. The same card is printed and shown on the guest&apos;s voucher page.
      </p>
    </Card>
  )
}

function BackButton({ onClick }) {
  return (
    <button type="button" className={btn} onClick={onClick} data-testid="vch-back">
      <ArrowLeft className="w-4 h-4" /> Designs
    </button>
  )
}

/** The fixed amounts, dragged into the order buyers see them; one added at a time. */
function AmountsEditor({ amounts, onChange, canManage }) {
  const [next, setNext] = useState(null)
  const rows = amounts.map(a => ({ id: 'a' + a, amount: a }))
  const add = () => {
    if (next == null || amounts.includes(next) || amounts.length >= MAX_AMOUNTS) return
    onChange([...amounts, next])
    setNext(null)
  }
  const outOfRange = next != null && (next < MIN_PENCE || next > MAX_PENCE)
  return (
    <div className="space-y-2" data-testid="vch-ed-amount-list">
      <p className="text-xs font-medium text-muted-foreground">Fixed amounts {amounts.length > 1 && canManage ? '(drag them into order)' : ''}</p>
      {amounts.length ? (
        <SortableRows items={rows} locked={!canManage} onReorder={ids => onChange(ids.map(id => Number(id.slice(1))))} renderItem={r => (
          <div className="flex items-center gap-2 min-h-[48px]">
            <span className="flex-1 text-sm font-medium tabular-nums" data-testid="vch-ed-amount">{pounds(r.amount)}</span>
            {canManage && (
              <button type="button" onClick={() => onChange(amounts.filter(a => a !== r.amount))} aria-label={'Remove ' + pounds(r.amount)}
                className="w-12 h-12 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted touch-manipulation">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )} />
      ) : (
        <p className="text-sm text-muted-foreground">No fixed amounts.</p>
      )}
      {canManage && amounts.length < MAX_AMOUNTS && (
        <div className="flex flex-wrap items-center gap-2">
          <PriceInput pence={next} onChange={setNext} className="w-32 h-12" placeholder="25.00" aria-label="Amount to add" data-testid="vch-ed-amount-new" />
          <button type="button" className={btn} onClick={add} disabled={next == null || amounts.includes(next) || outOfRange} data-testid="vch-ed-amount-add">
            <Plus className="w-4 h-4" /> Add amount
          </button>
          {outOfRange && <span className="text-xs text-amber-800">From {pounds(MIN_PENCE)} to {pounds(MAX_PENCE)}</span>}
        </div>
      )}
    </div>
  )
}

/** What an item voucher covers, and its VAT as the API worked it out at the last save. */
function ItemCover({ item, setItem, catalog, savedRate }) {
  const types = catalog?.order_types || []
  const anyType = !item.order_type_ids.length
  const toggleType = id => setItem({ order_type_ids: item.order_type_ids.includes(id) ? item.order_type_ids.filter(x => x !== id) : [...item.order_type_ids, id] })
  return (
    <Card title="What it covers" icon={Gift} testId="vch-ed-item">
      <Field label="What it buys" hint="Shown to the guest and the till, for example Afternoon tea for two.">
        <input value={item.label} maxLength={80} onChange={e => setItem({ label: e.target.value })} className={inputCls} data-testid="vch-ed-item-label" />
      </Field>
      <Field label="The dishes it covers" group hint="It takes the dish's own price off at the till; options and upgrades are paid extra. A whole section covers dishes added to it later.">
        <DishPicker catalog={catalog} allowSections itemIds={item.item_ids} sectionIds={item.section_ids} title="Dishes the voucher covers"
          onChange={v => setItem({ item_ids: v.item_ids, section_ids: v.section_ids })} />
      </Field>
      <Field label="How many" hint={'Dishes it covers, all at once (1 to ' + MAX_ITEM_QTY + ').'}>
        <IntInput value={item.qty} min={1} max={MAX_ITEM_QTY} onChange={qty => setItem({ qty })} className="w-24" aria-label="How many dishes" data-testid="vch-ed-item-qty" />
      </Field>
      <Field label="Order types it is spent on" group hint="None picked: any order type. Pick some when its dishes pay different VAT, for example eaten in and taken away.">
        <div className="flex flex-wrap gap-2" data-testid="vch-ed-item-types">
          {types.map(t => {
            const on = item.order_type_ids.includes(t.id)
            return (
              <button key={t.id} type="button" aria-pressed={on} onClick={() => toggleType(t.id)}
                className={cn('min-h-[48px] px-4 rounded-full border text-sm touch-manipulation', on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
                {t.name}
              </button>
            )
          })}
          {anyType && <span className="self-center text-xs text-muted-foreground">Any order type</span>}
        </div>
      </Field>
      <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm" data-testid="vch-ed-vat">
        {savedRate != null
          ? <>VAT <strong>{savedRate}%</strong>, worked out from your live menus and tax rates at the last save.</>
          : <>VAT not known yet: it is worked out from your live menus and tax rates when you save.</>}
        <span className="block text-xs text-muted-foreground">Its dishes must pay one rate everywhere it can be spent, or it can&apos;t be saved. An accountant should confirm how you treat vouchers.</span>
      </div>
    </Card>
  )
}
