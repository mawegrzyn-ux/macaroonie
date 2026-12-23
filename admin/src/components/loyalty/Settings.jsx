// Loyalty > Settings (?tab=programme, and ?tab=wallet for its last part):
// set up once. Five parts, one Save for the first four, which stays in
// sight; the wallets' accounts save on their own (Wallets.jsx).
//
// Joining's three wording boxes take {brand} and {legal_name}
// (docs/BUSINESS_NAMES.md 2.4): each shows its default in grey, a "Guests
// see" line with the group's names filled in by the names rule
// (shared/loyalty.js signupWords(), the names from GET /programme), and its
// problems under it before Save (signupProblems()); nothing is cut short.

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useThemeColours } from '@/components/ColourPicker'
import { Btn, Check, Field, SaveRow, Section, Segmented, Switch, inputCls } from '@/components/kit'
import { PriceInput } from '@/components/menus/shared'
import {
  FEATURES, LOYALTY_CHANNELS, CHANNEL_LABELS, DEFAULT_TERMS, DEFAULT_ACCOUNT_TERMS, signupWords, signupProblems, SIGNUP_BOXES,
} from '@shared/loyalty.js'
import { fillHint, DEFAULT_NEWSLETTER } from '@shared/businessNames.js'
import { CardColours, CardLooks } from './CardLooks'
import { Wallets } from './Wallets'
import { WholeNumber } from './parts'

const PARTS = [
  { value: 'programme', label: 'The programme' }, { value: 'places', label: 'Where it works' }, { value: 'joining', label: 'Joining' },
  { value: 'card', label: 'The card' }, { value: 'wallet', label: 'Phone wallets' },
]

/** An on or off with its words: the row of a setting that waits for Save. */
function SwitchRow({ title, hint, ...rest }) {
  return (
    <div className="flex items-center gap-4 py-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Switch label={title} words {...rest} />
    </div>
  )
}

/**
 * A joining wording box: its default in grey, what guests see with the
 * group's names filled in, how long it is against its limit, and its
 * problems (after a Save) under it.
 */
function WordsBox({ box, label, hint, value, onChange, placeholder, sees, problems, testId, rows = 2 }) {
  const max = SIGNUP_BOXES[box].max
  const length = value.trim().length
  return (
    <Field label={label}>
      <span className="block text-sm text-muted-foreground mb-2">{hint}</span>
      <textarea value={value} rows={rows} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className={cn(inputCls, 'h-auto py-2')} data-testid={testId} />
      {problems.map(p => (
        <span key={p} className="block text-sm text-destructive mt-1" role="alert" data-testid={testId + '-problem'}>{p}</span>
      ))}
      <span className="block text-sm text-muted-foreground mt-1" data-testid={testId + '-sees'}>Guests see: {sees}</span>
      <span className={cn('block text-xs mt-1', length > max ? 'text-destructive' : 'text-muted-foreground')}>
        {length} of {max} characters
      </span>
    </Field>
  )
}

