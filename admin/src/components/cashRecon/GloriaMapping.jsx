// src/components/cashRecon/GloriaMapping.jsx
//
// Item mapping for GloriaFood (/integrations/mapping?connection=gloriafood;
// inventory.gloriafood-usage, migration 413). GloriaFood's orders name their
// dishes and options only, so what each is on our menus is a rule by its name:
// the last 30 days' names, the ones not mapped first, each with a suggested
// match to accept or another dish to pick. And for a venue with another till,
// whether its GloriaFood orders are rung up on it too (they would take stock off
// twice). API: /api/gloriafood/mapping (routes/gloriafoodMapping.js).
// The same page for Deliveroo's and Just Eat's names (source 'delivery_apps',
// migration 449): rules of their own, and the question about the till is asked
// in Cash-up settings.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check as Tick, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ErrorNote, Field, Modal, Note, Pick, SaveRow, Section, Segmented, inputCls } from '@/components/kit'

const STATES = {
  mapped: { label: 'Mapped', tone: 'done' }, by_words: { label: 'Found by its name', tone: 'done' }, ignored: { label: 'Not a sale', tone: 'plain' },
  kept: { label: 'Kept as sold', tone: 'info' }, unmapped: { label: 'Not mapped', tone: 'due' },
}
const DOES = [
  { value: 'map', label: 'On the menu' }, { value: 'keep', label: 'Keep as sold' }, { value: 'ignore', label: 'Not a sale' },
]
const DOES_SAYS = {
  dish: { map: 'Its sales take that dish\'s recipe off stock.', keep: 'It stays a sale by its own name and takes nothing off stock.', ignore: 'A gift card or a deposit, say: left out of stock and food cost altogether.' },
  option: { map: 'It does what that option\'s rule says, or adds that dish.', keep: 'It changes nothing.', ignore: 'It changes nothing.' },
}
const thing = t => (t.group_name ? t.group_name + ': ' : '') + t.name
const ruleBody = (t, venueId, action, targets = {}) => ({
  venue_id: venueId || null, what: t.what, name: t.name, group_name: t.group_name || null, action,
  target_item_id: null, target_combo_id: null, target_option_ids: [], ...targets,
})

