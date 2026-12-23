// src/components/recipes/Allergens.jsx
//
// The Recipes page's Allergens tab (inventory phase 8a, migration 316;
// docs/INVENTORY.md 8.3, decision D6), lazy from pages/Recipes.jsx at
// ?tab=allergens (&check=<dish id> opens one dish's check): each food dish's
// declared allergens (the menu's draft) against what its recipes suggest at
// each venue's supplier products, dishes with open differences first. A
// check shows the suggestion and the declaration, each difference with its
// evidence (which ingredient, through which prep recipe or option, and which
// supplier's product), the ingredients whose allergens are unknown, and
// Accept (the dish's allergens changed in the menu's draft through the
// Allergen matrix's own save; publishing stays on the Menus page) or Dismiss
// with a note (it holds until the differences change). Filter by venue. A
// dish whose known ingredients agree while some aren't known is "Not all
// known", never "Agrees" (checkState() in shared/allergenCheck.js).
// The rule is shared/allergenCheck.js; API: routes/allergenChecks.js.
// RecipeSuggestion is the recipe editor's card (its own suggestion per venue).
// Phase 8b (migration 317): a check a change opened again says what changed
// ("Oyster sauce: the usual supplier switched at Leeds"); the Changed filter
// (&changed=1, Today's "Allergen checks to review") lists those first.
// What a delivery brought instead of what was ordered counts at its venue: while
// its allergens aren't known it keeps the check open (Delivered instead), to be
// put in or dismissed.
// Phase 8b (migration 318): each dish's suggested calories beside its declared
// figure (CaloriesCard: one serving of its recipe at each venue, the
// ingredients giving the most, what isn't known; Accept writes the figure into
// the menu's draft, Dismiss keeps it with a note), the Calories filter, and
// the recipe editor's own figure with the declared figures of its dishes.
// The rule is shared/calorieCheck.js.
// inventory.allergen-checks-wider (23 Dec 2026): meal deals are checked from the dishes they hold
// (DEAL_RULE says how), and a dish with no recipe sold as a stock item by that item's product.
//
// The page's header is said with usePageHead(); the sentences are marginWords.js.
// This page is about safety: its words say what differs and what isn't known,
// and never call a dish safe or free from anything.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check as Tick, ChevronRight, Search, ShieldAlert, Undo2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { useShellLeave, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Check, Chip, ErrorNote, Field, Note, Pick, Section, inputCls } from '@/components/kit'
import { STANDARD_ALLERGENS } from '@shared/menuTags.js'
import { evidenceWords, checkState, pickedDifferences, isUnknownSubstitute, CHECK_STATES, DIFFERENCE_KINDS, NOTE_MAX, DEAL_RULE } from '@shared/allergenCheck.js'
import { CALORIE_KINDS, CALORIE_TOLERANCE } from '@shared/calorieCheck.js'
import { Fold, Waiting, rowCls, usePageHead } from './shared'
import { acceptDoes, acceptSays, allergenWords, allergensSays, atVenue, checkTodo, differencesSay, placesWords } from './marginWords'

const LABEL = Object.fromEntries(STANDARD_ALLERGENS.map(a => [a.key, a.label]))
const STATUS_TONE = { open: 'due', incomplete: 'due', dismissed: 'plain', accepted: 'done', agree: 'done', not_checkable: 'plain' }
const STATUS_WORDS = CHECK_STATES
const FILTERS = [
  { value: 'open', label: 'Open, to decide' },
  // Phase 8b: open checks a change opened, opened again or changed (Today's "Allergen checks to review").
  { value: 'changed', label: 'Changed since it was looked at' },
  { value: 'incomplete', label: CHECK_STATES.incomplete },
  { value: 'not_checkable', label: CHECK_STATES.not_checkable },
  // Phase 8b: dishes whose declared calories differ from the recipe's.
  { value: 'calories', label: 'Calories differ' },
  ...['dismissed', 'accepted', 'agree'].map(value => ({ value, label: CHECK_STATES[value] })),
  { value: 'all', label: 'Every dish' },
]
const isChanged = r => (stateOf(r) === 'open' && !!r.change) || (r.calories?.state === 'open' && !!r.calories?.change)
const caloriesOpen = r => r.calories?.state === 'open'
const kcalText = n => (n == null ? '' : Number(n).toLocaleString('en-GB') + ' kcal')

