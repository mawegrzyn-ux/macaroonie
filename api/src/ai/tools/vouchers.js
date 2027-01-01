// src/ai/tools/vouchers.js
//
// Gift vouchers for Pepper (gift vouchers step P2; docs/VOUCHERS.md 11).
// Permissions are the Gift vouchers page's:
//
//   find_voucher      a voucher by its number, the last 4 of its code with a
//                     name, a buyer's or recipient's name, or a whole email     vouchers, view
//   voucher_summary   what is owed on vouchers now, sold and redeemed this
//                     month, expiring in 30 days, how many in each status       vouchers, view
//   resend_voucher    a voucher's email again, to the address on file           vouchers, use
//   extend_voucher    a later expiry, with a reason                             vouchers, manage
//   cancel_voucher    cancel a voucher (its value is lost), with a reason        vouchers, manage + owner or admin
//
// Reads and changes go through the office routes (callApi), as the person, so
// the routes' checks hold. Pepper never takes or shows a code: audit() keeps
// a change tool's input and the chat keeps every call's, so a whole code
// typed in is refused before anything is looked up (looksLikeCode() for a
// field that holds one value, codeInText() for a reason's words), and a
// voucher is named by its number (V and 8 digits), never its code. Nothing
// here is offered to the guest chat.

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission, isStaff } from '../context.js'
import { audited, money, plural } from './util.js'
import {
  looksLikeCode, codeInText, normaliseVoucherNo, STATUS_WORDS, KIND_WORDS, SELL_WORDS, actionProblem, resendProblem, wasSold, extendProblem, dayWords, localDay, REASON_MAX, CANCEL_WORD,
} from '../../../../shared/vouchers.js'

const NO_CODES = 'A voucher\'s code is never typed to Pepper: give its number (V and 8 digits, on the voucher and the receipt), or the last 4 characters of its code with the buyer\'s or recipient\'s name.'

const VoucherNo = z.string().trim().min(1).max(20).describe('The voucher number: V and 8 digits, as on the voucher (never its code)')
const Reason = z.string().trim().min(1).max(REASON_MAX)
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD')
const pounds = pence => money((Number(pence) || 0) / 100)

/**
 * Refuse a voucher code, whole or near, before anything is used: a field that
 * holds one value (a number, a name, a last 4, an email) by looksLikeCode(),
 * a reason's words by codeInText(), which finds a code inside a sentence and
 * lets "Extended by 30 days" through.
 */
function noCode(...values) {
  for (const v of values) if (typeof v === 'string' && looksLikeCode(v)) throw new ToolError(NO_CODES, 422)
}
function noCodeInWords(...texts) {
  for (const t of texts) if (typeof t === 'string' && codeInText(t)) throw new ToolError(NO_CODES, 422)
}

/** A voucher in the words Pepper is given: no code, no email, no ids. */
function voucherLine(v) {
  // An item voucher with no use left was used only when somebody used it: one that expired, was cancelled or was
  // never sold has none either.
  const itemLeft = () => (Number(v.uses_left) > 0 ? 'not used yet' : v.last_used_at || (v.state || v.status) === 'used' ? 'used' : wasSold(v) ? 'never used' : 'not sold')
  const left = v.kind === 'item' ? itemLeft() : pounds(v.balance_pence) + ' left of ' + pounds(v.face_value_pence)
  return {
    voucher: v.voucher_no,
    design: v.design_name || null,
    kind: KIND_WORDS[v.kind] || v.kind,
    status: STATUS_WORDS[v.state || v.status] || v.state || v.status,
    value: left,
    ...(v.sold_channel ? { sold: (SELL_WORDS[v.sold_channel] || v.sold_channel) + (v.sold_venue_name ? ' at ' + v.sold_venue_name : v.sold_channel !== 'till' ? ' (Head office)' : '') } : {}),
    ...(v.activated_at ? { sold_on: localDay(v.activated_at, v.time_zone || 'Europe/London') } : {}),
    ...(v.expires_on ? { expires: v.expires_on } : {}),
    ...(v.buyer_name ? { bought_by: v.buyer_name } : {}),
    ...(v.from_name && v.from_name !== v.buyer_name ? { from: v.from_name } : {}),
    ...(v.recipient_name ? { for: v.recipient_name } : {}),
  }
}