export default function GloriaMapping({ venueId, canManage, source = 'gloriafood' }) {
  const apps = source === 'delivery_apps'
  const where = apps ? 'Deliveroo and Just Eat' : 'GloriaFood'
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null)
  const [show, setShow] = useState('open')
  const { data, isLoading, error } = useQuery({
    queryKey: ['gloriafood-mapping', source, venueId], queryFn: () => api.get('/gloriafood/mapping?source=' + source + (venueId ? '&venue_id=' + venueId : '')),
  })
  const done = () => { qc.invalidateQueries({ queryKey: ['gloriafood-mapping'] }); qc.invalidateQueries({ queryKey: ['stock'] }) }
  const save = useMutation({ mutationFn: rules => api.put('/gloriafood/mapping/rules', { source, rules }), onSuccess: done })
  const names = useMemo(() => {
    const m = new Map()
    for (const d of data?.our_dishes || []) m.set(d.id, d.name + ' (' + d.menu + ')')
    for (const o of data?.our_options || []) m.set(o.id, o.group_name + ': ' + o.label)
    return m
  }, [data])
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
  if (!data) return <ErrorNote error={error} />

  const all = [...data.dishes, ...data.options]
  const open = all.filter(t => t.state === 'unmapped')
  const sure = open.filter(t => t.suggestion?.sure)
  const venues = data.venues.filter(v => !venueId || v.venue_id === venueId)
  // A venue whose orders wait for the answer comes first; the rest are under the names.
  const asking = venues.filter(v => v.linked && v.takes === 'ask')
  const rungUp = v => <RungUp key={v.venue_id} v={v} canManage={canManage} onDone={done} />
  const target = r => (r.action !== 'map' ? '' : [r.target_combo_id || r.target_item_id, ...r.target_option_ids].filter(Boolean).map(id => names.get(id) || 'something no longer on the menu').join(' with '))
  const rows = kind => (show === 'open' ? open : all).filter(t => t.what === kind)

  return (
    <div className="space-y-4" data-testid="gloria-mapping">
      {!apps && asking.map(rungUp)}
      {apps && asking.length > 0 && (
        <Note testid="apps-asking">
          Nobody has said whether {asking.map(v => v.venue_name).join(', ')} {asking.length === 1 ? 'rings' : 'ring'} these orders up on a till too, so they take nothing off stock yet.
          {' '}<Link to="/cash-recon" className="underline">Say so in Cash-up</Link>: its settings, Deliveroo and Just Eat.
        </Note>
      )}

      <Section title={'What sells on ' + where} testid="gloria-things" bodyClass="p-0"
        hint={'Names from the orders of the last ' + data.days + ' days. One that isn\'t mapped takes nothing off stock.'}
        actions={<Segmented label="Shown" value={show} onChange={setShow} options={[{ value: 'open', label: 'Not mapped' }, { value: 'all', label: 'All' }]} />}>
        {canManage && sure.length > 0 && (
          <div className="p-4 flex flex-wrap items-center gap-3 border-b">
            <span className="flex-1 min-w-[14rem] text-sm">{sure.length === 1 ? 'One name is' : sure.length + ' names are'} the same as one of yours. Check them below first.</span>
            <Btn kind="main" busy={save.isPending} onClick={() => save.mutate(sure.map(t => ruleBody(t, venueId, 'map', t.suggestion.targets)))} data-testid="gloria-accept-sure">
              <Tick className="w-4 h-4" />Accept {sure.length === 1 ? 'it' : 'all ' + sure.length}
            </Btn>
          </div>
        )}
        <div className="px-4"><ErrorNote error={editing ? null : save.error} /></div>
        {!all.length && <p className="p-4 text-sm text-muted-foreground">No {where} orders in the last {data.days} days.</p>}
        {all.length > 0 && !open.length && show === 'open' && <p className="p-4 text-sm text-muted-foreground">Every name is mapped.</p>}
        {['dish', 'option'].map(kind => rows(kind).length > 0 && (
          <div key={kind}>
            <h3 className="px-4 pt-3 pb-1 text-sm font-extrabold">{kind === 'dish' ? 'Dishes' : 'Options'}</h3>
            <div className="divide-y">
              {rows(kind).map(t => (
                <div key={t.ref} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" data-testid="gloria-thing" data-name={t.name} data-state={t.state}>
                  <span className="flex-1 min-w-[14rem]">
                    <span className="block font-semibold">{thing(t)}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {t.qty} sold{t.rule && target(t.rule) ? '. ' + target(t.rule) : ''}{t.rule && venueId && !t.rule.venue_id ? ' (for every venue)' : ''}
                      {!t.rule && t.suggestion ? '. Could be ' + t.suggestion.label : ''}
                    </span>
                  </span>
                  <Chip tone={STATES[t.state].tone}>{STATES[t.state].label}</Chip>
                  {canManage && !t.rule && t.suggestion && <Btn busy={save.isPending && save.variables?.length === 1 && save.variables[0].name === t.name && save.variables[0].what === t.what} disabled={save.isPending} onClick={() => save.mutate([ruleBody(t, venueId, 'map', t.suggestion.targets)])}>Yes, that's it</Btn>}
                  {canManage && <Btn kind="quiet" onClick={() => { save.reset(); setEditing(t) }}>{t.rule ? 'Change' : 'Pick'}</Btn>}
                </div>
              ))}
            </div>
          </div>
        ))}
      </Section>
      {!apps && venues.filter(v => v.linked && !asking.includes(v)).map(rungUp)}
      {editing && <Edit t={editing} source={source} data={data} venueId={venueId} names={names} onClose={() => setEditing(null)} onDone={() => { done(); setEditing(null) }} />}
    </div>
  )
}

const RUNG = [{ value: 'no', label: 'No, only on GloriaFood' }, { value: 'yes', label: 'Yes, on a till as well' }]

/** Whether a venue's GloriaFood orders are rung up on a till as well: until someone says, they are taken to be only where it has no other till. */
function RungUp({ v, canManage, onDone }) {
  const api = useApi()
  const saved = v.rung_up_on_till == null ? null : v.rung_up_on_till ? 'yes' : 'no'
  const [said, setSaid] = useState(saved)
  const save = useMutation({ mutationFn: () => api.put(`/gloriafood/mapping/venues/${v.venue_id}/till`, { rung_up_on_till: said === 'yes' }), onSuccess: onDone })
  return (
    <Section title={'Are ' + v.venue_name + '\'s GloriaFood orders rung up on a till too?'} testid="gloria-till"
      hint="On any till, this one included. If they are, the till's sale already takes the stock off, so the GloriaFood order must not.">
      <div className="space-y-3">
        {v.takes === 'ask' && <Note>This venue has another till connected. Until you answer, its GloriaFood orders take nothing off stock.</Note>}
        {saved == null && v.takes === 'yes' && <p className="text-sm text-muted-foreground">Nobody has said, so they are taken to be on GloriaFood only.</p>}
        <Segmented label="Rung up on a till too" value={said} disabled={!canManage || save.isPending} options={RUNG} onChange={x => { save.reset(); setSaid(x) }} />
        {canManage && (said !== saved || save.isPending || save.isSuccess) && <SaveRow dirty={said !== saved} mutation={save} onSave={() => save.mutate()} label="Save the answer" />}
      </div>
    </Section>
  )
}

