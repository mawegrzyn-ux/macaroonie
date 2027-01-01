// src/ai/tools/loyalty.js
//
// Loyalty for Pepper: one member as the Loyalty page shows them, what staff do
// for a member at the counter, and the programme's rules.
//
//   loyalty_member         a member by name, email, phone or member number: what
//                          they have, their stamps, rewards, history and what
//                          they agreed to                    loyalty_members, view
//   loyalty_programme      whether loyalty is on, how points are earned and run
//                          out, the rewards, the stamp cards, where it works, the
//                          joining words and what needs sorting out  loyalty, view
//   change_points          points added or taken off, with why; Undo   reversible
//   give_reward            a reward on their card, free; Undo          reversible
//   take_back_reward       one they hold and haven't used           consequential
//   add_loyalty_member     a guest who agreed in person             consequential
//   update_loyalty_member  name, email, phone, tags, staff notes, off the
//                          newsletter (typed word: a person's details) destructive
//                                                          loyalty_members, manage
//
// Everything goes through the office routes (callApi), as the person. The words
// are the page's own (shared/loyaltyWords.js, shared/loyalty.js signupWords()).
// A change names one member: two who match are listed, to ask which. Cards pin
// the member by number, and every result says it: it is how a member's erasure
// finds what is kept about them here (eraseMember()). Erasing, closing a membership and setting the programme
// up are on the page.

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { SeenPin, VenueText, audited, cardStamp, pickByName, plural, sameAsCard, surnameOf, tenantVenueList, venueFor } from './util.js'
import { CHANNEL_LABELS, FEATURES, LOYALTY_CHANNELS, earnText, formatMemberNo, signupWords } from '../../../../shared/loyalty.js'
import {
  JOINED_WORDS, balanceLine, dayWords, heldLine, ledgerLine, loyaltySentence, memberState, pounds, rewardLine, stampCardLine,
  toSortOut, usedLine, visitLine, whoLine,
} from '../../../../shared/loyaltyWords.js'

export const order = 87

export const sections = {
  loyalty: { label: 'Loyalty: a member\'s points, stamps, rewards and details, and how the programme works', modules: ['loyalty_members'] },
}

export const promptLines = [
  'Loyalty: loyalty_member (one member by name, email, phone or member number: points, stamps, rewards, history, what they agreed to), ' +
    'loyalty_programme (is it on, how points are earned, rewards, stamp cards, the joining words, what needs sorting out). ' +
    'change_points adds or takes off points with a reason, give_reward gives a reward free, take_back_reward takes one back they haven\'t used, ' +
    'update_loyalty_member changes their details or takes them off the newsletter. add_loyalty_member is for a guest who agreed in person: ' +
    'without that, give the joining words to read out and ask. Lists and totals of members are ask_data on the Loyalty subjects; erasing or closing a membership and changing the programme are on the Loyalty page.',
]

const MemberText = z.string().trim().min(2).max(100).describe('Name, email, phone or member number')
const num = n => Number(n || 0).toLocaleString('en-GB')
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

/** What the group calls its points, for someone who may see the programme; else "points". */
async function pointsWord(ctx) {
  const p = await callApi(ctx, 'GET', '/api/loyalty/programme').catch(() => null)
  return p?.programme?.settings?.points?.label || 'points'
}

/** The members a person's words fit: { rows, total, one } (one: the only match, or the only exact one). */
async function findMembers(ctx, text) {
  const found = await callApi(ctx, 'GET', '/api/loyalty/members?status=all&limit=11&q=' + encodeURIComponent(text))
  const rows = found.members || [], digits = text.replace(/\D/g, '')
  // With more members than were read, another of the same name may be among the rest: only an email or a number says who.
  const exact = rows.filter(m => m.member_no === digits || sameText(m.email, text) || (found.total <= rows.length && sameText(m.name, text)))
  return { rows, total: found.total, one: rows.length === 1 ? rows[0] : exact.length === 1 ? exact[0] : null }
}