/** The one voucher a number names, as the office sees it: { id, view }. */
async function voucherByNo(ctx, raw) {
  noCode(raw)
  const no = normaliseVoucherNo(raw)
  if (!no) throw new ToolError('"' + String(raw).slice(0, 20) + '" isn\'t a voucher number: it is V and 8 digits, as on the voucher.', 422)
  const out = await callApi(ctx, 'GET', '/api/vouchers?q=' + encodeURIComponent(no) + '&limit=5')
  const hit = (out.rows || []).find(r => r.voucher_no === no)
  if (!hit) throw new ToolError('No gift voucher has the number ' + no + '.', 404)
  return callApi(ctx, 'GET', '/api/vouchers/' + hit.id)
}

/** The voucher a card pinned (its id), or the one its number names. */
async function pinnedVoucher(ctx, input) {
  noCode(input.voucher)
  noCodeInWords(input.reason)
  if (input.voucher_id) {
    const v = await callApi(ctx, 'GET', '/api/vouchers/' + input.voucher_id)
    if (v.voucher_no !== normaliseVoucherNo(input.voucher)) throw new ToolError('That card is for another voucher: ask again.', 409)
    return v
  }
  return voucherByNo(ctx, input.voucher)
}

const OWNER_ADMIN_ONLY = 'Only owners and admins can cancel a gift voucher. Ask one of them.'

/** Cancel is Manage plus owner or admin at the route (OWNER_ADMIN): the role is checked before the
 *  card, as the route's requireRole() does (GET /api/me's role, and on a shared device the office
 *  person switched in), so the card never promises what Confirm refuses (roles.js ownerFirst()). */
async function ownerOrAdmin(ctx) {
  if (!isStaff(ctx)) throw new ToolError('Not available here', 403)
  const me = await callApi(ctx, 'GET', '/api/me')
  const acting = ctx.principal?.acting
  const ok = r => r === 'owner' || r === 'admin'
  if (!ok(me?.role) || (acting?.kind === 'office' && !ok(acting.role))) throw new ToolError(OWNER_ADMIN_ONLY, 403)
}

/** Where these tools come in Pepper's list (tools/files.js gathers by it, then by file name). */
export const order = 84

export const sections = {
  vouchers: { label: 'Gift vouchers: looking vouchers up, their totals, re-sending, extending and cancelling', modules: ['vouchers'] },
}

export const promptLines = [
  '- Gift vouchers: find_voucher (by its number, the last 4 of its code with a name, a buyer\'s or recipient\'s name, or a whole email), voucher_summary (what is owed on vouchers, sold and redeemed this month, expiring soon), resend_voucher, extend_voucher, cancel_voucher. Reports on vouchers (the liability, sales, redemptions, breakage) are ask_data on the Gift vouchers subjects.',
]

export const promptNotes = [
  'Gift vouchers: never ask for, repeat or write down a voucher\'s code (it is what spends it); name a voucher by its number (V and 8 digits), or the last 4 of its code with a name. If someone types a whole code, say you can\'t take codes and ask for the number. Cancelling a voucher loses its value for good: only when asked, with the reason they give.',
]