// Calorie labelling (the Help says the same): who it applies to, and to confirm it.
export const CALORIE_LAW = 'Calorie labelling on menus applies in England to businesses with 250 or more employees, and a franchise counts the whole network\'s employees. Confirm the detail for your business before relying on these figures: they are worked out from your recipes and item energy, as good as the figures under them.'
const stateOf = checkState
// Where a scope group's suggestion comes from: its recipe, a meal deal's dishes, or the stock item a dish is sold as.
const groupSource = r => (r.deal ? 'from the dishes it holds' : r.stock_item_id ? r.name + ', sold as it is bought' : r.name)
// A scope group's suggestion with no allergens: none only when everything is known.
const groupEmpty = g => (!g.recipe ? 'No recipe linked here' : g.complete ? 'None of the 14 on its products\' lists' : 'Not known yet')
const thingsWords = n => (n === 1 ? '1 thing' : n + ' things')
const when = at => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export const LIABILITY = 'Your business is responsible for what each dish declares. This check is only as good as the supplier data under it: it suggests, and a person decides. Nothing here changes a dish by itself.'

function StatusBadge({ state }) {
  return <span className="inline-flex" data-state={state}><Chip tone={STATUS_TONE[state]}>{STATUS_WORDS[state]}</Chip></span>
}

/** Allergens as chips: contains filled, may contain outlined, can be left out with its asterisk. */
export function AllergenChips({ levels, empty, testid }) {
  const keys = STANDARD_ALLERGENS.map(a => a.key).filter(k => levels?.[k])
  if (!keys.length) return <span className="text-sm text-muted-foreground" data-testid={testid}>{empty}</span>
  return (
    <span className="inline-flex flex-wrap gap-1.5" data-testid={testid}>
      {keys.map(k => (
        <span key={k} className={cn('rounded-full border bg-background px-3 py-1 text-sm font-medium',
          levels[k] === 'may_contain' ? 'border-dashed border-amber-400 text-amber-900' : 'border-foreground/40')}>
          {LABEL[k]}{levels[k] === 'may_contain' ? ' (may contain)' : levels[k] === 'removable' ? ' (can be left out)*' : ''}
        </span>
      ))}
    </span>
  )
}

/** A link to where something is put right, on a line of its own. With a reason typed and not saved, or a recipe being changed, the office asks first. */
function Away({ to, children }) {
  const away = useShellLeave()
  return <div><Link to={to} onClick={away.link(to)} className="inline-flex items-center min-h-[48px] text-sm underline touch-manipulation">{children}</Link></div>
}

/** A thing nobody knows yet, with what to do about it and the way there. */
function Gap({ text, fix, to, label }) {
  return (
    <li className="px-4 py-2">
      <p className="text-sm font-semibold flex gap-2"><ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />{text}</p>
      <div className="text-sm text-muted-foreground pl-6">{fix}{to && <Away to={to}>{label}</Away>}</div>
    </li>
  )
}

export default function AllergenChecks({ canManage, openId, venueId, onVenue, onOpen, onClose, startQ = '', startChanged = false }) {
  const api = useApi()
  const [filter, setFilter] = useState(startChanged ? 'changed' : 'open')
  const [q, setQ] = useState(startQ)
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['allergen-checks', venueId],
    queryFn: () => api.get('/allergen-checks' + (venueId ? '?venue_id=' + venueId : '')),
    placeholderData: prev => prev,
  })
  const open = openId ? data?.rows.find(r => r.dish_id === openId) : null
  const venue = data?.venues.find(v => v.id === venueId)?.name || ''
  usePageHead(!data ? {} : openId ? (open ? { title: open.dish, says: 'What the menu says about its allergens, against what its recipes say.' } : {}) : { says: isPlaceholderData ? ' ' : allergensSays(data, venue) })
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const rows = useMemo(() => (data?.rows || [])
    .filter(r => filter === 'all' || words.length > 0 || (filter === 'changed' ? isChanged(r) : filter === 'calories' ? caloriesOpen(r) : stateOf(r) === filter))
    .filter(r => words.every(w => [r.dish, r.menu, r.section].some(x => (x || '').toLowerCase().includes(w)))),
  [data, filter, q])
  if (isLoading) return <Waiting />
  if (error) return <ErrorNote error={error} />
  if (openId) {
    // Keyed by what differs: when the check changes (a partial accept, a refetch), what was ticked starts again from it.
    return open
      ? <CheckDetail key={open.dish_id + '|' + open.fingerprint} row={open} venueId={venueId} canManage={canManage} canDecide={canManage && data.can_decide} onClose={onClose} />
      : <><div><Btn onClick={onClose}><ArrowLeft className="w-4 h-4" />All dishes</Btn></div><p className="text-sm">That dish isn&apos;t on one of your menus as food any more.</p></>
  }
  // Another venue was picked and its answer isn't in: the venue before's is never said to be this one's.
  if (isPlaceholderData) return <Waiting />
  const counts = data.counts
  const count = f => (f === 'all' ? data.rows.length : f === 'changed' ? data.rows.filter(isChanged).length : f === 'calories' ? data.rows.filter(caloriesOpen).length : counts[f])
  return (
    <div className="space-y-4" data-testid="allergen-checks">
      <Note tone="info" testid="allergen-liability">{LIABILITY}</Note>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[12rem]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search dishes" aria-label="Search dishes" />
        </label>
        <Pick value={venueId} onChange={onVenue} label="Venue" className="max-w-[14rem]" data-testid="allergen-venue"
          options={[{ value: '', label: 'Every venue' }, ...data.venues.map(v => ({ value: v.id, label: v.name }))]} />
        <Pick value={filter} onChange={setFilter} label="Show" data-testid="allergen-filter" options={FILTERS.map(f => ({ value: f.value, label: f.label + ' (' + count(f.value) + ')' }))} />
      </div>
      {!rows.length ? (
        <p className="text-sm py-2" data-testid="allergen-none">
          {atVenue(venue, words.length ? 'No dish matches.'
            : filter === 'changed' ? 'No check is open because of a change: anything a change opened has been decided.'
            : filter === 'calories' ? 'No dish\'s declared calories differ from its recipe, among those whose ingredients\' energy is known.'
            : filter !== 'open' ? 'No dishes here.'
            : counts.incomplete ? 'Nothing open: no dish\'s known ingredients differ from what it declares. ' + (counts.incomplete === 1 ? '1 dish has' : counts.incomplete + ' dishes have')
              + ' ingredients whose allergens aren\'t known yet, so it can\'t be confirmed: see Not all known.'
              : 'Nothing open: every dish that can be checked agrees with its recipes, or has been decided.')}
        </p>
      ) : (
        <ul className="rounded-xl border divide-y overflow-hidden">
          {rows.map(r => <CheckRow key={r.dish_id} r={r} onOpen={onOpen} />)}
        </ul>
      )}
      <Fold id="allergens-how" title="How this is worked out" says="From the allergens of the products each venue orders.">
        <p className="text-sm">
          Each dish&apos;s declared allergens against what its recipes hold: the allergens of the supplier products each venue orders,
          through its prep recipes and what its options add. Put each product&apos;s allergens in on the Items and prices page.
        </p>
        <p className="text-sm">
          A product whose allergens nobody has put in is not known, and a dish with one can&apos;t be confirmed: it says {CHECK_STATES.incomplete}, never {CHECK_STATES.agree}.
          An allergen it declares that nothing known has isn&apos;t called out while anything is unknown.
        </p>
      </Fold>
    </div>
  )
}

