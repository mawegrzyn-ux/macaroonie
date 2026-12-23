// src/pages/Rules.jsx: the Booking rules page (/rules), one venue's.
// The rules are sentences with the blanks in them (docs/OFFICE_UI.md 8): each
// section is saved on its own and says so. The deposit is a rule of its own
// (its bands: components/bookings/DepositBands.jsx).

import { useState, useEffect, forwardRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { cn } from '@/lib/utils'
import { Check, Field, Note, PageHeader, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import DepositBands, { bandForm, bandsToSend } from '@/components/bookings/DepositBands'
import { bandProblems, cardPolicyText, depositPlan } from '@shared/deposits.js'
import { usePageVenue } from '@/components/layout/venue'

// A box that takes a whole number, refused in words: an empty one too.
const whole = (min, max) => {
  const n = z.coerce.number({ invalid_type_error: 'Put a number in the box' }).int('A whole number').min(min, 'At least ' + min)
  return max == null ? n : n.max(max, max + ' at most')
}

const BookingRulesSchema = z.object({
  slot_duration_mins:        whole(15, 480),
  buffer_after_mins:         whole(0, 120),
  min_covers:                whole(1),
  max_covers:                whole(1),
  book_from_days:            whole(0),
  book_until_days:           whole(1),
  cutoff_before_mins:        whole(0),
  hold_mins:                 z.coerce.number({ invalid_type_error: 'Give a number of minutes' }).min(1, 'At least 1').max(30, '30 at most'),       // stored in seconds (hold_ttl_secs)
  allow_cross_section_combo:                z.boolean().default(false),
  allow_non_adjacent_combo:                 z.boolean().default(false),
  allow_widget_bookings_after_doors_close:  z.boolean().default(false),
  enable_unconfirmed_flow:                  z.boolean().default(false),
  enable_reconfirmed_status:                z.boolean().default(false),
  enable_arrived_status:                    z.boolean().default(true),
}).refine(r => r.max_covers >= r.min_covers, { path: ['max_covers'], message: 'The biggest party can\'t be smaller than the smallest' })
  .refine(r => r.book_until_days >= r.book_from_days, { path: ['book_until_days'], message: 'The last day can\'t be before the first' })

const STANDARD = {
  slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 20, book_from_days: 0, book_until_days: 90,
  cutoff_before_mins: 60, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
  allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true,
}
const formOf = rules => ({ ...rules, hold_mins: rules.hold_ttl_secs / 60 })
const STANDARD_FORM = formOf(STANDARD)       // one object: a new one each time would start the form again

// An empty box is "not set" (null), not 0: z.coerce.number('') would be 0.
const blankToNull = v => (v === '' || v == null ? null : v)
const DepositSchema = z.object({
  requires_deposit:    z.boolean(),
  deposit_type:        z.enum(['fixed', 'per_cover']).optional(),
  deposit_amount:      z.preprocess(blankToNull, z.coerce.number().positive('Enter the deposit').nullable()).optional(),
  currency:            z.string().length(3).default('GBP'),
  refund_hours_before: z.preprocess(blankToNull, z.coerce.number().int().min(0).nullable()).optional(),
  // Charge a deposit, or hold the card for a no-show fee (wave 4).
  collect:             z.enum(['charge', 'card_hold']).default('charge'),
  cancel_charge_hours: z.preprocess(blankToNull, z.coerce.number().int().min(1, 'At least 1 hour').max(720).nullable()).optional(),
})

const SECTION_FIELDS = {
  when:   ['slot_duration_mins', 'buffer_after_mins', 'min_covers', 'max_covers', 'book_from_days', 'book_until_days', 'cutoff_before_mins', 'hold_mins', 'allow_widget_bookings_after_doors_close'],
  tables: ['allow_cross_section_combo', 'allow_non_adjacent_combo'],
  flow:   ['enable_unconfirmed_flow', 'enable_reconfirmed_status', 'enable_arrived_status'],
}

// A rule as a sentence: words, and the boxes among them. What is wrong with a
// box, and a note, sit under it.
function Says({ children, note, errors = [] }) {
  const wrong = errors.filter(Boolean)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-base">{children}</div>
      {wrong.map(e => <p key={e.message} className="text-sm text-red-700 mt-1" role="alert">{e.message}</p>)}
      {note && <p className="text-sm text-muted-foreground mt-1">{note}</p>}
    </div>
  )
}
const Num = forwardRef(({ label, error, className, ...props }, ref) => (
  <input ref={ref} type="number" inputMode="numeric" aria-label={label} aria-invalid={!!error} {...props}
    className={cn(inputCls, 'w-20 px-2 text-center tabular-nums', error && 'border-red-500', className)} />
))

// The sections are one form, so a box that is wrong in the first stops each one's Save.
const Refused = ({ elsewhere = false }) => (
  <span className="text-sm text-red-700" role="alert">Not saved: a box {elsewhere ? 'under When guests can book' : 'above'} needs putting right.</span>
)

const plural = (n, one, many) => n + ' ' + (Number(n) === 1 ? one : many)
// What the saved rules come to, under the page's name.
const inWords = r => 'Guests can book online for ' + (r.min_covers === r.max_covers ? r.max_covers : r.min_covers + ' to ' + r.max_covers)
  + ' people, up to ' + plural(r.book_until_days, 'day', 'days') + ' ahead'
  + (r.cutoff_before_mins > 0 ? ', until ' + plural(r.cutoff_before_mins, 'minute', 'minutes') + ' before.' : ', right up to the time.')

export default function Rules() {
  const api     = useApi()
  const qc      = useQueryClient()
  // Booking rules = View: the rules can be read, nothing changed.
  const { canManage } = usePermission('rules')

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  const [venueId] = usePageVenue(venues)

  const { data: rules }   = useQuery({
    queryKey: ['booking-rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/rules`),
    enabled:  !!venueId,
  })

  const { data: deposit } = useQuery({
    queryKey: ['deposit-rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/deposit-rules`),
    enabled:  !!venueId,
  })

  // ── Booking rules form ──────────────────────────────────
  const {
    register: regRules,
    handleSubmit: submitRules,
    watch: watchRules,
    setValue: setRule,
    formState: { errors: errRules, dirtyFields: dirtyRules },
  } = useForm({
    resolver: zodResolver(BookingRulesSchema),
    values: rules?.venue_id ? formOf(rules) : STANDARD_FORM,
  })

  const rulesMutation = useMutation({
    mutationFn: ({ hold_mins, ...data }) => api.post(`/venues/${venueId}/rules`, { ...data, hold_ttl_secs: Math.round(hold_mins * 60) }),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['booking-rules', venueId] }),
  })

  // The three sections are one form and one save: each says Saved, or Not saved
  // yet, for its own fields, where its button is.
  const [savedIn, setSavedIn] = useState(null)
  const [refused, setRefused] = useState(null)     // the section whose Save found a box that needs putting right
  const saveRules = section => ({
    mutation: rulesMutation, mine: savedIn === section, dirty: SECTION_FIELDS[section].some(f => dirtyRules[f]),
  })
  const saveFrom = section => submitRules(
    data => { setRefused(null); setSavedIn(section); rulesMutation.mutate(data) },
    () => setRefused(section),
  )
  // A tick of the rules form, with the kit's box.
  const tick = name => ({ checked: !!watchRules(name), onChange: v => setRule(name, v, { shouldDirty: true }) })
  const num = (name, label) => ({ ...regRules(name, { valueAsNumber: true }), label, error: errRules[name] })

  // ── Deposit rules form ──────────────────────────────────
  const {
    register: regDeposit,
    handleSubmit: submitDeposit,
    watch: watchDeposit,
    setValue: setDeposit,
    formState: { errors: errDeposit, isDirty: depositFormDirty },
  } = useForm({
    resolver: zodResolver(DepositSchema),
    values: deposit?.venue_id ? { ...deposit, collect: deposit.collect || 'charge', deposit_type: deposit.deposit_type || 'fixed' } : { requires_deposit: false, deposit_type: 'fixed', currency: 'GBP', collect: 'charge' },
  })

  const requiresDeposit = watchDeposit('requires_deposit')
  const holdsCards = watchDeposit('collect') === 'card_hold'

  // The bands (bookings.deposit-bands): held here, sent whole with the rule.
  const [bands, setBands] = useState([])
  const [depositError, setDepositError] = useState(null)
  useEffect(() => {
    setBands((deposit?.bands || []).map(bandForm))
    setDepositError(null)
  }, [deposit])

  const depositDirty = depositFormDirty
    || JSON.stringify(bandsToSend(bands)) !== JSON.stringify(bandsToSend((deposit?.bands || []).map(bandForm)))

  const depositMutation = useMutation({
    mutationFn: (data) => api.post(`/venues/${venueId}/deposit-rules`, data),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['deposit-rules', venueId] }),
  })

  // Another venue's rules: what was said about the last one's save goes.
  const { reset: forgetRules } = rulesMutation
  const { reset: forgetDeposit } = depositMutation
  useEffect(() => { setSavedIn(null); forgetRules(); forgetDeposit() }, [venueId, forgetRules, forgetDeposit])

  // The rule's own amount is for parties no band fits: with bands it may be left empty.
  const saveDeposit = data => {
    setDepositError(null)
    const sent = bandsToSend(bands)
    if (bandProblems(sent).length) return setDepositError('Fix the bands first: each says what is wrong.')
    if (data.requires_deposit && !data.deposit_amount && !sent.length) return setDepositError('Enter the deposit, or add a band')
    depositMutation.mutate({ ...data, deposit_amount: data.deposit_amount || null, bands: sent })
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Booking rules" says={rules?.venue_id ? inWords(rules) : null} />

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-2 pb-8">
        <ReadOnlyFieldset disabled={!canManage} className="max-w-3xl space-y-5">
          {!canManage && <ReadOnlyNotice what="the booking rules" />}

          <form onSubmit={saveFrom('when')}>
            <Section title="When guests can book" bodyClass="space-y-3">
              <Says errors={[errRules.slot_duration_mins]}>
                Each booking lasts <Num {...num('slot_duration_mins', 'Minutes each booking lasts')} /> minutes.
              </Says>
              <Says note="Time to clear and lay the table." errors={[errRules.buffer_after_mins]}>
                Then leave <Num {...num('buffer_after_mins', 'Minutes between bookings on a table')} /> minutes before the next booking on that table.
              </Says>
              <Says note="A bigger party is asked to get in touch." errors={[errRules.min_covers, errRules.max_covers]}>
                Guests can book online for <Num {...num('min_covers', 'Smallest party')} /> to <Num {...num('max_covers', 'Biggest party')} /> people.
              </Says>
              <Says note="0 is today." errors={[errRules.book_from_days, errRules.book_until_days]}>
                They can book from <Num {...num('book_from_days', 'First day ahead guests can book')} /> to <Num {...num('book_until_days', 'Last day ahead guests can book')} /> days ahead.
              </Says>
              <Says errors={[errRules.cutoff_before_mins]}>
                Online booking closes <Num {...num('cutoff_before_mins', 'Minutes before the time that online booking closes')} /> minutes before.
              </Says>
              <Says note="After that the table is offered to others." errors={[errRules.hold_mins]}>
                A guest has <Num {...num('hold_mins', 'Minutes a table is held while a guest books')} step="any" inputMode="decimal" /> minutes to finish booking, and to pay a deposit.
              </Says>
              <Check {...tick('allow_widget_bookings_after_doors_close')} label="Guests can book online after doors close"
                hint="Off: once the doors close (set in Booking hours), guests can't book online. Staff still can." />
              <SaveRow {...saveRules('when')} refused={refused === 'when' && <Refused />} />
            </Section>
          </form>

          <form onSubmit={saveFrom('tables')}>
            <Section title="Joining tables" hint="When a party needs more seats than one table has." bodyClass="space-y-2">
              <Check {...tick('allow_cross_section_combo')} label="Join tables from different sections"
                hint="Off: only tables in the same section are joined." />
              <Check {...tick('allow_non_adjacent_combo')} label="Join tables that aren't next to each other"
                hint="Off: only tables that follow each other in the Tables page's order are joined." />
              <SaveRow {...saveRules('tables')} refused={refused === 'tables' && <Refused elsewhere />} />
            </Section>
          </form>

          <form onSubmit={saveFrom('flow')}>
            <Section title="Confirming bookings" hint="The steps staff mark on a booking." bodyClass="space-y-2">
              <Check {...tick('enable_unconfirmed_flow')} label="Ring each guest to confirm"
                hint="New bookings, staff's too, start as Not confirmed until someone rings the guest and marks them Confirmed. Off: they start as Confirmed." />
              <Check {...tick('enable_reconfirmed_status')} label="Mark who you rang the day before"
                hint="Adds Re-confirmed, for a guest who said again that they are coming." />
              <Check {...tick('enable_arrived_status')} label="Mark guests as Arrived"
                hint="Adds Arrived, between Confirmed and Seated. Off if you seat guests as they come in." />
              <SaveRow {...saveRules('flow')} refused={refused === 'flow' && <Refused elsewhere />} />
            </Section>
          </form>

          {/* ── Deposit rules ─────────────────────────────── */}
          <form onSubmit={submitDeposit(saveDeposit)}>
            <Section title="Deposits" hint="Guests booking online give a card to hold their table. It can depend on the party's size and the time.">
              <Check checked={requiresDeposit} onChange={v => setDeposit('requires_deposit', v, { shouldDirty: true })} testid="deposit-on"
                label="Ask for a card with online bookings" />

              {requiresDeposit && deposit && !deposit.card_payments_ready && (
                <Note tone="due" testid="deposit-not-ready">
                  Guests can&apos;t book this venue online until card payments are set up: connect your Stripe account
                  in <a href="/orders/settings" className="underline font-medium">Online ordering setup</a>.
                </Note>
              )}
              {requiresDeposit && deposit?.card_payments_ready && (
                <Note tone="done" testid="deposit-ready">
                  Guests give their card in the booking widget. The money goes to your Stripe account.
                </Note>
              )}

              {requiresDeposit && (
                <div className="space-y-4">
                  <Field group label="What happens to the card"
                    hint={holdsCards ? 'Nothing is charged when the guest books. Their card is kept, and you charge the fee from the booking if they don\'t come.' : 'The guest pays when they book.'}>
                    <Segmented value={watchDeposit('collect')} onChange={v => setDeposit('collect', v, { shouldDirty: true })} label="What happens to the card" testid="deposit-collect"
                      options={[{ value: 'charge', label: 'Take a deposit' }, { value: 'card_hold', label: 'Keep it for a no-show fee' }]} />
                  </Field>
                  <Says note="With bands below, this is for parties no band fits. Empty: nothing." errors={[errDeposit.deposit_amount]}>
                    {holdsCards ? 'The fee is' : 'The deposit is'}
                    <Num step="0.01" inputMode="decimal" className="w-24" label="Amount" error={errDeposit.deposit_amount} {...regDeposit('deposit_amount')} data-testid="deposit-amount" />
                    <input {...regDeposit('currency')} maxLength={3} aria-label="Currency" className={cn(inputCls, 'w-20 px-2 text-center uppercase')} />
                    <select {...regDeposit('deposit_type')} aria-label="How it's worked out" className={cn(inputCls, 'w-auto')}>
                      <option value="fixed">for each booking</option>
                      <option value="per_cover">for each guest</option>
                    </select>
                  </Says>
                  {!holdsCards && (
                    <Says note="Empty: the deposit is kept when a guest cancels. Staff can always refund it from the booking." errors={[errDeposit.refund_hours_before]}>
                      It is refunded when the guest cancels at least
                      <Num label="Hours before the booking" {...regDeposit('refund_hours_before')} error={errDeposit.refund_hours_before} data-testid="deposit-refund-hours" /> hours before.
                    </Says>
                  )}
                  {holdsCards && (
                    <>
                      <Says note="Empty: only a no-show is charged." errors={[errDeposit.cancel_charge_hours]}>
                        A cancel can be charged when it is less than
                        <Num label="Hours before the booking" {...regDeposit('cancel_charge_hours')} error={errDeposit.cancel_charge_hours} data-testid="deposit-cancel-hours" /> hours before.
                      </Says>
                      <div className="text-sm rounded-xl bg-background px-4 py-3" data-testid="deposit-policy">
                        <p className="text-xs text-muted-foreground mb-1">What guests agree to before giving their card, for example:</p>
                        <p>{policyExample(watchDeposit, bands)}</p>
                      </div>
                    </>
                  )}
                  <DepositBands
                    bands={bands}
                    onChange={setBands}
                    rule={{
                      deposit_type: watchDeposit('deposit_type'),
                      deposit_amount: watchDeposit('deposit_amount'),
                      currency: watchDeposit('currency'),
                    }}
                  />
                </div>
              )}
              {depositError && <p className="text-sm text-destructive" data-testid="deposit-error">{depositError}</p>}
              <SaveRow mutation={depositMutation} dirty={depositDirty} testid="deposit-save" />
            </Section>
          </form>
        </ReadOnlyFieldset>
      </div>
    </div>
  )
}

// The policy words for an example booking, as the guest will see them (shared/deposits.js).
function policyExample(watch, bands) {
  const hours = watch('cancel_charge_hours')
  const rule = {
    requires_deposit: true, deposit_type: watch('deposit_type'), deposit_amount: watch('deposit_amount') || null,
    currency: watch('currency') || 'GBP', collect: 'card_hold', bands: bandsToSend(bands),
  }
  // The first party size from 2 that pays a fee at 19:00 makes the example.
  const covers = bandProblems(rule.bands).length ? null : [2, 4, 6, 8, 10, 20].find(n => depositPlan(rule, n, '19:00').pence > 0)
  if (!covers) return 'No party at 19:00 is asked for a fee with these amounts and bands.'
  const fee = depositPlan(rule, covers, '19:00').pence
  return 'A party of ' + covers + ' at 19:00: ' + cardPolicyText({ fee, currency: rule.currency, cancel_charge_hours: hours === '' || hours == null ? null : Number(hours) })
}
