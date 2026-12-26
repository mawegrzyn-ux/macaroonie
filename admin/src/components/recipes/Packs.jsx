// src/components/recipes/Packs.jsx
//
// The Recipes page's Packs tab (?tab=packs; inventory.franchisor-recipes,
// docs/INVENTORY.md 5.7), lazy from pages/Recipes.jsx: recipe packs this group
// gives to others (&pack=, OnePack) and gets from them (&from=, OneOffer).
// What another group wrote is drawn as plain text, never as links or markup.
// API: routes/recipePacks.js.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Copy, KeyRound, Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Check, Chip, ErrorNote, errorText, Field, IconBtn, Modal, Note, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { SEEN_BY_THEM, itemNotes } from '@shared/recipePacks.js'
import { Fold, SearchPick, Waiting, rowCls, usePageHead, usePickers } from './shared'
import { amountWords, unitLabel } from './recipeWords'

const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const many = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more)
const measured = u => (u === 'each' ? 'Counted one by one' : 'Measured in ' + unitLabel(u))
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))
const NO_ALLERGENS = 'A pack never says anything about allergens. They come from your own suppliers\' products: until you have those, a recipe\'s allergens are unknown. Anything its words claim ("nut free") is the other group\'s, and nobody here has checked it.'
const usePacks = () => { const api = useApi(); return useQuery({ queryKey: ['recipe-packs'], queryFn: () => api.get('/recipe-packs') }) }

export default function Packs({ packId, fromId, onPack, onFrom, onClose, onOpenRecipe }) {
  if (packId) return <OnePack key={packId} id={packId === 'new' ? null : packId} onMade={onPack} onClose={onClose} />
  if (fromId) return <OneOffer key={fromId} id={fromId} onClose={onClose} onOpenRecipe={onOpenRecipe} />
  return <PackList onPack={onPack} onFrom={onFrom} />
}

function Row({ title, says, chip, onClick, testid }) {
  return (
    <li>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={onClick} className={cn(rowCls, 'min-h-[64px]')} data-testid={testid}>
        <span className="flex-1 min-w-0">
          <span className="block text-base font-semibold break-words">{title}</span>
          <span className="block text-sm text-muted-foreground break-words">{says}</span>
        </span>
        {chip}
        <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
      </button>
    </li>
  )
}

const Back = ({ onClose }) => <Btn onClick={onClose} data-testid="pack-back"><ArrowLeft className="w-4 h-4" /> Packs</Btn>