/** A dish in the list: what the menu says, what the recipes say, and what to do. */
function CheckRow({ r, onOpen }) {
  const state = stateOf(r)
  const todo = checkTodo(r)
  const line = (label, words, testid) => (
    <span className="flex flex-wrap gap-x-2 text-sm" data-testid={testid}><span className="w-36 shrink-0 text-muted-foreground">{label}</span><span className="flex-1 min-w-[10rem]">{words}</span></span>
  )
  return (
    <li>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={() => onOpen(r.dish_id)} className={cn(rowCls, 'items-start py-3')} data-testid="allergen-row">
        <span className="flex-1 min-w-0 space-y-1.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.dish}</span>
            <StatusBadge state={state} />
            {!r.published && r.live_declared && <Chip tone="due">Draft not live yet</Chip>}
          </span>
          <span className="block text-sm text-muted-foreground">{[r.menu, r.section].filter(Boolean).join(', ')}{r.venues.length ? ', at ' + r.venues.join(', ') : ''}</span>
          {isChanged(r) && <span className="block text-sm text-amber-900" data-testid="allergen-row-change">Changed: {r.change || r.calories?.change}</span>}
          {line('The menu says', allergenWords(r.declared, 'No allergens declared'))}
          {r.checkable && line(r.kind === 'deal' ? 'Its dishes say' : 'The recipes say',
            allergenWords(r.suggested, r.complete ? 'None of the 14 on its products\' lists' : 'Not known yet')
              + (r.gaps.length > 0 ? '. ' + thingsWords(r.gaps.length) + ' not known yet' : ''))}
          {r.differences.length > 0 && <span className="block text-sm font-semibold">{differencesSay(r).map((t, i) => <span key={i} className="block">{t}</span>)}</span>}
          {r.substitutes?.length > 0 && <span className="block text-sm" data-testid="allergen-row-substitute">{r.substitutes[0].text}{r.substitutes.length > 1 ? ' (and ' + (r.substitutes.length - 1) + ' more)' : ''}</span>}
          {caloriesOpen(r) && r.calories.difference && line('Calories', r.calories.difference.text, 'allergen-row-calories')}
          {todo && <span className="block text-sm">{todo}</span>}
        </span>
        <ChevronRight className="w-4 h-4 mt-1 text-muted-foreground shrink-0" />
      </button>
    </li>
  )
}