/** The one member to change, as GET /members/:id has them, or why not. */
async function memberFor(ctx, text, { programme = true } = {}) {
  const { rows, total, one } = await findMembers(ctx, text)
  if (!rows.length) throw new ToolError('No loyalty member matches "' + text + '".', 404)
  if (!one) throw new ToolError((total > 10 ? total : rows.length) + ' members match "' + text + '": ' + rows.slice(0, 6).map(m => (m.name || 'Erased member') + ' (' + whoLine(m) + ')').join('; ') + '. Ask which one.', 422)
  if (one.status !== 'active') throw new ToolError((one.name || 'That member') + (one.status === 'erased' ? ' was erased.' : '\'s membership is closed. Open it again on the Loyalty page first.'), 422)
  if (programme && !one.in_programme) throw new ToolError(one.name + ' has an account only and isn\'t in the programme. Once they agree to join, add them with the same email.', 422)
  return callApi(ctx, 'GET', '/api/loyalty/members/' + one.id)
}

const loadProgramme = ctx => callApi(ctx, 'GET', '/api/loyalty/programme')
const joiningWords = p => signupWords(p.programme.settings, p.names)

/** A change to a member's details, worked out: { m, body, before, after }. */
async function editPlan(ctx, input) {
  const { member: m } = await memberFor(ctx, input.member, { programme: false })
  const body = {}, before = [], after = []
  const change = (key, label, value, was = m[key]) => {
    if (value === undefined || (value || null) === (was || null)) return
    body[key] = value || null
    before.push(label + ': ' + (was || 'none')); after.push(label + ': ' + (value || 'none'))
  }
  change('name', 'Name', input.name)
  change('email', 'Email', input.email?.toLowerCase())
  change('phone', 'Phone', input.phone)
  change('notes', 'Staff notes', input.notes)
  const gone = (input.remove_tags || []).map(t => t.toLowerCase())
  const tags = [...(m.tags || []).filter(t => !gone.includes(t.toLowerCase())), ...(input.add_tags || [])]
    .filter((t, i, all) => all.findIndex(x => sameText(x, t)) === i)
  if (tags.join('|') !== (m.tags || []).join('|')) {
    if (tags.length > 20) throw new ToolError('A member has 20 tags at most.', 422)
    body.tags = tags
    before.push('Tags: ' + (m.tags?.join(', ') || 'none')); after.push('Tags: ' + (tags.join(', ') || 'none'))
  }
  if (input.newsletter === false && m.marketing_opt_in) { body.marketing_opt_in = false; before.push('Newsletter: yes'); after.push('Newsletter: no') }
  if (!Object.keys(body).length) throw new ToolError('That is how ' + (m.name || 'their') + ' details are already, so there is nothing to change.', 422)
  return { m, body, before, after }
}

/** The member, the reward named and what they hold of it. */
async function rewardPlan(ctx, input) {
  const d = await memberFor(ctx, input.member)
  const p = await loadProgramme(ctx)
  const offered = p.rewards.filter(r => r.is_active)
  const r = pickByName(offered, input.reward, x => x.name, 'reward', p.rewards.length ? 'Every reward is switched off.' : 'The programme has no rewards yet.')
  return { m: d.member, r, label: p.programme.settings.points.label, held: (d.rewards || []).filter(x => x.status === 'available' || x.status === 'reserved') }
}

/** The reward to take back: the newest of that name they can still use. */
async function heldPlan(ctx, input) {
  const d = await memberFor(ctx, input.member)
  const held = (d.rewards || []).filter(r => r.status === 'available')
  const r = held.find(x => x.id === input.reward) ?? pickByName(held.filter((x, i) => held.findIndex(y => y.reward_id === x.reward_id) === i), input.reward, x => x.name, 'reward', d.member.name + ' holds no reward that can be taken back.')
  return { m: d.member, r, more: held.filter(x => x.reward_id === r.reward_id).length - 1, tz: (await tenantVenueList(ctx))[0]?.timezone }
}

