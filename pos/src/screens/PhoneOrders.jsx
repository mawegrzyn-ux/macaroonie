// Phone orders (docs/TEXT_MESSAGES.md 5): the ones waiting for payment and the
// rest of today's, and a new one: dishes from the online menu, who it is for, and
// a text with a link to pay. What is typed stays on the till until it is sent or
// cancelled, also when the till goes to another page or offline.

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Pencil, Phone, Plus, Search, Send, X } from 'lucide-react'
import { priceLine } from '@shared/orderPricing.js'
import { countParts } from '@shared/combos.js'
import { ulid } from '@shared/pos/ids.js'
import { phoneCall, toast, useTill } from '../lib/store.js'
import { cx, useApproval, useTick } from '../components/ui.jsx'
import { useNarrow } from '../lib/tillLayout.js'
import PhoneDish, { addsAtOnce } from '../components/PhoneDish.jsx'
import { EMPTY, changeText, clock, formOf, loadPhoneOrders, missing, money, stateWords, textWords, toBody, usePhoneOrders, whenText } from '../lib/phoneOrders.js'

let kept = null   // the order being taken, over a change of page
const TONES = { warn: 'bg-warn-soft text-warn', ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', plain: 'bg-page text-muted' }

export default function PhoneOrders() {
  const [form, setForm] = useState(kept)
  // Each change makes it another order for the server; sent twice unchanged (no answer the first time) it is one.
  const put = f => { kept = f && { ...f, key: ulid() }; setForm(kept) }
  return form ? <Take form={form} onChange={fn => put(fn(kept))} onDone={() => { put(null); loadPhoneOrders() }} /> : <List onNew={() => put(EMPTY)} onChange={o => put(formOf(o))} />
}

// ── Today's ──────────────────────────────────────────────────

function List({ onNew, onChange }) {
  const { config, staff, online } = useTill()
  const orders = usePhoneOrders()
  const allow = useApproval()
  const [asking, setAsking] = useState(null)   // the order whose Cancel was tapped once
  const [busy, setBusy] = useState(null)
  useTick(15000)
  useEffect(() => { loadPhoneOrders() }, [])
  const tz = config.venue?.timezone
  const start = async fn => { const by = await allow('phone_orders', null, 'Taking phone orders.'); if (by !== false) fn(by) }
  const act = async (o, what) => {
    const by = await allow('phone_orders', null, what === 'send' ? 'Sending the link again.' : 'Cancelling a phone order.')
    if (by === false) return
    setBusy(o.id)
    const r = await phoneCall('post', '/' + o.id + '/' + what, { staff_id: staff.id, approved_by: by })
    setBusy(null); setAsking(null)
    if (!r.ok) toast(r.error, 'bad')
    else if (what === 'send') toast(r.practice_link ? 'Practice: no text goes out. ' + r.practice_link : 'The link is on its way again', 'ok', r.practice_link ? 20000 : undefined)
    loadPhoneOrders()
  }
  return (
    <div className="h-full overflow-y-auto p-4" data-testid="phone-orders">
      <div className="max-w-4xl mx-auto space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold flex-1">Phone orders</h1>
          <button className="btn btn-primary h-14 text-lg" onClick={() => start(onNew)} disabled={!online} data-testid="phone-new"><Plus size={20} /> New phone order</button>
        </div>
        {!online && <div className="card p-4 text-bad font-semibold">No internet: phone orders need it to text the link and to hear about the payment.</div>}
        {!orders && online && <Loader2 className="animate-spin text-muted" aria-label="Loading" />}
        {orders?.length === 0 && <div className="card p-6 text-muted">None today. Take one while the guest is on the phone: they get a text with a link to pay, and it goes to the kitchen once they have paid.</div>}
        {orders?.map(o => {
          const s = stateWords(o, tz)
          const t = o.state === 'waiting' ? textWords(o) : null
          return (
            <div key={o.id} className="card p-4 flex flex-wrap items-center gap-3" data-testid="phone-order" data-state={o.state}>
              <div className="flex-1 min-w-[15rem]">
                <div className="text-lg"><strong>{o.guest_name}</strong>, {money(o.total_pence)}</div>
                <div className="text-sm text-muted">{whenText(o, tz)}. {o.guest_phone}</div>
                {o.guest_change && <div className="text-sm font-semibold" data-testid="phone-guest-change">{changeText(o)}</div>}
                {t && <div className={cx('text-sm font-semibold', t.bad ? 'text-bad' : 'text-muted')}>{t.text}</div>}
              </div>
              <span className={cx('rounded-full px-3 py-1.5 text-sm font-bold', TONES[s.tone])}>{s.label}</span>
              {asking === o.id ? (
                <div className="flex gap-2 items-center"><span className="text-sm font-semibold">Cancel it? The link stops.</span>
                  <button className="btn btn-bad" disabled={busy === o.id} onClick={() => act(o, 'cancel')} data-testid="phone-cancel-yes">Yes, cancel</button><button className="btn" onClick={() => setAsking(null)}>Keep it</button></div>
              ) : o.state === 'waiting' ? (
                <div className="flex gap-2">
                  <button className="btn" disabled={!online || busy === o.id} onClick={() => act(o, 'send')} data-testid="phone-send">Send again</button>
                  <button className="btn" disabled={!online} onClick={() => start(() => onChange(o))} data-testid="phone-change">Change</button>
                  <button className="btn" disabled={!online} onClick={() => setAsking(o.id)} data-testid="phone-cancel">Cancel</button>
                </div>
              ) : o.state === 'over' && !(o.paid_pence > o.refunded_pence) && <button className="btn" disabled={!online} onClick={() => start(() => onChange(o))} data-testid="phone-again">Send a new link</button>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Taking one ───────────────────────────────────────────────

const F = ({ label, children, className }) => <label className={cx('block', className)}><span className="label">{label}</span><div className="mt-1">{children}</div></label>

function Take({ form: f, onChange, onDone }) {
  const { staff, online } = useTill()
  const typed = !!(f.lines.length || f.name || f.phone)
  const allow = useApproval()
  const narrow = useNarrow()
  const set = patch => onChange(x => ({ ...x, ...patch }))
  const [menu, setMenu] = useState(null)
  const [quote, setQuote] = useState(null)
  const [part, setPart] = useState(f.lines.length ? 'guest' : 'dishes')
  const [dish, setDish] = useState(null)   // { item, line }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => { phoneCall('get', '/menu').then(r => { setMenu(m => (r.ok || !m?.ok ? r : m)); if (r.ok && !r.problem && !f.how && r.collection !== r.delivery) set({ how: r.delivery ? 'delivery' : 'collection' }) }) }, [online]) // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => Object.fromEntries((menu?.menus || []).flatMap(m => m.sections.flatMap(s => s.items.map(i => [i.id, i])))), [menu])
  const ctx = useMemo(() => ({ itemsById: { ...(menu?.parts || {}), ...items }, sectionItems: menu?.section_items || {} }), [menu, items])

  // What it costs, from the server, a moment after the last change.
  const asked = JSON.stringify([f.lines, f.how, f.how === 'delivery' ? f.postcode : ''])
  useEffect(() => {
    if (!f.lines.length) { setQuote(null); return undefined }
    let live = true
    const t = setTimeout(async () => {
      const r = await phoneCall('post', '/quote', { lines: f.lines.map(({ key: _k, ...l }) => l), fulfilment: f.how || 'collection', postcode: f.how === 'delivery' ? f.postcode.slice(0, 12) : undefined })
      if (live) setQuote(r.ok ? { ...r, of: asked } : { of: asked, errors: [{ error: r.error }] })
    }, 350)
    return () => { live = false; clearTimeout(t) }
  }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = quote?.of === asked
  const left = missing(f, menu, quote)

  const add = line => {
    onChange(x => ({ ...x, lines: dish?.line ? x.lines.map(l => (l.key === dish.line.key ? { ...line, key: l.key } : l)) : [...x.lines, { ...line, key: Math.max(0, ...x.lines.map(l => l.key)) + 1 }] }))
    setDish(null)
  }
  const pick = item => (addsAtOnce(item) ? add({ item_id: item.id, qty: 1, choices: {}, note: null }) : setDish({ item, line: null }))
  const send = async () => {
    const by = await allow('phone_orders', null, 'Taking phone orders.')
    if (by === false) return
    setBusy(true); setError(null)
    const r = await phoneCall('post', '', toBody(f, { staff_id: staff.id, approved_by: by, key: f.key }))
    setBusy(false)
    if (r.ok) { toast(r.practice_link ? 'Practice: no text goes out. ' + r.practice_link : 'The link is on its way to ' + f.phone, 'ok', r.practice_link ? 20000 : 4000); return onDone() }
    setError(r.error)
    if (r.code === 'slot_unavailable') set({ when: null })
    if (r.code === 'paid') { toast(r.error, 'ok', 8000); onDone() }
  }

  if (menu && (!menu.ok || menu.problem)) {
    return <div className="h-full flex items-center justify-center p-6"><div className="card p-8 max-w-md text-center space-y-4"><Phone className="mx-auto text-muted" size={36} /><div className="font-semibold">{menu.problem || menu.error}</div>{typed && <p className="text-sm text-muted">What you typed is kept until you throw it away.</p>}<button className="btn w-full" onClick={onDone}>{typed ? 'Throw it away' : 'Back'}</button></div></div>
  }
  if (!menu) return <div className="h-full flex items-center justify-center"><Loader2 className="animate-spin text-muted" aria-label="Loading" /></div>

  const order = (
    <aside className={cx('bg-white flex flex-col', narrow ? 'border-b border-line' : 'w-[360px] shrink-0 border-r border-line h-full')} data-testid="phone-basket">
      <div className="p-4 flex items-center gap-2 border-b border-line">
        <div className="font-bold text-lg flex-1">{f.replaces ? 'Change a phone order' : 'Phone order'}</div>
        {leaving ? <><button className="btn btn-bad" onClick={onDone} data-testid="phone-drop">Throw away</button><button className="btn" onClick={() => setLeaving(false)}>Keep</button></>
          : <button className="btn" onClick={() => (typed ? setLeaving(true) : onDone())} data-testid="phone-close">Cancel</button>}
      </div>
      <div className={cx('divide-y divide-line', !narrow && 'flex-1 overflow-y-auto')}>
        {!f.lines.length && <div className="p-4 text-muted">Tap the dishes they ask for.</div>}
        {f.lines.map((l, i) => {
          const item = items[l.item_id]
          const p = item ? priceLine(item, l, item.choices, ctx) : null
          const wrong = !item ? 'No longer on the menu' : item.sold_out ? 'Sold out' : !p.ok ? p.error : fresh ? quote.errors?.find(e => e.index === i)?.error : null
          const sub = p?.ok ? [...p.options.map(o => o.label), ...countParts(p.parts || []).map(({ part: x, count }) => (count > 1 ? count + ' x ' : '') + x.name)].join(', ') : ''
          return (
            <div key={l.key} className="flex items-center gap-1 pl-4" data-testid="phone-line">
              <button className="flex-1 min-w-0 text-left py-3 min-h-[56px]" disabled={!item} onClick={() => setDish({ item, line: l })}>
                <span className="font-semibold">{l.qty} x {item?.name || 'A dish'}</span> <Pencil size={13} className="inline text-muted" />
                {sub && <span className="block text-sm text-muted">{sub}</span>}{l.note && <span className="block text-sm text-muted">{l.note}</span>}
                {wrong && <span className="block text-sm text-bad font-semibold">{wrong}</span>}
              </button>
              <span className="tabular-nums font-semibold">{p?.ok ? money(p.unit_pence * l.qty) : ''}</span>
              <button className="w-12 h-12 flex items-center justify-center text-muted" aria-label={'Take off ' + (item?.name || 'the dish')} onClick={() => onChange(x => ({ ...x, lines: x.lines.filter(y => y.key !== l.key) }))}><X size={18} /></button>
            </div>
          )
        })}
        {quote?.added?.map((a, i) => <Row key={'a' + i} label={a.qty + ' x ' + a.name} pence={a.pence} />)}
        {quote?.discount_pence > 0 && <Row label="Offers" pence={-quote.discount_pence} />}
        {quote?.charges?.map((c, i) => <Row key={'c' + i} label={c.name} pence={c.pence} />)}
      </div>
      <div className="p-4 border-t border-line flex justify-between items-baseline text-2xl font-bold"><span>Total</span><span className={cx('tabular-nums', !fresh && f.lines.length && 'opacity-40')} data-testid="phone-total">{money(quote?.total_pence || 0)}</span></div>
      {!narrow && <div className="px-4 pb-4"><Switch2 part={part} setPart={setPart} /></div>}
    </aside>
  )
  return (
    <div className={cx('h-full', narrow ? 'overflow-y-auto' : 'flex')} data-testid="phone-take">
      {order}
      {narrow && <div className="p-3"><Switch2 part={part} setPart={setPart} /></div>}
      <div className={cx('flex-1 min-w-0', !narrow && 'overflow-y-auto')}>
        {part === 'dishes' ? <Dishes menu={menu} onPick={pick} /> : (
          <div className="p-4 space-y-4 max-w-3xl">
            <Guest f={f} set={set} menu={menu} quote={fresh ? quote : null} />
            {error && <div className="rounded-xl bg-bad-soft text-bad font-semibold p-3" role="alert" data-testid="phone-error">{error}</div>}
            <button className="btn btn-primary w-full h-16 text-lg" disabled={!!left || !fresh || busy || !online} onClick={send} data-testid="phone-submit">
              {busy ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />} {!online ? 'No internet: what you typed is kept' : left || (fresh ? 'Text the link to pay ' + money(quote.total_pence) : 'Adding it up')}
            </button>
            <p className="text-sm text-muted text-center">They have {menu.pay_mins} minutes to pay. Nothing is cooked before that.</p>
          </div>
        )}
      </div>
      {dish && <PhoneDish item={dish.item} line={dish.line} ctx={ctx} onAdd={add} onClose={() => setDish(null)} />}
    </div>
  )
}
const Row = ({ label, pence }) => <div className="flex justify-between px-4 py-3 text-muted font-semibold"><span>{label}</span><span className="tabular-nums">{pence < 0 ? '-' : ''}{money(Math.abs(pence))}</span></div>
const Switch2 = ({ part, setPart }) => (
  <div className="grid grid-cols-2 gap-2">{[['dishes', 'Dishes'], ['guest', 'Guest and time']].map(([k, label]) => <button key={k} className={cx('btn', part === k && 'bg-ink text-white border-ink')} aria-pressed={part === k} onClick={() => setPart(k)} data-testid={'phone-part-' + k}>{label}</button>)}</div>
)

function Dishes({ menu, onPick }) {
  const sections = menu.menus.filter(m => m.on_now || menu.menus.length === 1 || !menu.menus.some(x => x.on_now)).flatMap(m => m.sections)
  const [at, setAt] = useState(sections[0]?.id)
  const [q, setQ] = useState('')
  const term = q.trim().toLowerCase()
  const all = menu.menus.flatMap(m => m.sections)
  const list = term ? [...new Map(all.flatMap(s => s.items).map(i => [i.id, i])).values()].filter(i => (i.name + ' ' + (i.native_name || '')).toLowerCase().includes(term)) : (all.find(s => s.id === at) || sections[0])?.items || []
  return (
    <div className="p-4 space-y-3" data-testid="phone-dishes">
      <div className="relative"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input pl-10" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a dish" /></div>
      {!term && <div className="flex gap-2 scroll-x pb-1">{all.map(s => <button key={s.id} className={cx('chip shrink-0 min-h-[48px]', s.id === at && 'chip-on')} onClick={() => setAt(s.id)}>{s.title}</button>)}</div>}
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
        {list.map(i => (
          <button key={i.id} className={cx('btn flex-col items-start text-left h-auto min-h-[76px] py-2', i.sold_out && 'line-through text-muted')} disabled={i.sold_out} onClick={() => onPick(i)} data-testid="phone-dish">
            <span className="leading-tight">{i.name}</span><span className="text-sm text-muted">{i.sold_out ? 'Sold out' : (i.from_varies ? 'from ' : '') + money(i.from_pence)}</span>
          </button>
        ))}
      </div>
      {!list.length && <div className="text-muted">No dish like that on your online menu.</div>}
    </div>
  )
}

function Guest({ f, set, menu, quote }) {
  const [found, setFound] = useState(null)
  const [finding, setFinding] = useState(false)
  const t = k => ({ value: f[k], onChange: e => set({ [k]: e.target.value }), className: 'input', autoComplete: 'off', 'data-testid': 'phone-' + k })
  const find = async () => {
    setFinding(true)
    const r = await phoneCall('post', '/addresses', { postcode: f.postcode })
    setFinding(false)
    setFound(r.ok && r.addresses ? r : { error: r.off === 'limit' ? 'Today\'s address lookups are used up. Type the address.' : r.error || 'The list isn\'t there right now. Type the address.' })
  }
  const place = quote?.delivery
  return (
    <>
      {menu.collection && menu.delivery && (
        <div className="grid grid-cols-2 gap-2">{[['collection', 'Collection'], ['delivery', 'Delivery']].map(([k, label]) => <button key={k} className={cx('btn h-14 text-lg', f.how === k && 'bg-ink text-white border-ink')} aria-pressed={f.how === k} onClick={() => f.how !== k && set({ how: k, when: null })} data-testid={'phone-how-' + k}>{label}</button>)}</div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <F label="Name"><input {...t('name')} maxLength={120} /></F>
        <F label="Mobile: the link goes here"><input {...t('phone')} type="tel" inputMode="tel" maxLength={40} /></F>
      </div>
      {f.how === 'delivery' && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <F label="Postcode"><div className="flex gap-2"><input {...t('postcode')} className="input uppercase" maxLength={12} onChange={e => { set({ postcode: e.target.value }); setFound(null) }} />
                {menu.find_address && <button type="button" className="btn shrink-0" disabled={!place?.postcode || finding} onClick={find} data-testid="phone-find">Find address</button>}</div></F>
              {f.postcode.trim() && place && <div className={cx('text-sm font-semibold mt-1', place.error ? 'text-bad' : 'text-ok')} data-testid="phone-area">{place.error || 'We deliver there. Smallest order ' + money(quote.min_order_pence)}</div>}
            </div>
            <F label="Address"><input {...t('line1')} maxLength={160} placeholder="Number and street" /></F>
            <F label="Flat or building"><input {...t('line2')} maxLength={160} /></F>
            <F label="Town"><input {...t('town')} maxLength={80} /></F>
          </div>
          {found?.error && <div className="text-sm text-bad font-semibold">{found.error}</div>}
          {found?.addresses && (
            <div className="card max-h-64 overflow-y-auto divide-y divide-line" data-testid="phone-addresses">
              {!found.addresses.length && <div className="p-3 text-muted">No addresses there. Type it.</div>}
              {found.addresses.map((a, i) => <button key={i} type="button" className="w-full text-left px-4 min-h-[48px]" onClick={() => { set({ line1: a.line1, line2: a.line2, town: a.town }); setFound(null) }}>{[a.line2, a.line1, a.town].filter(Boolean).join(', ')}</button>)}
            </div>
          )}
          <F label="For the driver"><input {...t('driver')} maxLength={300} placeholder="e.g. blue door" /></F>
        </div>
      )}
      {f.how && <Times f={f} set={set} menu={menu} />}
      <div>
        <span className="label">Allergies: always ask</span>
        <div className="flex gap-2 mt-1">
          <button type="button" className={cx('btn shrink-0', f.no_allergies && 'bg-ink text-white border-ink')} aria-pressed={f.no_allergies} onClick={() => set({ no_allergies: !f.no_allergies, allergy: '' })} data-testid="phone-no-allergies">No allergies</button>
          <input {...t('allergy')} className={cx('input', f.allergy && 'border-bad')} onChange={e => set({ allergy: e.target.value, no_allergies: false })} maxLength={500} placeholder="What are they allergic to?" />
        </div>
      </div>
      <F label="Note for the kitchen"><input {...t('notes')} maxLength={500} /></F>
    </>
  )
}

/** As soon as possible, or a time of a day the venue takes orders for. */
function Times({ f, set, menu }) {
  // The day stays in the form, so a time is never sent for a day that isn't on screen.
  const day = menu.dates.some(d => d.date === f.day) ? f.day : menu.dates[0]?.date
  const [times, setTimes] = useState(null)
  const items = [...new Set(f.lines.map(l => l.item_id))].join(',')
  useEffect(() => {
    let live = true
    setTimes(null)
    if (day) phoneCall('get', '/slots?date=' + day + '&how=' + f.how + '&items=' + items + (f.replaces ? '&replaces=' + f.replaces : '')).then(r => { if (live) setTimes(r) })
    return () => { live = false }
  }, [day, f.how, items])
  // A time picked for other dishes, or that has gone: asked again.
  useEffect(() => {
    if (times?.ok && f.when && f.when !== 'asap' && !times.slots.some(s => s.at === f.when)) set({ when: null })
  }, [times]) // eslint-disable-line react-hooks/exhaustive-deps
  const today = day === menu.today
  return (
    <div className="space-y-2" data-testid="phone-times">
      <span className="label">{f.how === 'delivery' ? 'When it gets there' : 'When they collect'}</span>
      {menu.dates.length > 1 && <div className="flex gap-2 scroll-x">{menu.dates.map(d => <button key={d.date} type="button" className={cx('chip shrink-0 min-h-[48px]', d.date === day && 'chip-on')} onClick={() => { set({ day: d.date, when: null }) }}>{d.name || (d.date === menu.today ? 'Today' : new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))}</button>)}</div>}
      {!times && <Loader2 className="animate-spin text-muted" size={18} aria-label="Loading" />}
      {times && !times.ok && <div className="text-sm text-bad font-semibold">{times.error}</div>}
      {times?.ok && (
        <div className="flex flex-wrap gap-2">
          {today && times.asap?.available && <button type="button" className={cx('btn', f.when === 'asap' && 'bg-ink text-white border-ink')} aria-pressed={f.when === 'asap'} onClick={() => set({ when: 'asap' })} data-testid="phone-asap">As soon as we can: about {clock(times.asap.promised_at, menu.timezone)}</button>}
          {times.slots.map(s => <button key={s.at} type="button" className={cx('btn w-20 px-0 tabular-nums', f.when === s.at && 'bg-ink text-white border-ink')} aria-pressed={f.when === s.at} onClick={() => set({ when: s.at })} data-testid="phone-time">{s.time}</button>)}
          {!times.slots.length && !times.asap?.available && <div className="text-muted">No times left on this day.</div>}
        </div>
      )}
    </div>
  )
}