function CheckDetail({ row, venueId, canManage, canDecide, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // inventory.partial-accept-memory: a difference an earlier Accept left unticked on purpose starts unticked.
  const left = row.left || {}
  const [picked, setPicked] = useState(() => new Set(row.differences.map(d => d.allergen).filter(k => !left[k])))
  // What is ticked, of the differences there are now: the count, the confirm and what is sent all read this.
  const chosen = pickedDifferences(row.differences, picked)
  const [confirming, setConfirming] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const [note, setNote] = useState('')
  const done = () => {
    qc.invalidateQueries({ queryKey: ['allergen-checks'] })
    qc.invalidateQueries({ queryKey: ['menu'] })
    qc.invalidateQueries({ queryKey: ['allergen-matrix'] })
    setConfirming(false); setDismissing(false); setNote('')
  }
  const accept = useMutation({
    // Always the ticked allergens by name, never "whatever differs now".
    mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/accept`, {
      fingerprint: row.fingerprint, allergens: chosen.map(d => d.allergen),
    }),
    onSuccess: done,
  })
  const dismiss = useMutation({
    mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/dismiss`, { fingerprint: row.fingerprint, note: note.trim() }),
    onSuccess: done,
  })
  const reopen = useMutation({ mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/reopen`, {}), onSuccess: done })
  // A reason typed and not saved: leaving asks.
  useUnsavedWork(dismissing && !!note.trim())
  const all = row.groups.flatMap(g => g.where)
  const groups = venueId ? row.groups.filter(g => g.scopes.some(s => s.venue_id === venueId)) : row.groups
  const toggle = k => { setConfirming(false); setPicked(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n }) }
  const state = stateOf(row)
  const deciding = canDecide && state === 'open'
  // A substitute delivered whose allergens aren't known has its own card (it keeps the check open); the other gaps below.
  const otherGaps = row.gaps.filter(g => !isUnknownSubstitute(g))
  return (
    <div className="space-y-4 max-w-4xl" data-testid="allergen-detail">
      <div className="flex flex-wrap items-center gap-3">
        <Btn onClick={onClose}><ArrowLeft className="w-4 h-4" />All dishes</Btn>
        <StatusBadge state={state} />
        <span className="text-sm text-muted-foreground">{[row.menu, row.section].filter(Boolean).join(', ')}</span>
      </div>
      <Note tone="info">{LIABILITY}</Note>
      {isChanged(row) && (
        <Note testid="allergen-change">
          {state === 'open' && row.change
            ? 'Opened because something changed' + (row.changed_at ? ' on ' + when(row.changed_at) : '') + ': ' + row.change + '. Look at it again and decide.'
            : 'Its calories were opened because something changed' + (row.calories.changed_at ? ' on ' + when(row.calories.changed_at) : '') + ': '
              + row.calories.change + '. Look at them again and decide (below).'}
        </Note>
      )}

      <div className="grid gap-4 md:grid-cols-2 items-start">
        <Section title="The menu says">
          <AllergenChips levels={row.declared} empty="No allergens declared" testid="allergen-declared" />
          {row.live_declared == null
            ? <p className="text-sm text-muted-foreground">The menu isn&apos;t live yet.</p>
            : !row.published && (
              <div className="text-sm text-amber-900" data-testid="allergen-not-live">
                This is the menu&apos;s draft. Guests are still told: <AllergenChips levels={row.live_declared} empty="none" />. Publish the menu&apos;s
                allergens to put it live.
                <Away to="/menus/allergens">Open Allergens by dish</Away>
              </div>
            )}
        </Section>

        <Section title={row.kind === 'deal' ? 'Its dishes say' : groups.length > 1 ? 'The recipes say, where they differ' : 'The recipe says'}>
          {!row.checkable ? (
            <p className="text-sm">{row.gaps[0]?.text || 'No recipe linked'}. {row.gaps[0]?.fix}</p>
          ) : (
            <>
              <ul className="space-y-3" data-testid="allergen-groups">
                {groups.map((g, i) => (
                  <li key={i} className="space-y-1.5">
                    <p className="text-sm text-muted-foreground">{placesWords(g.where, all) || g.where.length < 3 ? g.where.join(', ') : 'Everywhere it is sold'}{g.recipe ? ': ' + groupSource(g.recipe) : ''}</p>
                    <AllergenChips levels={g.levels} empty={groupEmpty(g)} />
                    {g.recipe && !g.complete && Object.keys(g.levels || {}).length > 0 && (
                      <p className="text-sm text-amber-800">So far: {thingsWords(g.gaps.length)} not known yet.</p>
                    )}
                  </li>
                ))}
              </ul>
              {state === 'incomplete' && (
                <p className="text-sm text-amber-900" data-testid="allergen-incomplete">
                  Nothing differs among the ingredients whose allergens are known, but {thingsWords(row.gaps.length)} {row.gaps.length === 1 ? 'isn\'t' : 'aren\'t'} known yet,
                  so the declaration can&apos;t be confirmed. Put them in (below), and the check is worked out again.
                </p>
              )}
              {row.kind === 'deal' && <p className="text-sm text-muted-foreground" data-testid="allergen-deal-rule">{DEAL_RULE}</p>}
            </>
          )}
        </Section>
      </div>

      {row.differences.length > 0 && (
        <Section title="What differs" hint={deciding ? 'Tick what you accept: the menu is changed to match the recipe.' : null}>
          <ul className="rounded-xl bg-background divide-y px-4" data-testid="allergen-differences">
            {row.differences.map(d => {
              const kind = DIFFERENCE_KINDS[d.kind]
              const at = placesWords(d.where, all)
              const says = d.text + (d.kind !== 'not_found' && at ? ', at ' + at : '') + '.'
              return (
                <li key={d.allergen} className="py-2">
                  {deciding
                    ? <Check checked={picked.has(d.allergen)} onChange={() => toggle(d.allergen)} label={says} hint={kind && acceptDoes(kind.suggest)} />
                    : <p className="text-sm font-medium py-1">{says}</p>}
                  <div className={cn('space-y-1 pb-1', deciding && 'pl-8')}>
                    {left[d.allergen] && (
                      <p className="text-sm text-amber-800" data-testid="allergen-left">
                        Left unticked{left[d.allergen].by ? ' by ' + left[d.allergen].by : ''}{left[d.allergen].at ? ' on ' + when(left[d.allergen].at) : ''} when the rest was accepted. Tick it to accept it now.
                      </p>
                    )}
                    {d.evidence.length > 0 && (
                      <ul className="text-sm text-muted-foreground" data-testid="allergen-evidence">
                        {d.evidence.map((e, i) => { const w = groups.length > 1 ? placesWords(e.where, all) : ''; return <li key={i}>{evidenceWords(e)}{w ? ', at ' + w : ''}</li> })}
                      </ul>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      {row.substitutes?.length > 0 && (
        <Section title="Delivered instead, allergens not known">
          <ul className="rounded-xl bg-background divide-y" data-testid="allergen-substitutes">
            {row.substitutes.map((g, i) => <Gap key={i} text={g.text} fix={g.fix} to={g.item_id && g.reason === 'unknown' ? '/inventory?item=' + g.item_id : null} label={'Open ' + g.item} />)}
          </ul>
          <p className="text-sm">
            What came may hold an allergen the dish doesn&apos;t declare, so the check stays open: put what came in with its
            allergens and the check is worked out again, or check its label and dismiss with what you found.
          </p>
        </Section>
      )}

      {otherGaps.length > 0 && (
        <Section title="Not known yet">
          <ul className="rounded-xl bg-background divide-y" data-testid="allergen-gaps">
            {otherGaps.map((g, i) => <Gap key={i} text={g.text} fix={g.fix} to={g.item_id && ['unknown', 'no_product'].includes(g.reason) ? '/inventory?item=' + g.item_id : null} label={'Open ' + g.item} />)}
          </ul>
          {row.checkable && !row.complete && (
            <p className="text-sm">While anything is unknown, an allergen the dish declares that nothing known has is not called out: an unknown product may hold it.</p>
          )}
        </Section>
      )}

      {/* Why there is no Decide card: View only, or Recipes manage without Menus manage. */}
      {!canDecide && (state === 'open' || state === 'dismissed') && (canManage ? (
        <Note tone="info" testid="allergen-cant-decide">
          Accepting or dismissing changes what the dish declares on its menu, so it needs Menus manage as well as Recipes
          manage. Ask someone who has both.
        </Note>
      ) : <ReadOnlyNotice what="this check" />)}

      {deciding && (
        <Section title="Decide" hint={row.differences.length > 0 ? 'Accept changes the menu\'s draft to match the recipe. Dismiss keeps what the menu says, with your reason.' : 'Dismiss keeps what the menu says, with what you found.'}>
          {!confirming && !dismissing && (
            <div className="flex flex-wrap items-center gap-2">
              {/* Nothing to accept when only a substitute is open: it is dismissed (the label checked) or put in. */}
              {row.differences.length > 0 && (
                <Btn kind="main" disabled={!chosen.length} onClick={() => { accept.reset(); setConfirming(true) }} data-testid="allergen-accept">
                  <Tick className="w-4 h-4" />Accept {chosen.length === row.differences.length ? (chosen.length === 1 ? 'it' : 'all ' + chosen.length) : chosen.length + ' of ' + row.differences.length}
                </Btn>
              )}
              <Btn onClick={() => { dismiss.reset(); setDismissing(true) }} data-testid="allergen-dismiss"><X className="w-4 h-4" />Dismiss</Btn>
              {row.differences.length > 0 && !chosen.length && <span className="text-sm text-muted-foreground">Tick what you accept, or dismiss.</span>}
            </div>
          )}
          {confirming && (
            <div data-testid="allergen-accept-confirm">
              <Ask danger={false} testid="allergen-accept" title={'Change what ' + row.dish + ' declares on ' + row.menu + '\'s draft: ' + chosen.map(d => d.label).join(', ') + '?'}
                text={acceptSays(chosen, k => DIFFERENCE_KINDS[k]?.suggest) + ' Guests see it once the menu\'s allergens are published.'} yes="Yes, change the draft" busy={accept.isPending} error={accept.error}
                onYes={() => accept.mutate()} onNo={() => setConfirming(false)} />
            </div>
          )}
          {dismissing && (
            <DismissForm testid="allergen-dismiss" label="Why the declaration stays as it is" hint="Kept with the check. It holds until the differences change, or another substitute is delivered."
              placeholder="Celery salt is in the garnish, not in the recipe" note={note} setNote={setNote} mutation={dismiss} onCancel={() => { setDismissing(false); setNote('') }} />
          )}
        </Section>
      )}

      {row.calories && <CaloriesCard key={row.calories.fingerprint || 'none'} row={row} canManage={canManage} canDecide={canDecide} />}

      {(state === 'dismissed' || state === 'accepted' || row.history.length > 0) && (
        <Section title="Decisions">
          <ul className="space-y-2 text-sm" data-testid="allergen-history">
            {(state === 'dismissed' || state === 'accepted') && (
              <li>
                <span className="font-semibold">{STATUS_WORDS[state]}</span> by {row.decided_by || 'someone'} on {when(row.decided_at)}
                {row.note ? ': "' + row.note + '"' : ''}
                {state === 'accepted' && row.accepted.length > 0 && <span className="block text-muted-foreground">{row.accepted.map(d => d.text).join('. ')}.</span>}
              </li>
            )}
            {[...row.history].reverse().map((h, i) => (
              <li key={i} className="text-muted-foreground">
                {STATUS_WORDS[h.status] || h.status} by {h.by || 'someone'} on {when(h.at)}{h.note ? ': "' + h.note + '"' : ''}, then opened again
              </li>
            ))}
          </ul>
          {canDecide && state === 'dismissed' && (
            <Btn busy={reopen.isPending} onClick={() => reopen.mutate()} data-testid="allergen-reopen"><Undo2 className="w-4 h-4" />Open it again</Btn>
          )}
          <ErrorNote error={reopen.error} />
        </Section>
      )}
    </div>
  )
}

/** Why a declaration stays: a reason is needed, and is kept with the check. */
function DismissForm({ label, hint, placeholder, note, setNote, mutation, onCancel, testid }) {
  return (
    <div className="space-y-3" data-testid={testid + '-form'}>
      <Field label={label} hint={hint}>
        <textarea className={cn(inputCls, 'h-auto min-h-[88px] py-2')} value={note} maxLength={NOTE_MAX} onChange={e => setNote(e.target.value)}
          placeholder={placeholder} data-testid={testid + '-note'} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="main" busy={mutation.isPending} disabled={!note.trim()} onClick={() => mutation.mutate()} data-testid={testid + '-save'}>Dismiss with this reason</Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
      <ErrorNote error={mutation.error} />
    </div>
  )
}

/**
 * A dish's calories (phase 8b): what its menu declares against one serving of
 * its recipe at each venue, the ingredients giving the most, what isn't known,
 * and the decision. Accept writes the suggested figure into the menu's draft
 * (publishing stays on the Menus page); a figure with gaps can't be accepted.
 */
function CaloriesCard({ row, canManage, canDecide }) {
  const api = useApi()
  const qc = useQueryClient()
  const c = row.calories
  const [confirming, setConfirming] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const [note, setNote] = useState('')
  const done = () => {
    qc.invalidateQueries({ queryKey: ['allergen-checks'] })
    qc.invalidateQueries({ queryKey: ['menu'] })
    setConfirming(false); setDismissing(false); setNote('')
  }
  const accept = useMutation({ mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/calories/accept`, { fingerprint: c.fingerprint }), onSuccess: done })
  const dismiss = useMutation({ mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/calories/dismiss`, { fingerprint: c.fingerprint, note: note.trim() }), onSuccess: done })
  const reopen = useMutation({ mutationFn: () => api.post(`/allergen-checks/dishes/${row.dish_id}/calories/reopen`, {}), onSuccess: done })
  const d = c.difference
  const canAccept = c.complete && c.suggested != null && d && d.kind !== 'under'
  const top = c.groups.find(g => g.recipe && g.lines?.length) || null
  useUnsavedWork(dismissing && !!note.trim())
  return (
    <Section title="Calories" actions={<StatusBadge state={c.state} />}>
      <div className="space-y-4" data-testid="calorie-card" data-state={c.state}>
        {c.state === 'open' && c.change && <p className="text-sm text-amber-900">Changed: {c.change}</p>}
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-background px-4 py-3">
            <p className="text-lg font-extrabold tabular-nums" data-testid="calorie-declared">{c.declared == null ? 'None declared' : kcalText(c.declared)}</p>
            <p className="text-muted-foreground">on the menu</p>
            {c.live && !c.published && (
              <p className="text-amber-800">This is the draft. Guests are still told: {c.live_declared == null ? 'no figure' : kcalText(c.live_declared)}.</p>
            )}
          </div>
          <div className="rounded-xl bg-background px-4 py-3">
            <p className="text-lg font-extrabold tabular-nums" data-testid="calorie-suggested">
              {!c.checkable ? 'No recipe linked' : c.complete ? kcalText(c.suggested) : 'Not all known'}
            </p>
            <p className="text-muted-foreground">suggested by the recipe</p>
            {c.checkable && !c.complete && c.lower != null && <p className="text-amber-800">At least {kcalText(c.lower)} from what is known so far.</p>}
            {c.spread && <p className="text-muted-foreground">The venues&apos; recipes differ: {kcalText(c.min)} to {kcalText(c.max)}. The suggestion is the highest.</p>}
          </div>
        </div>
        {d && <p className="text-sm font-semibold" data-testid="calorie-difference">{d.text}</p>}
        {!d && c.state === 'agree' && <p className="text-sm text-emerald-800">The declared figure agrees with the recipe (within {CALORIE_TOLERANCE.pct}%).</p>}
        {c.gaps.length > 0 && (
          <ul className="rounded-xl bg-background divide-y" data-testid="calorie-gaps">
            {c.gaps.slice(0, 8).map((g, i) => <Gap key={i} text={g.text} fix={g.fix} to={g.item_id && g.reason === 'no_energy' ? '/inventory?item=' + g.item_id : null} label={'Open ' + g.item} />)}
            {c.gaps.length > 8 && <li className="px-4 py-2 text-sm text-muted-foreground">and {c.gaps.length - 8} more</li>}
          </ul>
        )}
        {(top || c.groups.length > 1) && (
          <Fold id="calories-from" title="Where the calories come from" says="Each place, and the ingredients that give the most." className="bg-background">
            {c.groups.length > 1 && (
              <ul className="text-sm" data-testid="calorie-groups">
                {c.groups.map((g, i) => <li key={i}>{g.where.join(', ')}{g.recipe ? ': ' + g.recipe.name : ''}: {g.recipe ? (g.complete ? kcalText(g.kcal) : 'not all known (' + kcalText(g.known_kcal) + ' so far)') : 'no recipe'}</li>)}
              </ul>
            )}
            {top && (
              <>
                <p className="text-sm font-semibold">What gives the most{c.groups.length > 1 ? ' (' + top.where.join(', ') + ')' : ''}</p>
                <ul className="text-sm" data-testid="calorie-lines">
                  {top.lines.map(l => <li key={l.item_id}>{l.item}{l.via?.length > 1 ? ' in ' + l.via.slice(1).join(' in ') : ''}: {Number(l.qty_base).toLocaleString('en-GB')} {l.base_unit === 'each' ? 'each' : l.base_unit}, {kcalText(Math.round(l.kcal))}</li>)}
                </ul>
              </>
            )}
          </Fold>
        )}
        {!canDecide && c.state === 'open' && (
          <p className="text-sm text-muted-foreground">
            {canManage ? 'Changing a dish\'s calories needs Menus manage as well as Recipes manage.' : 'You can look at this check; deciding it needs Recipes manage and Menus manage.'}
          </p>
        )}
        {canDecide && c.state === 'open' && !confirming && !dismissing && (
          <div className="flex flex-wrap gap-2">
            {canAccept && (
              <Btn kind="next" onClick={() => { accept.reset(); setConfirming(true) }} data-testid="calorie-accept"><Tick className="w-4 h-4" />Accept {kcalText(c.suggested)}</Btn>
            )}
            <Btn onClick={() => { dismiss.reset(); setDismissing(true) }} data-testid="calorie-dismiss"><X className="w-4 h-4" />Dismiss</Btn>
          </div>
        )}
        {canDecide && c.state === 'open' && !canAccept && d?.kind === 'under' && (
          <p className="text-sm text-muted-foreground">Put in the energy that isn&apos;t known first: there is no figure to accept until it is all known.</p>
        )}
        {confirming && (
          <div data-testid="calorie-accept-confirm">
            <Ask danger={false} testid="calorie-accept" title={'Change ' + row.dish + '\'s calories on ' + row.menu + '\'s draft to ' + kcalText(c.suggested) + '?'}
              text="Guests see it once the menu is published." yes="Yes, change the draft" busy={accept.isPending} error={accept.error}
              onYes={() => accept.mutate()} onNo={() => setConfirming(false)} />
          </div>
        )}
        {dismissing && (
          <DismissForm testid="calorie-dismiss" label="Why the declared figure stays as it is" hint={'Kept with the check. It holds while the recipe stays within ' + CALORIE_TOLERANCE.pct + '% of the figure now.'}
            placeholder="Lab tested at 640 kcal in October" note={note} setNote={setNote} mutation={dismiss} onCancel={() => { setDismissing(false); setNote('') }} />
        )}
        {(c.state === 'dismissed' || c.state === 'accepted') && (
          <p className="text-sm" data-testid="calorie-decision">
            <span className="font-semibold">{STATUS_WORDS[c.state]}</span> by {c.decided_by || 'someone'} on {when(c.decided_at)}
            {c.state === 'accepted' && c.decided_kcal != null ? ': ' + kcalText(c.decided_kcal) + ' into the draft' : ''}{c.note ? ': "' + c.note + '"' : ''}
          </p>
        )}
        {canDecide && c.state === 'dismissed' && (
          <Btn busy={reopen.isPending} onClick={() => reopen.mutate()} data-testid="calorie-reopen"><Undo2 className="w-4 h-4" />Open it again</Btn>
        )}
        <ErrorNote error={reopen.error} />
        <p className="text-sm text-muted-foreground" data-testid="calorie-law">{CALORIE_LAW}</p>
        {CALORIE_KINDS[d?.kind] && <span className="sr-only">{CALORIE_KINDS[d.kind].label}</span>}
      </div>
    </Section>
  )
}

/** The recipe editor's card: the recipe's own suggested allergens at each venue (venues that agree together). */
export function RecipeSuggestion({ recipeId, stamp = null }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['allergen-recipe', recipeId, stamp], queryFn: () => api.get('/allergen-checks/recipes/' + recipeId), enabled: !!recipeId })
  return (
    <Section title="Suggested allergens" hint="From each ingredient's supplier product as each venue orders it. A suggestion only.">
      {isLoading ? <Waiting /> : error ? <ErrorNote error={error} /> : data && (
        <div className="space-y-3" data-testid="recipe-allergens">
          {data.groups.length === 0 && <p className="text-sm text-muted-foreground">No venues yet.</p>}
          {data.groups.map((g, i) => (
            <div key={i} className="space-y-1.5">
              {data.groups.length > 1 && <p className="text-sm text-muted-foreground">{g.venues.join(', ')}</p>}
              {g.items ? <AllergenChips levels={g.levels} empty={g.complete ? 'None of the 14 on its products\' lists' : 'Not known yet'} /> : <span className="text-sm text-muted-foreground">Nothing in it yet.</span>}
              {g.gaps.length > 0 && (
                <ul className="text-sm text-amber-800 space-y-0.5">
                  {g.gaps.slice(0, 5).map((x, j) => <li key={j}>{x.text}</li>)}
                  {g.gaps.length > 5 && <li>and {g.gaps.length - 5} more</li>}
                </ul>
              )}
            </div>
          ))}
          <div className="text-sm">
            What a dish declares is set on its menu. The Allergens tab shows where they differ.
            <Away to="/recipes?tab=allergens">Open the Allergens tab</Away>
          </div>
          {data.calories && <RecipeCalories cal={data.calories} />}
        </div>
      )}
    </Section>
  )
}

/** Phase 8b: the recipe's own calories, and each dish linked to it with what it declares (decided on the Allergens tab). */
function RecipeCalories({ cal }) {
  return (
    <div className="border-t pt-3 space-y-2" data-testid="recipe-calories">
      <p className="text-sm font-semibold">Suggested calories</p>
      <p className="text-sm" data-testid="recipe-calories-figure">
        {cal.complete ? kcalText(cal.kcal) + ' ' + cal.per : 'Not all known' + (cal.known_kcal ? ': at least ' + kcalText(cal.known_kcal) + ' ' + cal.per + ' so far' : '')}
      </p>
      {cal.gaps.length > 0 && (
        <ul className="text-sm text-amber-800 space-y-0.5">
          {cal.gaps.slice(0, 5).map((g, i) => <li key={i}>{g.text}</li>)}
          {cal.gaps.length > 5 && <li>and {cal.gaps.length - 5} more</li>}
        </ul>
      )}
      {cal.dishes.length > 0 && (
        <ul className="text-sm divide-y rounded-xl bg-background" data-testid="recipe-calories-dishes">
          {cal.dishes.map(d => (
            <li key={d.dish_id} className="px-4 py-2 flex flex-wrap items-center gap-x-3">
              <span className="flex-1 min-w-[10rem]"><span className="font-semibold">{d.dish}</span><span className="block text-muted-foreground">{[d.menu, d.section, d.portions !== 1 ? d.portions + ' portions' : null].filter(Boolean).join(', ')}</span></span>
              <span className="tabular-nums">Declares {d.declared == null ? 'none' : kcalText(d.declared)}{d.suggested != null ? ', recipe ' + kcalText(d.suggested) : ''}</span>
              {d.agrees === false && <Away to={'/recipes?tab=allergens&check=' + d.dish_id}>Check it</Away>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">{CALORIE_LAW}</p>
    </div>
  )
}