export function LoyaltySettings({ data, catalog, part, onPart, canManage, canManageWallets }) {
  const api = useApi()
  const qc = useQueryClient()
  const theme = useThemeColours()
  const saved = useMemo(() => ({ enabled: data.programme.enabled, settings: data.programme.settings }), [data.programme])
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const s = draft.settings
  const set = patch => setDraft(d => ({ ...d, settings: { ...d.settings, ...patch } }))
  const setIn = (key, patch) => set({ [key]: { ...s[key], ...patch } })
  // The joining words' problems under their boxes, shown once Save is
  // pressed (or the server refuses them), each cleared when its box changes.
  const [shown, setShown] = useState({})
  const save = useMutation({
    mutationFn: () => api.put('/loyalty/programme', draft),
    onSuccess: () => { setShown({}); qc.invalidateQueries({ queryKey: ['loyalty'] }) },
    onError: e => { if (e?.body?.code === 'signup_words') { setShown(e.body.problems || {}); onPart('joining') } },
  })
  const problems = useMemo(() => signupProblems(s.signup), [s.signup])
  const onSave = () => {
    if (Object.keys(problems).length) { setShown(problems); onPart('joining'); return }
    save.mutate()
  }
  const setWords = (box, text) => {
    setIn('signup', { [box]: text })
    setShown(p => { const n = { ...p }; delete n[box]; return n })
  }
  // What guests see, as typed: the group's names filled in by the names rule.
  const names = data.names
  const sees = signupWords(s, names)
  const wordsWrong = Object.keys(shown).length > 0
  const venues = catalog?.venues || []
  return (
    <div className="space-y-4">
      <Segmented value={part} onChange={onPart} options={PARTS} label="Settings" testid="loy-settings-parts" />
      {part === 'wallet' && <Wallets data={data} canManage={canManageWallets} />}
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        {part === 'programme' && (
          <>
            <Section title="On or off">
              <SwitchRow title="Loyalty is on" hint="When it is off nobody can join, earn or spend, and the web app says so. Members and what they have are kept."
                checked={draft.enabled} onChange={v => setDraft(d => ({ ...d, enabled: v }))} testid="loy-enabled" />
              <Field label="The name guests see">
                <input value={s.name} onChange={e => set({ name: e.target.value.slice(0, 60) })} className={cn(inputCls, 'max-w-md')} data-testid="loy-name" placeholder="e.g. Thai Club" />
              </Field>
            </Section>
            <Section title="What guests can do" bodyClass="px-4 py-2 space-y-0 divide-y">
              {FEATURES.filter(f => f.key !== 'network').map(f => (
                <SwitchRow key={f.key} title={f.label} hint={f.hint} checked={s.features[f.key]} testid={'loy-feature-' + f.key} onChange={v => setIn('features', { [f.key]: v })} />
              ))}
            </Section>
            {s.features.points && (
              <Section title="Points">
                <Field label="What they're called" hint="Shown everywhere guests see them: 120 points, 120 stars.">
                  <input value={s.points.label} onChange={e => setIn('points', { label: e.target.value.slice(0, 20) })} className={cn(inputCls, 'max-w-xs')} data-testid="loy-points-label" />
                </Field>
                <Field label="How guests earn them" group hint="On what the guest paid after discounts, without tips or service charge.">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <WholeNumber value={s.points.per_pound} min={1} max={1000} onChange={v => setIn('points', { per_pound: v })} className="w-20" data-testid="loy-per-pound" aria-label="Points per pound" />
                    <span>{s.points.label} for every £1 spent, on orders of</span>
                    <PriceInput pence={s.points.min_spend_pence} onChange={v => setIn('points', { min_spend_pence: v ?? 0 })} placeholder="0.00" className={cn(inputCls, 'w-28')} aria-label="Smallest spend that earns" />
                    <span>or more.</span>
                  </div>
                </Field>
                <Field label="Welcome gift" group hint="Given once, when someone joins.">
                  <div className="flex items-center gap-2 text-sm">
                    <WholeNumber value={s.points.welcome} min={0} max={100000} onChange={v => setIn('points', { welcome: v })} data-testid="loy-welcome" aria-label="Welcome points" />
                    <span>{s.points.label}</span>
                  </div>
                </Field>
                <Field label={'When ' + s.points.label + ' run out'} group hint="Empty: they never run out.">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>After</span>
                    <WholeNumber value={s.points.expiry_months} min={1} max={60} allowEmpty onChange={v => setIn('points', { expiry_months: v })} className="w-24" placeholder="Never" aria-label="Months" data-testid="loy-expiry" />
                    <span>months with nothing earned or spent, the whole balance goes.</span>
                  </div>
                </Field>
              </Section>
            )}
          </>
        )}
        {part === 'places' && (
          <>
            <Section title="Where guests earn and spend" bodyClass="px-4 py-2 space-y-0 divide-y">
              {LOYALTY_CHANNELS.map(c => (
                <div key={c} className="flex flex-wrap items-center gap-x-6 py-1">
                  <span className="flex-1 min-w-[10rem] text-sm font-semibold">{CHANNEL_LABELS[c]}</span>
                  {['earn', 'redeem'].map(w => (
                    <Check key={w} checked={s.channels[c][w]} testid={`loy-ch-${c}-${w}`} className="w-40" label={w === 'earn' ? 'Earn' : 'Spend rewards'}
                      onChange={on => set({ channels: { ...s.channels, [c]: { ...s.channels[c], [w]: on } } })} />
                  ))}
                </div>
              ))}
            </Section>
            {venues.length > 1 && (
              <Section title="Which venues take part">
                <Check checked={s.venue_ids === null} onChange={v => set({ venue_ids: v ? null : venues.map(x => x.id) })} testid="loy-all-venues"
                  label="Every venue takes part" hint="What guests have is shared: earn at one venue, spend at another." />
                {s.venue_ids !== null && (
                  <div className="pl-8 grid sm:grid-cols-2 gap-x-4">
                    {venues.map(v => (
                      <Check key={v.id} checked={s.venue_ids.includes(v.id)} testid={'loy-venue-' + v.id} label={v.name}
                        onChange={on => set({ venue_ids: on ? [...s.venue_ids, v.id] : s.venue_ids.filter(x => x !== v.id) })} />
                    ))}
                  </div>
                )}
              </Section>
            )}
          </>
        )}
        {part === 'joining' && (
          <Section title="Joining">
            <Check checked={s.signup.ask_phone} onChange={v => setIn('signup', { ask_phone: v })} label="Ask for a phone number too" hint="Guests can leave it empty." />
            <p className="text-sm text-muted-foreground" data-testid="loy-words-hint">
              These boxes take your names: {fillHint(names?.values)} Leave a box empty to use the words shown in grey.
              Guests see them on the loyalty web app, the till&apos;s join form and the online ordering page, and what each
              member agreed to is kept with them.
            </p>
            <WordsBox box="terms_text" label="What guests agree to" testId="loy-terms" rows={3}
              hint="Shown beside the box they must tick to join. Keep it plain: what you keep and why."
              value={s.signup.terms_text} onChange={v => setWords('terms_text', v)} placeholder={DEFAULT_TERMS}
              sees={sees.terms_text} problems={shown.terms_text || []} />
            <WordsBox box="marketing_text" label="The newsletter box" testId="loy-marketing"
              hint="Never ticked for them: the newsletter needs the guest's own yes. Empty: your group's newsletter sentence, from Settings, Your business."
              value={s.signup.marketing_text} onChange={v => setWords('marketing_text', v)}
              placeholder={names?.newsletter?.text || DEFAULT_NEWSLETTER}
              sees={sees.marketing_text} problems={shown.marketing_text || []} />
            <Field label="Welcome words (optional)" hint="Shown on the card after joining.">
              <input value={s.signup.welcome_text} onChange={e => setIn('signup', { welcome_text: e.target.value.slice(0, 300) })} className={inputCls} />
            </Field>
            <WordsBox box="account_terms_text" label="What guests agree to for an account only" testId="loy-account-terms"
              hint="For gift vouchers: shown when a guest makes an account while loyalty is off."
              value={s.signup.account_terms_text} onChange={v => setWords('account_terms_text', v)} placeholder={DEFAULT_ACCOUNT_TERMS}
              sees={sees.account_terms_text} problems={shown.account_terms_text || []} />
          </Section>
        )}
        {part === 'card' && (
          <>
            <CardColours settings={s} theme={theme} onChange={patch => setIn('card', patch)} canManage={canManage} />
            <CardLooks themes={s.themes || []} onChange={themes => set({ themes })} canManage={canManage} />
          </>
        )}
      </ReadOnlyFieldset>
      {canManage && (part !== 'wallet' || dirty) && (
        <div className="sticky -bottom-10 z-10 bg-page py-3 border-t" data-testid="loy-save-row">
          <SaveRow dirty={dirty} mutation={save} onSave={onSave} label={<span data-testid="loy-save-programme">Save changes</span>}
            refused={wordsWrong && <span className="text-red-700" data-testid="loy-words-wrong">Not saved. Check the joining words: each problem is under its box.</span>}>
            {dirty && <Btn disabled={save.isPending} onClick={() => { setDraft(saved); setShown({}); save.reset() }}>Undo changes</Btn>}
          </SaveRow>
        </div>
      )}
    </div>
  )
}