/** One name's rule: what it is on the menus, kept as sold, or no sale. */
function Edit({ t, source, data, venueId, names, onClose, onDone }) {
  const api = useApi()
  const own = t.rule && (t.rule.venue_id || '') === (venueId || '') ? t.rule : null
  const from = t.rule || null
  const [does, setDoes] = useState(from?.action || 'map')
  const [dish, setDish] = useState(from?.target_combo_id || from?.target_item_id || null)
  const [option, setOption] = useState(from?.target_option_ids?.[0] || '')
  const [find, setFind] = useState('')
  const save = useMutation({ mutationFn: rule => api.put('/gloriafood/mapping/rules', { source, rules: [rule] }), onSuccess: onDone })
  const remove = useMutation({ mutationFn: () => api.delete('/gloriafood/mapping/rules/' + own.id), onSuccess: onDone })
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const choices = [
    ...(t.what === 'option' ? data.our_options.map(o => ({ id: o.id, name: o.group_name + ': ' + o.label, hint: 'Option', option: true })) : []),
    ...data.our_dishes.filter(d => t.what === 'dish' || d.kind !== 'combo').map(d => ({ id: d.id, name: d.name, hint: d.menu + ', ' + d.section })),
  ]
  const hits = words.length ? choices.filter(c => words.every(w => (c.name + ' ' + c.hint).toLowerCase().includes(w))).slice(0, 8) : []
  const picked = dish || (t.what === 'option' ? option : null) || null
  const ours = data.our_dishes.find(d => d.id === dish)
  const sizes = t.what === 'dish' && ours && ours.kind !== 'combo' ? data.our_options.filter(o => ours.group_ids.includes(o.group_id)) : []
  const pick = c => { setFind(''); if (c.option) { setOption(c.id); setDish(null) } else { setDish(c.id); setOption('') } }
  const body = ruleBody(t, venueId, does, does !== 'map' ? {} : {
    target_item_id: dish && ours?.kind !== 'combo' ? dish : null, target_combo_id: ours?.kind === 'combo' ? dish : null, target_option_ids: option ? [option] : [],
  })
  const busy = save.isPending || remove.isPending
  return (
    <Modal title={thing(t)} onClose={onClose} saving={busy} testid="gloria-edit" footer={<>
      {own && <Btn kind="danger" busy={remove.isPending} disabled={busy} onClick={() => remove.mutate()}>Forget this</Btn>}
      <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
      <Btn kind="main" busy={save.isPending} disabled={busy || (does === 'map' && !picked)} onClick={() => save.mutate(body)} data-testid="gloria-save">Save</Btn>
    </>}>
      <div className="space-y-4">
        <Field label="What it is" group><Segmented label="What it is" value={does} onChange={setDoes} options={DOES} /></Field>
        <p className="text-sm text-muted-foreground">{DOES_SAYS[t.what][does]}</p>
        {does === 'map' && (picked ? (
          <div className="flex items-center gap-2 rounded-lg border pl-3 min-h-[48px]">
            <span className="flex-1 text-sm font-semibold" data-testid="gloria-picked">{names.get(picked) || 'Something no longer on the menu'}</span>
            <Btn kind="quiet" onClick={() => { setDish(null); setOption('') }}>Change</Btn>
          </div>
        ) : (
          <Field label={t.what === 'dish' ? 'Find it on your menus' : 'Find the option or dish'}>
            <input className={inputCls} value={find} onChange={e => setFind(e.target.value)} placeholder="Type a few letters" data-testid="gloria-find" />
          </Field>
        ))}
        {does === 'map' && !picked && hits.length > 0 && (
          <div className="space-y-1">{hits.map(c => <Btn key={c.id} className="w-full justify-between" onClick={() => pick(c)} data-testid="gloria-hit"><span>{c.name}</span><span className="text-[13px] text-muted-foreground">{c.hint}</span></Btn>)}</div>
        )}
        {does === 'map' && !picked && words.length > 0 && !hits.length && <p className="text-sm text-muted-foreground">Nothing matches.</p>}
        {does === 'map' && sizes.length > 0 && (
          <Field label="Always with" hint="When the name says a size or a choice, such as Large latte.">
            <Pick value={option} onChange={setOption} label="Always with" options={[{ value: '', label: 'Nothing' }, ...sizes.map(o => ({ value: o.id, label: o.group_name + ': ' + o.label }))]} />
          </Field>
        )}
        <p className="text-[13px] text-muted-foreground">{venueId ? 'Saved for this venue.' : 'Saved for every venue.'} Days in a closed stock period stay as they are.</p>
        <ErrorNote error={save.error || remove.error} />
      </div>
    </Modal>
  )
}
