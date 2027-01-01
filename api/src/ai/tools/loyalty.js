// src/ai/tools/loyalty.js
//
// Loyalty for Pepper: one member as the Loyalty page shows them, read only.
//
//   loyalty_member   a member by name, email, phone or member number: what
//                    they have, their stamps, rewards, history and what they
//                    agreed to                              loyalty_members, view
//
// Reads go through the office routes (callApi), as the person. The words are
// the page's own (shared/loyaltyWords.js). Changing points, giving a reward and
// a member's details are on the page.

import { z } from 'zod'
import { callApi, requireStaffPermission } from '../context.js'
import { plural, tenantVenueList } from './util.js'
import { formatMemberNo } from '../../../../shared/loyalty.js'
import {
  JOINED_WORDS, balanceLine, dayWords, heldLine, ledgerLine, memberState, pounds, usedLine, visitLine, whoLine,
} from '../../../../shared/loyaltyWords.js'

export const order = 87

export const sections = {
  loyalty: { label: 'Loyalty: one member\'s points, stamps, rewards and history', modules: ['loyalty_members'] },
}

export const promptLines = [
  'Loyalty: loyalty_member (one member by name, email, phone or member number: points, stamps, rewards, history, what they agreed to). ' +
    'Lists and totals of members are ask_data on the Loyalty subjects; adding points or giving a reward is done on the Loyalty page.',
]

/** What the group calls its points, for someone who may see the programme; else "points". */
async function pointsWord(ctx) {
  const p = await callApi(ctx, 'GET', '/api/loyalty/programme').catch(() => null)
  return p?.programme?.settings?.points?.label || 'points'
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
      const found = await callApi(ctx, 'GET', '/api/loyalty/members?status=all&limit=11&q=' + encodeURIComponent(member))
      const rows = found.members || []
      if (!rows.length) return { members: [], message: 'No loyalty member matches "' + member + '".' }
      const [label, venues] = await Promise.all([pointsWord(ctx), tenantVenueList(ctx)])
      const tz = venues[0]?.timezone || 'Europe/London'
      const said = member.toLowerCase(), digits = member.replace(/\D/g, '')
      const exact = rows.filter(m => m.member_no === digits || (m.email || '').toLowerCase() === said || (m.name || '').toLowerCase() === said)
      const one = rows.length === 1 ? rows[0] : exact.length === 1 ? exact[0] : null
      if (!one) {
        return {
          members: rows.slice(0, 10).map(m => ({ name: m.name, who: whoLine(m), has: balanceLine(m, label), state: memberState(m).label, visits: visitLine(m, tz) })),
          message: (found.total > 10 ? found.total + ' members match, these are ten of them' : rows.length + ' members match') + '. Which one?',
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
]