function PackList({ onPack, onFrom }) {
  const { data, error, isLoading } = usePacks()
  const [code, setCode] = useState(false)
  const waiting = data?.from.filter(f => f.new || f.changed) || []
  usePageHead({ says: !data ? null : waiting.length ? list(waiting.map(f => f.name)) + (waiting.length === 1 ? ' has' : ' have') + ' something new for you.' : 'Recipes you share with other restaurant groups, and those they share with you.' })
  if (isLoading) return <Waiting />
  if (!data) return <ErrorNote error={error} />
  const { can } = data
  return (
    <>
      <ErrorNote error={error} />
      {can.practice && <Note tone="info">A practice group neither shares recipe packs nor gets them.</Note>}
      <Section title="From other groups" hint="Recipes another group shares with yours. You choose what to take, and nothing changes by itself." testid="packs-from"
        actions={can.share && !can.practice && <Btn onClick={() => setCode(true)} data-testid="pack-code-open"><KeyRound className="w-4 h-4" /> Enter a code</Btn>}>
        {data.from.length > 0 ? (
          <ul className="rounded-xl border divide-y overflow-hidden">
            {data.from.map(f => (
              <Row key={f.link_id} testid="pack-from-row" title={f.name + ', from ' + f.from} onClick={() => onFrom(f.link_id)}
                says={'Version ' + f.version + ', ' + day(f.published_at) + '. ' + (f.taken ? 'You took ' + f.taken + ' of ' + many(f.recipes, 'recipe') + '.' : many(f.recipes, 'recipe') + ', none taken yet.')}
                chip={f.changed > 0 ? <Chip tone="due">{f.changed} changed</Chip> : f.new > 0 ? <Chip tone="info">{f.new} new</Chip> : null} />
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{can.share ? 'Nobody shares a pack with you. When someone does, they give you a code to enter here.' : 'Nobody shares a pack with you. An owner or admin enters the code they give you.'}</p>}
        {data.past.length > 0 && <p className="text-sm text-muted-foreground" data-testid="packs-past">No longer shared with you: {list(data.past.map(p => p.name + ' from ' + p.from + ' (' + many(p.recipes, 'recipe') + ' still yours)'))}.</p>}
      </Section>
      <Section title="Your packs" hint="Your recipes for groups you choose, such as your franchisees. Your supplier list, prices, sales and recipe notes are never sent." testid="packs-mine"
        actions={can.share && !can.practice && <Btn onClick={() => onPack('new')} data-testid="pack-new"><Plus className="w-4 h-4" /> New pack</Btn>}>
        {data.packs.length > 0 ? (
          <ul className="rounded-xl border divide-y overflow-hidden">
            {data.packs.map(p => (
              <Row key={p.id} testid="pack-row" title={p.name} onClick={() => onPack(p.id)}
                says={(p.version ? 'Version ' + p.version + ' is out' : 'Not published yet') + '. ' + many(p.recipes, 'recipe') + ' picked, ' + (p.groups ? many(p.groups, 'group gets it', 'groups get it') : 'nobody gets it yet') + '.'} />
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{can.share ? 'You have no packs.' : 'You have no packs. An owner or admin makes them.'}</p>}
      </Section>
      {code && <EnterCode onClose={() => setCode(false)} onDone={onFrom} />}
    </>
  )
}

/** Look first, then accept: what they will see is said before the button. */
function EnterCode({ onClose, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const look = useMutation({ mutationFn: () => api.post('/recipe-packs/code', { code }) })
  const accept = useMutation({
    mutationFn: () => api.post('/recipe-packs/accept', { code }),
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['recipe-packs'] }); onDone(r.link_id) },
  })
  const found = look.data
  return (
    <Modal title="Enter a code" onClose={onClose} testid="pack-code" saving={accept.isPending} footer={found
      ? <><Btn kind="main" busy={accept.isPending} onClick={() => accept.mutate()} data-testid="pack-code-accept">Accept the pack</Btn><Btn onClick={onClose}>Not now</Btn></>
      : <Btn kind="main" busy={look.isPending} disabled={!code.trim()} onClick={() => look.mutate()} data-testid="pack-code-look">See who it is from</Btn>}>
      {!found && (
        <Field label="The code they gave you" hint="16 letters and figures. It works once.">
          <input className={cn(inputCls, 'uppercase tracking-widest')} value={code} maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH-JKLM-NPQR"
            onChange={e => { setCode(e.target.value); look.reset() }} data-testid="pack-code-input" />
        </Field>
      )}
      {found && (
        <div className="space-y-3" data-testid="pack-code-found">
          <p className="text-base font-semibold break-words">{found.name}, from {found.from}</p>
          {found.about && <p className="text-sm whitespace-pre-wrap break-words">{found.about}</p>}
          <p className="text-sm">{many(found.recipes, 'recipe')}. Accepting takes nothing yet: you pick the recipes you want next, and can stop getting the pack at any time.</p>
          <Note tone="info"><span className="font-semibold">What {found.from} will see.</span> {SEEN_BY_THEM}</Note>
        </div>
      )}
      <ErrorNote error={look.error || accept.error} />
    </Modal>
  )
}

// ── A pack from another group ─────────────────────────────────

const STATES = {
  new: ['info', 'New'], changed: ['due', 'Changed'], deleted: ['plain', 'You deleted it'], same: ['done', 'You have it'], older: ['done', 'You have a newer one'],
}
const canTake = r => ['new', 'changed', 'deleted'].includes(r.state)

function OneOffer({ id, onClose, onOpenRecipe }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: o, error, isLoading } = useQuery({ queryKey: ['recipe-pack-from', id], queryFn: () => api.get('/recipe-packs/from/' + id) })
  const { data: all, error: noAnswer } = usePacks()
  const can = all?.can || {}
  const [done, setDone] = useState(null)
  const [moved, setMoved] = useState(null)
  const [ending, setEnding] = useState(false)
  const end = useMutation({ mutationFn: () => api.post('/recipe-packs/from/' + id + '/end', {}), onSuccess: () => { qc.invalidateQueries({ queryKey: ['recipe-packs'] }); onClose() } })
  usePageHead({ title: o ? o.pack.name : 'Recipe pack', says: o ? 'From ' + o.pack.from + '. Version ' + o.pack.version + ', ' + day(o.pack.published_at) + '.' : null })
  if (isLoading) return <Waiting />
  if (!o) return <><Back onClose={onClose} /><ErrorNote error={error} /></>
  const waiting = o.items.filter(i => i.state !== 'ready')
  // Something moved while they looked: the page is read again, and says why.
  const onMoved = e => { setMoved(e); setDone(null); qc.invalidateQueries({ queryKey: ['recipe-pack-from', id] }) }
  const took = r => {
    setDone(r)
    setMoved(null)
    for (const k of ['recipe-pack-from', 'recipe-packs', 'recipes', 'recipe', 'recipe-pickers']) qc.invalidateQueries({ queryKey: [k] })
  }
  return (
    <div className="space-y-4" data-testid="pack-offer">
      <Back onClose={onClose} />
      <ErrorNote error={error || noAnswer} />
      {o.pack.about && <p className="text-sm whitespace-pre-wrap break-words">{o.pack.about}</p>}
      <Moved error={moved} />
      {done && <Done r={done} onOpenRecipe={onOpenRecipe} />}
      <Note testid="pack-allergens">{NO_ALLERGENS}</Note>
      <Matches key={'m' + o.pack.version} offer={o} waiting={waiting} canManage={!!can.take} canAdd={!!can.add_items} onMoved={onMoved}
        onSaved={r => { qc.setQueryData(['recipe-pack-from', id], r); qc.invalidateQueries({ queryKey: ['recipe-packs'] }) }} />
      <Take key={'t' + o.pack.version} offer={o} canManage={!!can.take} onTaken={took} onMoved={onMoved} onOpenRecipe={onOpenRecipe} />
      {o.gone.length > 0 && (
        <Section title="No longer in the pack" hint={o.pack.from + ' took these out. Yours stay as they are.'} testid="pack-gone">
          <div className="flex flex-wrap gap-2">{o.gone.map(r => <Btn key={r.id} onClick={() => onOpenRecipe(r.id)}>{r.name}</Btn>)}</div>
        </Section>
      )}
      <Section title="Sharing" testid="pack-sharing">
        <p className="text-sm">You accepted this pack on {day(o.accepted_at)}. {SEEN_BY_THEM}</p>
        <ErrorNote error={end.error} />
        {can.share && (ending
          ? <Ask title="Stop getting this pack?" text="The recipes you took stay yours. Nothing new arrives. To get it again you need a new code." yes="Yes, stop" onYes={() => end.mutate()} onNo={() => setEnding(false)} busy={end.isPending} testid="pack-end" />
          : <Btn onClick={() => setEnding(true)} data-testid="pack-end-open">Stop getting this pack</Btn>)}
      </Section>
    </div>
  )
}

/** Why nothing was saved, over the page as it is now (brought up to date behind it). */
function Moved({ error }) {
  const box = useRef(null)
  useEffect(() => { if (error) box.current?.scrollIntoView({ block: 'center' }) }, [error])
  return error && <div ref={box}><Note tone="late" testid="pack-moved">{errorText(error)}. This is how it is now.</Note></div>
}

function Done({ r, onOpenRecipe }) {
  const drafts = r.taken.filter(t => t.draft)
  const box = useRef(null)
  // The button was at the foot of a long page.
  useEffect(() => { box.current?.scrollIntoView({ block: 'center' }); box.current?.focus({ preventScroll: true }) }, [r])
  return (
    <div ref={box} tabIndex={-1} role="status" className="outline-none scroll-my-4">
    <Note tone="done" testid="pack-done" className="space-y-2">
      <p className="font-semibold">{many(r.taken.length, 'recipe')} taken.{drafts.length > 0 && ' ' + (drafts.length === 1 ? 'One is' : drafts.length + ' are') + ' a draft to check: open it, then set it to Live.'}</p>
      {r.reopened.length > 0 && <p>Check the allergens again: {list(r.reopened)}. Something in {r.reopened.length === 1 ? 'it' : 'them'} is unknown now (Allergens tab).</p>}
      {r.no_photo.length > 0 && <p>The photo couldn&apos;t be copied for {list(r.no_photo)}.</p>}
      <div className="flex flex-wrap gap-2">{r.taken.map(t => <Btn key={t.id} onClick={() => onOpenRecipe(t.id)}>{t.name}</Btn>)}</div>
    </Note>
    </div>
  )
}

/** Step 1: which of their items each of the pack's is. Saved by itself, so a refused take loses none of it. */
function Matches({ offer, waiting, canManage, canAdd, onSaved, onMoved }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers, error: noItems } = usePickers()
  const items = useMemo(() => (pickers?.items || []).filter(i => i.is_active !== false), [pickers])
  const byId = useMemo(() => new Map(items.map(i => [i.id, i])), [items])
  const [open, setOpen] = useState(false)
  // key -> { item_id, yield_from }: only what a person touched; the rest is as the page suggests.
  const [mine, setMine] = useState({})
  const at = i => ({ item_id: i.own?.id ?? null, yield_from: i.yield_from ?? null, ...mine[i.key] })
  const shown = open ? offer.items : waiting
  const ready = i => {
    const m = at(i)
    const own = byId.get(m.item_id)
    return own && (!itemNotes(i, own).yields || m.yield_from) ? { key: i.key, stamp: i.stamp, item_id: own.id, own_name: own.name, yield_from: itemNotes(i, own).yields ? m.yield_from : null } : null
  }
  const matches = offer.items.filter(i => i.state !== 'ready' || mine[i.key]).map(ready).filter(Boolean)
  const save = useMutation({ mutationFn: () => api.put('/recipe-packs/from/' + offerId(offer) + '/items', { matches }), onSuccess: r => { setMine({}); onSaved(r) }, onError: e => { if (e.status === 409) { qc.invalidateQueries({ queryKey: ['recipe-pickers'] }); onMoved(e) } } })
  const missing = waiting.filter(i => !at(i).item_id)
  const [adding, setAdding] = useState(null)
  // Each through the Items and prices page's own route, one after another: what was added stays if one fails.
  const add = useMutation({
    mutationFn: async which => {
      const made = {}
      try {
        for (const [n, i] of which.entries()) {
          setAdding(which.length > 1 ? n + 1 : null)
          const it = await api.post('/inventory/items', { name: i.name, base_unit: i.base_unit, yield_pct: i.yield_pct, ...(i.each_weight_g ? { each_weight_g: i.each_weight_g } : {}) })
          made[i.key] = { item_id: it.id, yield_from: null }
        }
      } finally {
        setAdding(null)
        if (Object.keys(made).length) { await qc.invalidateQueries({ queryKey: ['recipe-pickers'] }); setMine(m => ({ ...m, ...made })) }
      }
    },
  })
  const set = (key, v) => setMine(m => ({ ...m, [key]: { ...m[key], ...v } }))
  // One the page can add under a name they have would be a second item of that name.
  const addable = i => !items.some(x => x.name.trim().toLowerCase() === i.name.trim().toLowerCase())
  const toAdd = missing.filter(addable)
  // Until their items are here, each would read as one they don't have.
  if (!pickers) return <Section title="1. Match the ingredients" testid="pack-items">{noItems ? <ErrorNote error={noItems} /> : <Waiting />}</Section>
  return (
    <Section title="1. Match the ingredients" testid="pack-items"
      hint={waiting.length ? many(waiting.length, 'item') + ' of ' + offer.items.length + ' still to match with one of yours. Check each one: a name can be the same and the product not.' : 'Every item in the pack is matched with one of yours.'}
      actions={<>
        {canManage && canAdd && toAdd.length > 1 && <Btn busy={add.isPending} disabled={save.isPending} onClick={() => add.mutate(toAdd)} data-testid="pack-add-all">{adding ? 'Adding ' + adding + ' of ' + toAdd.length : 'Add the ' + toAdd.length + ' you don\'t have'}</Btn>}
        <Btn kind="quiet" onClick={() => setOpen(v => !v)} data-testid="pack-items-all">{open ? 'Show what is left' : 'Show all ' + offer.items.length}</Btn>
      </>}>
      <ErrorNote error={add.error} />
      {shown.length > 0 && (
        <ul className="divide-y">
          {shown.map(i => (
            <Match key={i.key} i={i} value={at(i)} own={byId.get(at(i).item_id)} items={items} edit={canManage && !save.isPending && !add.isPending} touched={!!mine[i.key]}
              onChange={v => set(i.key, v)} onAdd={canAdd && addable(i) ? () => add.mutate([i]) : null} named={!addable(i)} />
          ))}
        </ul>
      )}
      {canManage && (matches.length > 0 || Object.keys(mine).length > 0) && (
        Object.keys(mine).length > 0
          ? <SaveRow dirty mutation={save} disabled={!matches.length || add.isPending} onSave={() => save.mutate()} label={'Save ' + many(matches.length, 'match', 'matches')} testid="pack-items-save" />
          // Only what the page filled in: nothing of the person's is lost by leaving, so it asks nothing.
          : <div className="space-y-2" data-testid="pack-items-save"><ErrorNote error={save.error} /><Btn kind="main" busy={save.isPending} onClick={() => save.mutate()}>{matches.length === 1 ? 'It is right: save it' : 'These ' + matches.length + ' are right: save them'}</Btn></div>
      )}
      {canManage && waiting.length > 0 && <p className="text-sm text-muted-foreground">You can save some now and the rest later. Items you add have no supplier or price yet: add those on Items and prices.</p>}
    </Section>
  )
}
const offerId = o => o.link_id

function Match({ i, value, own, items, edit, touched, onChange, onAdd, named }) {
  const notes = own && itemNotes(i, own)
  const says = i.state === 'ready' && !touched ? ['done', 'Matched'] : i.state === 'again' && !touched ? ['due', 'Changed since you matched it'] : own ? ['info', touched ? 'Not saved yet' : 'Same name: check it'] : ['due', 'Not matched']
  return (
    <li className="py-3 grid gap-x-4 gap-y-2 sm:grid-cols-2" data-testid="pack-item" data-name={i.name}>
      <div className="min-w-0">
        <p className="text-sm font-semibold break-words">{i.name}</p>
        <p className="text-sm text-muted-foreground">{measured(i.base_unit)}{i.yield_pct < 100 ? ', ' + i.yield_pct + '% usable' : ''}, in {many(i.used_in.length, 'recipe')}.</p>
        <div className="pt-1"><Chip tone={says[0]}>{says[1]}</Chip></div>
      </div>
      <div className="space-y-2 min-w-0">
        <SearchPick testid="pack-item-pick" options={items.map(x => ({ id: x.id, name: x.name, hint: measured(x.base_unit) }))} value={value.item_id} disabled={!edit}
          placeholder={'Your item for ' + i.name} onChange={id => onChange({ item_id: id, yield_from: null })} />
        {!own && edit && onAdd && <Btn onClick={onAdd} data-testid="pack-item-add"><Plus className="w-4 h-4" /> Add it to your items</Btn>}
        {!own && edit && named && <p className="text-sm">You have an item of this name, measured another way or more than once: pick the right one, or add another on Items and prices.</p>}
        {notes?.yields && (
          <Field label="How much of it is usable?" hint="Used for what these recipes cost and take off stock." group>
            <Segmented value={value.yield_from || ''} onChange={v => onChange({ item_id: value.item_id, yield_from: v })} disabled={!edit} label={'Usable part of ' + i.name} testid="pack-item-yield"
              options={[{ value: 'mine', label: 'Yours, ' + notes.yields.mine + '%' }, { value: 'pack', label: 'The pack\'s, ' + notes.yields.pack + '%' }]} />
          </Field>
        )}
        {notes?.each && (
          <p className="text-sm text-amber-800">{notes.each.pack && notes.each.mine ? 'One weighs ' + notes.each.pack + ' g in the pack and ' + notes.each.mine + ' g with you: amounts will differ.'
            : 'Counted one by one, and ' + (notes.each.pack ? 'yours doesn\'t say what one weighs (the pack\'s: ' + notes.each.pack + ' g)' : 'the pack doesn\'t say what one weighs') + ': check they are about the same size.'}</p>
        )}
      </div>
    </li>
  )
}

/** Step 2: the recipes, each with what it holds and, for a new version, what changed on both sides. */
function Take({ offer, canManage, onTaken, onMoved, onOpenRecipe }) {
  const api = useApi()
  const [picked, setPicked] = useState(new Set())
  const [live, setLive] = useState(false)
  const [asking, setAsking] = useState(false)
  const [q, setQ] = useState('')
  const byKey = new Map(offer.recipes.map(r => [r.key, r]))
  // What was ticked and can't be taken any more (taken meanwhile) goes.
  useEffect(() => { setPicked(p => new Set([...p].filter(k => byKey.has(k) && canTake(byKey.get(k))))) }, [offer]) // eslint-disable-line react-hooks/exhaustive-deps
  const flip = r => { setLive(false); setPicked(p => {
    const n = new Set(p)
    if (n.has(r.key)) { n.delete(r.key); for (const x of offer.recipes) if (x.needs.includes(r.key)) n.delete(x.key) } else { n.add(r.key); r.needs.forEach(k => n.add(k)) }
    return n
  }) }
  const chosen = offer.recipes.filter(r => picked.has(r.key))
  const stuck = r => [...new Set([...r.waiting, ...r.needs.flatMap(k => byKey.get(k).waiting)])]
  const blocked = r => r.problems.length > 0 || r.needs.some(k => byKey.get(k).problems.length > 0) || stuck(r).length > 0
  const can = offer.recipes.filter(r => canTake(r) && !blocked(r))
  const fresh = can.filter(r => r.state !== 'deleted')
  const loses = chosen.filter(r => r.own && r.yours.length)
  const newOnes = chosen.filter(r => !r.own)
  const take = useMutation({
    mutationFn: () => api.post('/recipe-packs/from/' + offerId(offer) + '/take', { version: offer.pack.version, live, recipes: chosen.map(r => ({ key: r.key, stamp: r.stamp })) }),
    onSuccess: r => { setPicked(new Set()); setLive(false); onTaken(r) },
    onError: e => { if (e.status === 409) onMoved(e) },
    onSettled: () => setAsking(false),
  })
  const go = () => (loses.length ? setAsking(true) : take.mutate())
  const order = { changed: 0, new: 1, deleted: 2, older: 3, same: 4 }
  const sorted = [...offer.recipes].sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name))
  const open = sorted.filter(canTake)
  const words = q.trim().toLowerCase()
  const groups = [['open', open.filter(r => !words || r.name.toLowerCase().includes(words))], ['have', sorted.filter(r => !canTake(r))]]
  return (
    <Section title="2. Take the recipes you want" testid="pack-recipes" hint="They become your own. Prep recipes a dish needs come with it."
      actions={canManage && fresh.length > 1 && <Btn onClick={() => { setLive(false); setPicked(new Set(fresh.flatMap(r => [r.key, ...r.needs]))) }} data-testid="pack-pick-all">Tick all {fresh.length}</Btn>}>
      {open.length > 8 && <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Search these recipes" aria-label="Search these recipes" data-testid="pack-search" />}
      {!open.length && <p className="text-sm">You have everything in this version.</p>}
      {groups.map(([id, rows]) => rows.length > 0 && <Shown key={id} id={id} n={rows.length}><ul className="rounded-xl border divide-y overflow-hidden bg-background">
        {rows.map(r => (
          <li key={r.key} className="px-4 py-2 space-y-2" data-testid="pack-recipe" data-name={r.name} data-state={r.state}>
            <div className="flex items-start gap-3">
              {canManage && canTake(r)
                ? <Check className="flex-1 min-w-0" checked={picked.has(r.key)} onChange={() => flip(r)} disabled={(blocked(r) && !picked.has(r.key)) || take.isPending} label={r.name} hint={rowSays(r, byKey, offer.pack.name)} testid="pack-tick" />
                : <div className="flex-1 min-w-0 py-2 text-sm"><p className="font-medium break-words">{r.name}</p><p className="text-xs text-muted-foreground">{rowSays(r, byKey, offer.pack.name)}</p></div>}
              <div className="py-2 shrink-0"><Chip tone={STATES[r.state][0]}>{STATES[r.state][1]}</Chip></div>
            </div>
            {canTake(r) && stuck(r).length > 0 && <p className="text-sm text-amber-800">Match {list(stuck(r).slice(0, 4).map(k => offer.items.find(i => i.key === k).name))}{stuck(r).length > 4 ? ' and ' + (stuck(r).length - 4) + ' more' : ''} first.</p>}
            {r.problems.map(p => <p key={p} className="text-sm text-red-700">{p}.</p>)}
            {r.changes.length > 0 && <Changes title="Changed in the pack since you took it" lines={r.changes} testid="pack-changes" />}
            {r.own && r.yours.length > 0 && <Changes title={canTake(r) ? 'You changed these yourself. Taking it replaces them' : 'You changed these yourself'} lines={r.yours} warn={canTake(r)} testid="pack-yours" />}
            {r.shelf_life_note && <p className="text-sm">{r.shelf_life_note}.</p>}
            {r.used_by.length > 0 && <p className="text-sm">Your recipes that use it change too: {list(r.used_by)}.</p>}
            {r.own?.live && r.needs.some(k => !byKey.get(k).own) && !live && <p className="text-sm text-amber-800">It is live and gets a new prep recipe. Until that one is checked and live, its cost and allergens are not complete.</p>}
            <Fold id={'pack-r-' + r.key} className="border bg-background" title="What is in it" says={many(r.lines.length, 'ingredient') + (r.method ? ', with a method' : '') + (r.has_photo ? ', with a photo' : '')} testid="pack-recipe-fold">
              <Contents r={r} />
              {r.own && <Btn onClick={() => onOpenRecipe(r.own.id)}>Open yours</Btn>}
            </Fold>
          </li>
        ))}
      </ul></Shown>)}
      {canManage && open.length > 0 && (
        <div className="space-y-3">
          {newOnes.length > 0 && <Check checked={live} onChange={setLive} label="I have checked the new ones: make them live now" hint="Otherwise they come as drafts, and count as not checked until you set each one to Live." testid="pack-live" />}
          <ErrorNote error={take.error} />
          {asking ? (
            <Ask title={'Replace what you changed in ' + list(loses.map(r => r.own.name)) + '?'} text={'The pack\'s ingredients, amounts, portions or batch size and method' + (loses.some(r => r.has_photo) ? ', and its photo,' : '') + ' take the place of yours. What the words and amounts were before is kept on the recipe, to look at.'} yes="Yes, take them"
              onYes={() => take.mutate()} onNo={() => setAsking(false)} busy={take.isPending} testid="pack-take-ask" />
          ) : <Btn kind={offer.items.some(i => i.state !== 'ready') ? 'next' : 'main'} busy={take.isPending} disabled={!chosen.length} onClick={go} data-testid="pack-take">{chosen.length ? 'Take ' + many(chosen.length, 'recipe') : 'Take recipes'}</Btn>}
        </div>
      )}
    </Section>
  )
}

/** What there is to take stands open; what they have already is folded, so the button stays near. */
function Shown({ id, n, children }) {
  return id === 'open' ? children : <Fold id="pack-have" title={'You have ' + many(n, 'recipe') + ' as in this version'} says="Nothing to do" className="border bg-background" testid="pack-have">{children}</Fold>
}

function rowSays(r, byKey, pack) {
  const bits = [r.kind === 'prep' ? 'Prep recipe, makes ' + amountWords(r.makes.qty, r.makes.unit) : 'Dish, ' + amountWords(r.makes.qty || 1, 'portion')]
  if (r.own) bits.push('yours is from version ' + r.own.version + (r.own.pack !== pack ? ' of ' + r.own.pack : '') + (r.own.name !== r.name ? ' and called ' + r.own.name : ''))
  if (r.comes_as) bits.push('you have a recipe of this name, so it comes as ' + r.comes_as)
  if (canTake(r) && r.needs.length) bits.push('comes with ' + list(r.needs.map(k => byKey.get(k).name)))
  return bits.join('; ')
}

function Changes({ title, lines, warn, testid }) {
  return (
    <div className={cn('rounded-lg px-3 py-2 text-sm', warn ? 'bg-amber-50 text-amber-900' : 'bg-muted')} data-testid={testid}>
      <p className="font-semibold">{title}</p>
      <ul className="list-disc pl-5">{lines.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
    </div>
  )
}

/** Another group's recipe, or one of this group's as another will see it: plain text only. */
function Contents({ r }) {
  return (
    <div className="space-y-3 text-sm" data-testid="pack-contents">
      <p>{[r.kind === 'prep' ? 'Prep recipe, makes ' + amountWords(r.makes.qty, r.makes.unit) : 'Dish, ' + amountWords(r.makes.qty || 1, 'portion'), r.category ? 'category ' + r.category : null].filter(Boolean).join(', ')}.</p>
      <ul className="space-y-1">{r.lines.map((l, i) => <li key={i} className="break-words"><span className="font-medium tabular-nums">{l.amount}</span> {l.name}{l.prep ? ' (prep recipe)' : ''}{l.yield_pct ? ', ' + l.yield_pct + '% usable' : ''}{l.note ? <span className="text-muted-foreground">, {l.note}</span> : null}</li>)}</ul>
      <p className="text-muted-foreground">{[r.makes.loss_pct ? 'Loses ' + r.makes.loss_pct + '% in cooking' : null, r.shelf_life_hours ? 'keeps for ' + many(r.shelf_life_hours, 'hour') : null, r.has_photo ? 'has a photo' : 'no photo'].filter(Boolean).join(', ')}.</p>
      {r.method && <p className="whitespace-pre-wrap break-words">{r.method}</p>}
    </div>
  )
}

// ── One of this group's packs ─────────────────────────────────

function OnePack({ id, onMade, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: p, error } = useQuery({ queryKey: ['recipe-pack', id], queryFn: () => api.get('/recipe-packs/' + id), enabled: !!id })
  const { data: all, error: noAnswer } = usePacks()
  const edit = !!all?.can.share && !all.can.practice
  const { data: recipes } = useQuery({ queryKey: ['recipes', '', 'standard', 'on'], queryFn: () => api.get('/recipes?active=on') })
  const stored = useMemo(() => (p ? { name: p.name, about: p.about || '', ids: p.recipe_ids } : { name: '', about: '', ids: [] }), [p])
  const [form, setForm] = useState(stored)
  const [moved, setMoved] = useState(null)
  // What is saved, once it is another: a code made or a publish reads the pack again and leaves the form alone.
  const savedAs = JSON.stringify(stored)
  useEffect(() => { setForm(JSON.parse(savedAs)) }, [savedAs])
  const same = form.name === stored.name && form.about === stored.about && form.ids.length === stored.ids.length && form.ids.every(x => stored.ids.includes(x))
  const again = () => { qc.invalidateQueries({ queryKey: ['recipe-pack', id] }); qc.invalidateQueries({ queryKey: ['recipe-packs'] }) }
  const save = useMutation({
    mutationFn: () => { const b = { name: form.name.trim(), about: form.about.trim() || null, recipe_ids: form.ids }; return id ? api.put('/recipe-packs/' + id, b) : api.post('/recipe-packs', b) },
    onSuccess: r => { again(); if (!id) onMade(r.id) },
  })
  const names = new Map([...(p?.recipes || []), ...(recipes?.recipes || [])].map(r => [r.id, r]))
  usePageHead({ title: id ? p?.name || 'Recipe pack' : 'New pack', says: !p ? 'Name it and pick the recipes. Nobody sees anything until you publish it and give them a code.' : p.versions.length ? 'Version ' + p.versions[0].number + ' went out on ' + day(p.versions[0].published_at) + (p.changed ? '. What you changed since hasn\'t gone out.' : ', and nothing has changed since.') : 'Not published yet: nobody can see it.' })
  if (id && !p) return <><Back onClose={onClose} />{error ? <ErrorNote error={error} /> : <Waiting />}</>
  const auto = (p?.recipes || []).filter(r => !r.picked)
  return (
    <div className="space-y-4" data-testid="pack-page">
      <Back onClose={onClose} />
      <ErrorNote error={error || noAnswer} />
      {all && !edit && <p className="text-sm">{all.can.practice ? 'A practice group doesn\'t share packs.' : 'An owner or admin changes this.'}</p>}
      <Section title="What is in it" testid="pack-form">
        <Field label="Name" hint="The other group sees it."><input className={inputCls} value={form.name} maxLength={100} disabled={!edit} onChange={e => setForm({ ...form, name: e.target.value })} data-testid="pack-name" /></Field>
        <Field label="About it" hint="Optional. The other group sees it."><textarea rows={3} className={cn(inputCls, 'h-auto py-2')} value={form.about} maxLength={1000} disabled={!edit} onChange={e => setForm({ ...form, about: e.target.value })} /></Field>
        <Field label={'Recipes (' + form.ids.length + ')'} hint="Prep recipes they use come with them." group>
          <div className="space-y-2">
            {edit && <SearchPick testid="pack-recipe-pick" placeholder="Search your recipes to add one" value={null} options={(recipes?.recipes || []).filter(r => !form.ids.includes(r.id)).map(r => ({ id: r.id, name: r.name, hint: r.status === 'draft' ? 'Draft' : r.kind === 'prep' ? 'Prep recipe' : 'Dish' }))}
              onChange={x => x && setForm(f => ({ ...f, ids: [...f.ids, x] }))} />}
            {form.ids.length > 0 && (
              <ul className="rounded-xl border divide-y overflow-hidden" data-testid="pack-picked">
                {form.ids.map(x => (
                  <li key={x} className="flex items-center gap-2 pl-4 min-h-[48px]">
                    <span className="flex-1 text-sm break-words">{names.get(x)?.name || 'A recipe'}</span>
                    {edit && <IconBtn icon={X} label={'Take ' + (names.get(x)?.name || 'it') + ' out'} onClick={() => setForm(f => ({ ...f, ids: f.ids.filter(y => y !== x) }))} />}
                  </li>
                ))}
              </ul>
            )}
            {auto.length > 0 && same && <p className="text-sm text-muted-foreground">Coming with them: {list(auto.map(r => r.name))}.</p>}
          </div>
        </Field>
        {edit && <SaveRow dirty={!same} mutation={save} disabled={!form.name.trim()} onSave={() => save.mutate()} label={id ? 'Save' : 'Make the pack'} testid="pack-save" />}
      </Section>
      <Moved error={moved} />
      {p && <Publish key={p.stamp} p={p} edit={edit} dirty={!same} onDone={again} onMoved={setMoved} />}
      {p && edit && <WhoGets p={p} onDone={again} />}
      {p && edit && <DeletePack p={p} onGone={() => { qc.invalidateQueries({ queryKey: ['recipe-packs'] }); onClose() }} />}
    </div>
  )
}

function Publish({ p, edit, dirty, onDone, onMoved }) {
  const api = useApi()
  const [read, setRead] = useState(false)
  const publish = useMutation({ mutationFn: () => api.post('/recipe-packs/' + p.id + '/publish', { stamp: p.stamp, read }), onSuccess: () => { onMoved(null); onDone() }, onError: e => { if (e.status === 409) { onMoved(e); onDone() } } })
  const next = (p.versions[0]?.number || 0) + 1
  return (
    <Section title={p.changed ? 'Publish version ' + next : 'Published'} testid="pack-publish" hint="A version is a copy. Later changes to your recipes stay with you until you publish again. Nobody is sent a message: tell your franchisees to look at their Packs tab.">
      {p.problems.length > 0 && (
        <Note testid="pack-problems"><p className="font-semibold">Put these right before it can go out</p><ul className="list-disc pl-5">{p.problems.map((x, i) => <li key={i}>{x.recipe ? x.recipe + ' ' : ''}{x.text}.</li>)}</ul></Note>
      )}
      {p.versions.length > 0 && p.changes.length > 0 && <Changes title={'Changed since version ' + p.versions[0].number} lines={p.changes.map(c => c.name + ': ' + c.text.join('; '))} testid="pack-draft-changes" />}
      {p.goes && (
        <Fold id="pack-goes" className="border bg-background" title="Exactly what goes out" says={many(p.goes.recipes.length, 'recipe') + ' and ' + many(p.goes.items.length, 'item') + '. Words you typed in names, methods and notes beside ingredients go as they are. Your supplier list, prices, allergens, sales, venues and recipe notes don\'t.'} testid="pack-goes">
          {p.goes.recipes.map((r, i) => <div key={i} className="rounded-lg border bg-background p-3 space-y-2"><p className="text-sm font-semibold">{r.name}</p><Contents r={r} /></div>)}
          <p className="text-sm">Items, with what each is measured in, how much of it is usable and what one weighs, where you say: {p.goes.items.map(i => i.name + ' (' + unitLabel(i.base_unit) + (i.yield_pct < 100 ? ', ' + i.yield_pct + '% usable' : '') + (i.each_weight_g ? ', ' + i.each_weight_g + ' g each' : '') + ')').join(', ')}.</p>
        </Fold>
      )}
      {p.changed && p.flags.length > 0 && !p.problems.length && (
        <Note testid="pack-flags">
          <p className="font-semibold">Read these first</p>
          <ul className="list-disc pl-5">{p.flags.map((f, i) => <li key={i} className="break-words">{f.where}: {f.what}{f.text ? ' ("' + f.text + '")' : ''}</li>)}</ul>
        </Note>
      )}
      {edit && p.changed && !p.problems.length && (
        <>
          {p.flags.length > 0 && <Check checked={read} onChange={setRead} label="I have read them, and they can go out" testid="pack-read" />}
          <ErrorNote error={publish.error} />
          {dirty && <p className="text-sm text-amber-800">Save what you changed above first.</p>}
          <Btn kind="next" busy={publish.isPending} disabled={dirty || (p.flags.length > 0 && !read)} onClick={() => publish.mutate()} data-testid="pack-publish-go">Publish version {next}</Btn>
        </>
      )}
    </Section>
  )
}

function linkSays(l) {
  if (l.ended_at) return 'Ended on ' + day(l.ended_at) + (l.ended_by === 'them' ? ' by them' : ' by you')
  if (l.accepted_at) return 'Gets it since ' + day(l.accepted_at)
  return new Date(l.code_expires_at) < new Date() ? 'The code is too old. Take it back and make another' : 'Waiting: the code works until ' + day(l.code_expires_at)
}

function WhoGets({ p, onDone }) {
  const api = useApi()
  const [label, setLabel] = useState('')
  const [made, setMade] = useState(null)
  const [ending, setEnding] = useState(null)
  const [copied, setCopied] = useState(false)
  const make = useMutation({ mutationFn: () => api.post('/recipe-packs/' + p.id + '/links', { label: label.trim() }), onSuccess: r => { setMade(r); setLabel(''); setCopied(false); onDone() } })
  const end = useMutation({ mutationFn: id => api.post('/recipe-packs/links/' + id + '/end', {}), onSuccess: () => { setEnding(null); onDone() } })
  return (
    <Section title="Who gets it" testid="pack-links" hint="One code for each group. An owner or admin there enters it on Recipes, Packs. You see their group's name and the day they accepted, not which recipes they take.">
      {p.links.length > 0 && (
        <ul className="rounded-xl border divide-y overflow-hidden">
          {p.links.map(l => (
            <li key={l.id} className="px-4 py-2 space-y-2" data-testid="pack-link">
              <div className="flex items-center gap-3 min-h-[48px]">
                <div className="flex-1 min-w-0"><p className="text-sm font-semibold break-words">{l.group ? l.group + (l.group !== l.label ? ' (' + l.label + ')' : '') : l.label}</p><p className="text-sm text-muted-foreground">{linkSays(l)}</p></div>
                {!l.ended_at && ending !== l.id && <Btn onClick={() => setEnding(l.id)} data-testid="pack-link-end">{l.accepted_at ? 'Stop sharing' : 'Take the code back'}</Btn>}
              </div>
              {ending === l.id && <Ask title={l.accepted_at ? 'Stop sharing with ' + (l.group || l.label) + '?' : 'Take the code for ' + l.label + ' back?'} text={l.accepted_at ? 'They get nothing new. The recipes they took stay theirs.' : 'It stops working at once.'} yes={l.accepted_at ? 'Yes, stop sharing' : 'Yes, take it back'}
                onYes={() => end.mutate(l.id)} onNo={() => setEnding(null)} busy={end.isPending} error={end.error} testid="pack-link-ask" />}
            </li>
          ))}
        </ul>
      )}
      {p.versions.length ? (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Who is it for?" hint="Only you see this." className="flex-1 min-w-[14rem]"><input className={inputCls} value={label} maxLength={100} placeholder="Leeds franchisee" onChange={e => setLabel(e.target.value)} data-testid="pack-link-label" /></Field>
          <Btn busy={make.isPending} disabled={!label.trim()} onClick={() => make.mutate()} data-testid="pack-link-make"><KeyRound className="w-4 h-4" /> Make a code</Btn>
        </div>
      ) : <p className="text-sm text-muted-foreground">Publish the pack first, then make a code for each group.</p>}
      <ErrorNote error={make.error} />
      {made && (
        <Modal title={'The code for ' + made.label} onClose={() => setMade(null)} losing="the code, which is shown only now" testid="pack-made" footer={<Btn kind="main" onClick={() => setMade(null)}>I have passed it on</Btn>}>
          <p className="text-2xl font-bold tracking-widest tabular-nums break-words select-all" data-testid="pack-made-code">{made.code}</p>
          <Btn onClick={() => navigator.clipboard?.writeText(made.code).then(() => setCopied(true)).catch(() => {})}><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy it'}</Btn>
          <p className="text-sm">Give it only to {made.label}, yourself: Macaroonie sends it to nobody. It works once, until {day(made.code_expires_at)}, and isn&apos;t shown again. Once it is used, check here that the group&apos;s name is the one you meant.</p>
        </Modal>
      )}
    </Section>
  )
}

function DeletePack({ p, onGone }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const del = useMutation({ mutationFn: () => api.delete('/recipe-packs/' + p.id), onSuccess: onGone })
  return asking
    ? <Ask title={'Delete ' + p.name + '?'} text="Your recipes stay. Its versions and any code not used yet go." yes="Yes, delete" onYes={() => del.mutate()} onNo={() => setAsking(false)} busy={del.isPending} error={del.error} testid="pack-delete" />
    : <Btn onClick={() => setAsking(true)} data-testid="pack-delete-open">Delete the pack</Btn>
}