/** A guest to add: the programme's words, where, and whether they have an account only. */
async function addPlan(ctx, input) {
  const p = await loadProgramme(ctx)
  if (!p.programme.enabled) throw new ToolError('Loyalty is off, so nobody can join. It is switched on in Loyalty, Settings.', 422)
  const words = joiningWords(p)
  if (!input.agreed) throw new ToolError('Read them this first, and add them once they agree: "' + words.terms_text + '" The newsletter is theirs to ask for: "' + words.marketing_text + '"', 422)
  const found = await callApi(ctx, 'GET', '/api/loyalty/members?status=all&limit=11&q=' + encodeURIComponent(input.email))
  const was = (found.members || []).find(m => sameText(m.email, input.email))
  if (was?.in_programme && was.status === 'active') throw new ToolError(input.email + ' is a member already: ' + was.name + ', ' + formatMemberNo(was.member_no) + '.', 409)
  const venue = input.venue ? await venueFor(ctx, input.venue) : null
  // An account or a closed membership that comes back is changed by the join: what it had is said, and a phone not given stays.
  const before = [], after = [], differs = (label, a, b) => { if (was && (a || null) !== (b || null)) { before.push(label + ': ' + (a || 'none')); after.push(label + ': ' + (b || 'none')) } }
  const closed = was?.status === 'closed', phone = input.phone || was?.phone || null
  differs('Name', was?.name, input.name); differs('Phone', was?.phone, phone)
  // An account keeps a newsletter yes it has; a closed membership starts from what is said now.
  const keeps = !input.newsletter && !closed && !!was?.marketing_opt_in
  if (was && !!was.marketing_opt_in !== !!(input.newsletter || keeps)) differs('Newsletter', was.marketing_opt_in ? 'yes' : 'no', input.newsletter ? 'yes' : 'no')
  // The words are kept as what this guest agreed to: changed while the card waited, they are read out again.
  const seen = cardStamp([was?.id ?? null, before, after, words.terms_text, input.newsletter ? words.marketing_text : null])
  return { words, venue, account: !!was, closed, keeps, phone, before, after, link: p.web_app_url || p.hub_url || null, seen }
}