export const tools = [
  {
    name: 'find_voucher',
    section: 'vouchers',
    title: 'Find a gift voucher',
    activity: 'Looked up gift vouchers',
    readOnly: true,
    description:
      'Finds gift vouchers by their number (V and 8 digits), by the last 4 characters of the code together with the buyer\'s ' +
      'or recipient\'s name, by a buyer\'s or recipient\'s name or the name it is from, or by a whole email address. Gives each one\'s number, ' +
      'design, kind, status, what is left on it, where and when it was sold, when it expires and the names on it. Never ' +
      'takes or shows a code.',
    input: z.object({
      number: VoucherNo.optional(),
      last4: z.string().trim().length(4).optional().describe('The last 4 characters of the code; needs a name too'),
      name: z.string().trim().min(2).max(120).optional().describe('The buyer\'s or recipient\'s name, or part of it'),
      email: z.string().trim().max(200).email().optional().describe('The buyer\'s or recipient\'s whole email address'),
    }),
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'view')
      noCode(input.number, input.last4, input.name, input.email)
      if (input.number) return { vouchers: [voucherLine(await voucherByNo(ctx, input.number))] }
      if (input.last4 && !input.name) throw new ToolError('The last 4 of a code needs the buyer\'s or recipient\'s name with it.', 422)
      const q = input.email || input.name
      if (!q) throw new ToolError('Give the voucher number, a name or an email.', 422)
      // A name of 4 letters would also find vouchers by the last 4 of their code (searchVouchers()
      // looks a 4-character text up both ways): only rows that carry the name count, so the last 4
      // alone never finds a voucher (review fixes). With a last 4 every name match is read.
      const out = await callApi(ctx, 'GET', '/api/vouchers?q=' + encodeURIComponent(q) + '&limit=' + (input.last4 ? 200 : 50))
      const hint = input.last4 ? input.last4.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1') : null
      const said = input.email ? null : input.name.toLowerCase()
      const hasName = r => !said || [r.buyer_name, r.recipient_name, r.from_name].some(n => n && n.toLowerCase().includes(said))
      const rows = (out.rows || []).filter(r => hasName(r) && (!hint || r.code_hint === hint))
      if (!rows.length) return { vouchers: [], message: 'No gift voucher matches that.' }
      return {
        vouchers: rows.slice(0, 10).map(voucherLine),
        ...(rows.length > 10 || out.more ? { more: 'There are more: give the voucher number or more of the name.' } : {}),
      }
    },
  },

  {
    name: 'voucher_summary',
    section: 'vouchers',
    title: 'Gift voucher totals',
    activity: 'Looked at the gift voucher totals',
    readOnly: true,
    description:
      'The Gift vouchers page\'s totals: what is owed on vouchers now (the liability, with the VAT already paid at sale on ' +
      'item vouchers and the value less it), sold and redeemed this month (the home venue\'s calendar month; redeemed less ' +
      'what was given back), value expiring in the next 30 days, and how many vouchers are in each status.',
    input: z.object({}),
    async run(ctx) {
      await requireStaffPermission(ctx, 'vouchers', 'view')
      const s = await callApi(ctx, 'GET', '/api/vouchers/summary')
      return {
        owed_now: pounds(s.outstanding.gross) + ' on ' + plural(s.outstanding.count, 'voucher'),
        vat_paid_at_sale: pounds(s.outstanding.spv_vat),
        owed_less_vat_paid: pounds(s.outstanding.net),
        sold_this_month: pounds(s.sold.pence) + ' (' + plural(s.sold.count, 'voucher') + ')',
        redeemed_this_month: pounds(s.redeemed.pence),
        expiring_in_30_days: pounds(s.expiring.pence) + ' on ' + plural(s.expiring.count, 'voucher'),
        statuses: Object.fromEntries(Object.entries(s.statuses || {}).map(([k, n]) => [STATUS_WORDS[k] || (k === 'never_sold' ? 'Never sold' : k), n])),
      }
    },
  },

  {
    name: 'resend_voucher',
    section: 'vouchers',
    class: 'consequential',
    needs: 'use',
    title: 'Send a gift voucher again',
    description:
      'Sends a gift voucher\'s email again to the address on file (the recipient\'s, or the buyer\'s for a voucher they ' +
      'bought for themselves), at most 5 times in 24 hours. It can\'t send to a new address: change the recipient on the ' +
      'Gift vouchers page for that.',
    preconditions: ['The voucher is active or on hold and has an email address on file.', 'It hasn\'t been sent again 5 times in 24 hours.'],
    input: z.object({
      voucher: VoucherNo,
      voucher_id: z.string().uuid().optional().describe('Leave out: the card pins it'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'use')
      const v = await pinnedVoucher(ctx, input)
      const why = resendProblem(v)   // the route's own rule: who holds it, and an address on file
      if (why) throw new ToolError(why, 409)
      const to = v.recipient_email_hint || v.buyer_email_hint
      return {
        title: 'Send gift voucher ' + v.voucher_no + ' again?',
        lines: [
          (v.design_name ? v.design_name + ', ' : '') + voucherLine(v).value + '.',
          'It goes to the address on file (' + to + ').',
        ],
        confirmLabel: 'Send it again',
        pin: { voucher_id: v.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'use')
      const v = await pinnedVoucher(ctx, input)
      return audited(ctx, 'resend_voucher', { voucher: v.voucher_no }, async () => {
        await callApi(ctx, 'POST', '/api/vouchers/' + v.id + '/resend', { body: {} })
        return { voucher: v.voucher_no, message: 'Gift voucher ' + v.voucher_no + ' is on its way again to the address on file.' }
      })
    },
  },

  {
    name: 'extend_voucher',
    section: 'vouchers',
    class: 'consequential',
    title: 'Extend a gift voucher',
    description:
      'Gives a gift voucher a later expiry date (the last day it can be spent), with the reason. On an expired voucher it ' +
      'also puts back the value that expired. The date must be after today and after its expiry now.',
    preconditions: ['The voucher was sold and isn\'t cancelled.', 'The new date is after today and after its expiry now.'],
    input: z.object({
      voucher: VoucherNo,
      expires_on: DAY.describe('The new last day it can be spent, YYYY-MM-DD'),
      reason: Reason.describe('Why, in the person\'s words'),
      voucher_id: z.string().uuid().optional().describe('Leave out: the card pins it'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'manage')
      const v = await pinnedVoucher(ctx, input)
      const why = extendProblem(v, input.expires_on, { tz: v.time_zone || 'Europe/London' })
      if (why) throw new ToolError(why, 422)
      return {
        title: 'Extend gift voucher ' + v.voucher_no + '?',
        before: ['Expires ' + (v.expires_on ? dayWords(v.expires_on) : 'never')],
        after: ['Expires ' + dayWords(input.expires_on)],
        lines: [
          (v.design_name ? v.design_name + ', ' : '') + voucherLine(v).value + '.',
          ...(v.state === 'expired' || v.status === 'expired' ? ['It has expired: the value that expired is put back.'] : []),
          'Reason: ' + input.reason,
        ],
        confirmLabel: 'Extend it',
        pin: { voucher_id: v.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'manage')
      const v = await pinnedVoucher(ctx, input)
      return audited(ctx, 'extend_voucher', { voucher: v.voucher_no, expires_on: input.expires_on, reason: input.reason }, async () => {
        await callApi(ctx, 'POST', '/api/vouchers/' + v.id + '/extend', { body: { expires_on: input.expires_on, reason: input.reason } })
        return { voucher: v.voucher_no, expires_on: input.expires_on, message: 'Gift voucher ' + v.voucher_no + ' now lasts until ' + dayWords(input.expires_on) + '.' }
      })
    },
  },

  {
    name: 'cancel_voucher',
    section: 'vouchers',
    class: 'destructive',
    destructive: true,
    title: 'Cancel a gift voucher',
    description:
      'Cancels a gift voucher with the reason: what is left on it is lost and it can never be spent again. Owners and ' +
      'admins only. A website purchase\'s card payment isn\'t refunded by this: refunds are on the Sales tab.',
    preconditions: ['The person is an owner or admin with Gift vouchers Manage.', 'The voucher isn\'t cancelled already.'],
    input: z.object({
      voucher: VoucherNo,
      reason: Reason.describe('Why, in the person\'s words'),
      voucher_id: z.string().uuid().optional().describe('Leave out: the card pins it'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'manage')
      await ownerOrAdmin(ctx)
      const v = await pinnedVoucher(ctx, input)
      const why = actionProblem(v, 'cancel')
      if (why) throw new ToolError(why, 409)
      return {
        title: 'Cancel gift voucher ' + v.voucher_no + '?',
        lines: [
          (v.design_name ? v.design_name + ', ' : '') + voucherLine(v).value + '.',
          'What is left on it is lost, and it can\'t be spent again. This can\'t be undone.',
          'Reason: ' + input.reason,
        ],
        confirmLabel: 'Cancel the voucher',
        confirm_word: CANCEL_WORD,
        pin: { voucher_id: v.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'vouchers', 'manage')
      await ownerOrAdmin(ctx)
      const v = await pinnedVoucher(ctx, input)
      return audited(ctx, 'cancel_voucher', { voucher: v.voucher_no, reason: input.reason }, async () => {
        await callApi(ctx, 'POST', '/api/vouchers/' + v.id + '/cancel', { body: { reason: input.reason, confirm: CANCEL_WORD } })
        return { voucher: v.voucher_no, message: 'Gift voucher ' + v.voucher_no + ' is cancelled.' }
      })
    },
  },
]