export const tools = [
  {
    name: 'loyalty_member',
    title: 'One loyalty member',
    activity: 'Looked up the loyalty member',
    readOnly: true,
    description:
      'One loyalty member in full, found by name, email, phone or member number: their points, visits and spend, the stamps on each ' +
      'card, the rewards they hold and can buy now, rewards used, their history (newest first), their details and what they agreed to and when. ' +
      'When more than one member matches it lists them, to ask which.',
    input: z.object({ member: z.string().trim().min(2).max(100).describe('Name, email, phone or member number') }),
    async run(ctx, { member }) {
      await requireStaffPermission(ctx, 'loyalty_members', 'view')
      const { rows, total, one } = await findMembers(ctx, member)
      if (!rows.length) return { members: [], message: 'No loyalty member matches "' + member + '".' }
      const [label, venues] = await Promise.all([pointsWord(ctx), tenantVenueList(ctx)])
      const tz = venues[0]?.timezone || 'Europe/London'
      if (!one) {
        return {
          members: rows.slice(0, 10).map(m => ({ name: m.name, who: whoLine(m), has: balanceLine(m, label), state: memberState(m).label, visits: visitLine(m, tz) })),
          message: (total > 10 ? total + ' members match, these are ten of them' : rows.length + ' members match') + '. Which one?',
        }
      }
      const d = await callApi(ctx, 'GET', '/api/loyalty/members/' + one.id)
      const m = d.member, s = d.summary, agreed = m.consent || {}
      const on = at => dayWords(at, false, tz)
      const held = (d.rewards || []).filter(r => r.status === 'available' || r.status === 'reserved')
      const buy = (s?.rewards || []).filter(r => r.points_cost && r.can_afford)
      return {
        name: m.name || 'Erased member', member_number: formatMemberNo(m.member_no), state: memberState(m).label,
        has: balanceLine(m, label),
        visits: visitLine(m, tz), spent: pounds(m.spend_pence),
        ...(s?.stamps?.length ? { stamp_cards: s.stamps.map(x => x.name + ': ' + x.count + ' of ' + x.needed + ' stamps') } : {}),
        rewards_held: held.length ? held.map(r => r.name + '. ' + heldLine(r, tz)) : 'none',
        ...(buy.length ? { can_buy_now: buy.map(r => r.name + ', for ' + r.points_cost.toLocaleString('en-GB') + ' ' + label) } : {}),
        ...(d.redemptions?.length ? { rewards_used: d.redemptions.slice(0, 10).map(r => r.name + '. ' + usedLine(r, label, tz)) } : {}),
        email: m.email || null, phone: m.phone || null,
        ...(m.tags?.length ? { tags: m.tags } : {}), ...(m.notes ? { staff_notes: m.notes } : {}),
        joined: [on(m.joined_at), JOINED_WORDS[m.joined_channel]].filter(Boolean).join(', ') +
          (m.in_programme ? '. In the programme since ' + on(m.loyalty_joined_at) : '. An account only, not in the programme'),
        agreed: {
          ...(agreed.terms?.at ? { to_join: on(agreed.terms.at) } : {}), ...(agreed.account?.at ? { account: on(agreed.account.at) } : {}),
          newsletter: m.marketing_opt_in ? 'yes' + (agreed.marketing?.at ? ', since ' + on(agreed.marketing.at) : '') : 'no',
        },
        history: (d.ledger || []).slice(0, 20).map(l => { const x = ledgerLine(l, tz); return [x.what + (x.change ? ' ' + x.change : ''), x.where].filter(Boolean).join(', ') }),
        ...(d.ledger?.length > 20 ? { history_note: 'The newest 20 of ' + plural(d.ledger.length, 'line') + (d.ledger.length === 200 ? ' or more' : '') + '.' } : {}),
      }
    },
  },

  {
    name: 'loyalty_programme',
    title: 'How the loyalty programme works',
    activity: 'Looked at the loyalty programme',
    readOnly: true,
    modules: ['loyalty'],
    description:
      'The loyalty programme as it is set: on or off, how points are earned and when they run out, every reward (what it gives, its ' +
      'points, where, how long it lasts), every stamp card, where and at which venues it works, the words a guest agrees to, where ' +
      'guests find their card, and what needs sorting out.',
    input: z.object({}),
    async run(ctx) {
      await requireStaffPermission(ctx, 'loyalty', 'view')
      const p = await loadProgramme(ctx)
      const s = p.programme.settings, label = s.points.label, words = joiningWords(p)
      const venues = s.venue_ids ? (await tenantVenueList(ctx)).filter(v => s.venue_ids.includes(v.id)).map(v => v.name) : null
      const rewardName = id => p.rewards.find(r => r.id === id)?.name
      const places = list => (list.length === LOYALTY_CHANNELS.length ? 'everywhere' : list.map(c => CHANNEL_LABELS[c]).join(', ') || 'nowhere')
      const fix = toSortOut(p)
      return {
        now: loyaltySentence(p), name: s.name,
        switched_on: FEATURES.filter(f => s.features[f.key]).map(f => f.label),
        earning: s.features.points ? earnText(s) + (s.points.min_spend_pence ? ' On ' + pounds(s.points.min_spend_pence) + ' or more.' : '') : 'Points are switched off, so nobody earns any.',
        ...(s.features.stamps || !p.stamp_cards.length ? {} : { stamps_note: 'Stamp cards are switched off, so nobody collects stamps on the ones below.' }),
        ...((s.features.points && s.features.rewards) || !p.rewards.length ? {} : { rewards_note: 'Points can\'t be swapped for rewards now: a reward comes from a full stamp card or from staff.' }),
        // Points a member still holds run out with points switched off too.
        points_run_out: s.points.expiry_months ? 'after ' + plural(s.points.expiry_months, 'month') + ' with nothing earned or spent, the whole balance goes' : 'never',
        earn_at: places(LOYALTY_CHANNELS.filter(c => s.channels[c].earn)), use_rewards_at: places(LOYALTY_CHANNELS.filter(c => s.channels[c].redeem)),
        venues: venues || 'every venue',
        rewards: p.rewards.map(r => ({
          name: r.name, gives: rewardLine(r, label), used_at: places(r.channels),
          ...(r.min_spend_pence ? { smallest_order: pounds(r.min_spend_pence) } : {}), ...(r.valid_days ? { lasts: plural(r.valid_days, 'day') } : {}),
          ...(r.is_active ? {} : { switched_off: true }),
        })),
        stamp_cards: p.stamp_cards.map(c => ({
          name: c.name, how: stampCardLine(c, rewardName(c.reward_id)),
          ...(c.earn.min_spend_pence ? { smallest_order: pounds(c.earn.min_spend_pence) } : {}), ...(c.earn.max_per_sale ? { most_at_once: plural(c.earn.max_per_sale, 'stamp') } : {}),
          ...(c.is_active ? {} : { switched_off: true }),
        })),
        joining_words: words.terms_text, newsletter_words: words.marketing_text,
        guests_find_it_at: [p.web_app_url, p.hub_url].filter(Boolean),
        needs_sorting_out: fix.length ? fix.map(x => x.what + ': ' + x.text) : 'nothing',
      }
    },
  },

  {
    name: 'change_points',
    class: 'reversible',
    title: 'Add or take off loyalty points',
    activity: 'Looked at their points',
    description: 'Adds points to one member or takes some off, with the reason, which stays in their history ("Missed on Friday\'s order"). Points they earned on a sale are theirs already: this is to put something right.',
    input: z.object({
      member: MemberText,
      way: z.enum(['add', 'take_off']).default('add'),
      points: z.number().int().min(1).max(1_000_000),
      reason: z.string().trim().min(1).max(200),
    }),
    confirm: true,
    editable: { points: { label: 'Points', kind: 'number' }, reason: { label: 'Why', kind: 'text' } },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const out = await callApi(ctx, 'POST', '/api/loyalty/members/' + undo.member_id + '/adjust', { body: { points: -undo.points, note: ('Undone: ' + undo.reason).slice(0, 200) } })
      return { message: undo.name + ' has ' + num(out.points) + ' ' + undo.label + ' again.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const { member: m } = await memberFor(ctx, input.member)
      const label = await pointsWord(ctx), change = input.way === 'add' ? input.points : -input.points
      // A sale worked out again after a refund can leave them below 0.
      if (m.points + change < 0) throw new ToolError(m.name + ' has ' + num(m.points) + ' ' + label + ', so ' + (change > 0 ? 'at least ' + num(-m.points) + ' have to be added to bring it to 0.' : num(input.points) + ' can\'t be taken off.'), 422)
      const what = num(input.points) + ' ' + label
      return {
        title: input.way === 'add' ? 'Give ' + m.name + ' ' + what + '?' : 'Take ' + what + ' off ' + m.name + '?',
        lines: [whoLine(m), 'Why: ' + input.reason],
        before: [balanceLine(m, label)], after: [balanceLine({ ...m, points: m.points + change }, label)],
        confirmLabel: input.way === 'add' ? 'Give them' : 'Take them off', pin: { member: m.member_no },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      return audited(ctx, 'change_points', input, async () => {
        const { member: m } = await memberFor(ctx, input.member)
        const label = await pointsWord(ctx), points = input.way === 'add' ? input.points : -input.points
        const out = await callApi(ctx, 'POST', '/api/loyalty/members/' + m.id + '/adjust', { body: { points, note: input.reason } })
        return { member: m.name, member_number: formatMemberNo(m.member_no), points: out.points, message: m.name + ' has ' + num(out.points) + ' ' + label + ' now.', _undo: { member_id: m.id, name: m.name, points, reason: input.reason, label } }
      })
    },
  },

  {
    name: 'give_reward',
    class: 'reversible',
    title: 'Give a loyalty reward',
    activity: 'Looked at the rewards',
    description: 'Gives one member a reward from the programme, free (to say sorry, a birthday): it is on their card at once. loyalty_programme lists the rewards.',
    input: z.object({
      member: MemberText,
      reward: z.string().trim().min(1).max(100).describe('The reward\'s name'),
      reason: z.string().trim().max(200).optional(),
      valid_days: z.number().int().min(1).max(3650).optional().describe('Only when they say how long; else as the reward is set'),
    }),
    confirm: true,
    editable: { reason: { label: 'Why', kind: 'text' }, valid_days: { label: 'Days it lasts', kind: 'number' } },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      await callApi(ctx, 'DELETE', '/api/loyalty/members/' + undo.member_id + '/rewards/' + undo.reward_id)
      return { message: 'The reward is off ' + undo.name + '\'s card.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const { m, held, r, label } = await rewardPlan(ctx, input)
      const days = input.valid_days ?? r.valid_days
      const has = held.filter(x => x.reward_id === r.id)
      return {
        title: 'Give ' + m.name + ' "' + r.name + '"?',
        lines: [whoLine(m), r.summary, ...(r.points_cost ? ['Worth ' + num(r.points_cost) + ' ' + label + '; it costs them nothing'] : []), days ? 'It lasts ' + plural(days, 'day') : 'It doesn\'t run out', ...(input.reason ? ['Why: ' + input.reason] : [])],
        ...(has.length || r.problems.length ? { warningTitle: 'Check', warnings: [...(has.length ? ['They hold ' + (has.length === 1 ? 'one' : has.length) + ' of these already.'] : []), ...r.problems.map(x => 'This reward isn\'t set up yet: ' + x + '.')] } : {}),
        confirmLabel: 'Give it', pin: { member: m.member_no, reward: r.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      return audited(ctx, 'give_reward', input, async () => {
        const { m, r } = await rewardPlan(ctx, input)
        const made = await callApi(ctx, 'POST', '/api/loyalty/members/' + m.id + '/rewards', { body: { reward_id: r.id, note: input.reason || null, ...(input.valid_days ? { valid_days: input.valid_days } : {}) } })
        return { member: m.name, member_number: formatMemberNo(m.member_no), reward: r.name, message: '"' + r.name + '" is on ' + m.name + '\'s card.', _undo: { member_id: m.id, reward_id: made.id, name: m.name } }
      })
    },
  },

  {
    name: 'take_back_reward',
    class: 'consequential',
    title: 'Take a loyalty reward back',
    activity: 'Looked at their rewards',
    description: 'Takes back a reward a member holds and hasn\'t used (given by mistake). It goes from their card; points they paid for it don\'t come back.',
    input: z.object({ member: MemberText, reward: z.string().trim().min(1).max(100).describe('The reward\'s name') }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const { m, r, more, tz } = await heldPlan(ctx, input)
      return {
        title: 'Take "' + r.name + '" back from ' + m.name + '?',
        lines: [whoLine(m), heldLine(r, tz), ...(more ? ['They hold ' + (more + 1) + ' of these: the newest goes'] : [])],
        ...(r.source === 'points' ? { warningTitle: 'Check', warnings: ['They bought this one, and the points don\'t come back with it.'] } : {}),
        confirmLabel: 'Take it back', pin: { member: m.member_no, reward: r.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      return audited(ctx, 'take_back_reward', input, async () => {
        const { m, r } = await heldPlan(ctx, input)
        await callApi(ctx, 'DELETE', '/api/loyalty/members/' + m.id + '/rewards/' + r.id)
        return { member: m.name, member_number: formatMemberNo(m.member_no), reward: r.name, message: '"' + r.name + '" is off ' + m.name + '\'s card.' }
      })
    },
  },

  {
    name: 'add_loyalty_member',
    class: 'consequential',
    title: 'Add a loyalty member',
    activity: 'Looked at the members',
    description:
      'Adds a guest to the loyalty programme who asked to join in person, or joins one who has an account only. agreed is true only when the ' +
      'person says the guest agreed: until then it answers with the words to read out. newsletter only if the guest asked for it. Nothing is emailed to them: they see their card by signing in with that email.',
    input: z.object({
      name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200), phone: z.string().trim().max(30).optional(),
      agreed: z.boolean().describe('The guest agreed to the joining words, in person'),
      newsletter: z.boolean().default(false), venue: VenueText.describe('Where they joined'), seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const p = await addPlan(ctx, input)
      return {
        title: (p.account ? 'Join ' : 'Add ') + input.name + (p.account ? ' to the programme?' : ' as a member?'),
        lines: [[input.email, input.phone].filter(Boolean).join(', '), ...(p.venue ? ['Joined at ' + p.venue.name] : []), 'Newsletter: ' + (input.newsletter ? 'yes, they asked for it' : p.keeps ? 'yes, as before' : 'no'), 'They agreed to: "' + p.words.terms_text + '"', ...(p.link ? ['They see their card at ' + p.link + ', signed in with that email'] : []), ...(p.closed ? ['Their closed membership opens again, with what it had'] : [])],
        ...(p.before.length ? { before: p.before, after: p.after } : {}),
        ...(input.newsletter ? { warningTitle: 'Check', warnings: ['The newsletter is only for a guest who asked for it: "' + p.words.marketing_text + '"'] } : {}),
        confirmLabel: p.account ? 'Join them' : 'Add them', pin: { ...(p.venue ? { venue: p.venue.id } : {}), seen: p.seen },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      return audited(ctx, 'add_loyalty_member', input, async () => {
        const p = await addPlan(ctx, input)
        sameAsCard(input, p.seen, 'This guest\'s account, or the joining words,')
        const m = await callApi(ctx, 'POST', '/api/loyalty/members', { body: { name: input.name, email: input.email, phone: p.phone, marketing: input.newsletter, agreed: true, venue_id: p.venue?.id ?? null } })
        return { member: m.name, member_number: formatMemberNo(m.member_no), message: m.name + ' is in the programme, member ' + formatMemberNo(m.member_no) + '.' }
      })
    },
  },

  {
    name: 'update_loyalty_member',
    class: 'destructive',
    title: 'Change a loyalty member\'s details',
    activity: 'Looked up the member',
    description:
      'Changes one member\'s name, email (where their sign-in code goes), phone, tags or staff notes, or takes them off the newsletter ' +
      '(newsletter: false; only the guest can ask for it again). Only what is given changes; null clears. Notes are for staff: what is written there is replaced, so include what should stay.',
    input: z.object({
      member: MemberText,
      name: z.string().trim().min(1).max(120).optional(), email: z.string().trim().email().max(200).optional(),
      phone: z.string().trim().max(30).nullable().optional(), notes: z.string().trim().max(2000).nullable().optional(),
      add_tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(), remove_tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
      newsletter: z.literal(false).optional(), seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      const { m, body, before, after } = await editPlan(ctx, input)
      const warnings = [
        ...(body.email ? ['Their sign-in code goes to the new address from now on.'] : []),
        ...(body.marketing_opt_in === false ? ['Only they can ask for the newsletter again.'] : []),
      ]
      return {
        title: 'Change ' + (m.name || 'this member') + '\'s details?', lines: [whoLine(m)], before, after,
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Save', confirm_word: surnameOf(m.name), pin: { member: m.member_no, seen: cardStamp(before) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'loyalty_members', 'manage')
      return audited(ctx, 'update_loyalty_member', input, async () => {
        const { m, body, before } = await editPlan(ctx, input)
        // A colleague's note or a new phone saved since isn't written over.
        sameAsCard(input, cardStamp(before), (m.name || 'This member') + '\'s details')
        const row = await callApi(ctx, 'PATCH', '/api/loyalty/members/' + m.id, { body })
        return { member: row.name, member_number: formatMemberNo(m.member_no), message: 'Saved.' }
      })
    },
  },
]
