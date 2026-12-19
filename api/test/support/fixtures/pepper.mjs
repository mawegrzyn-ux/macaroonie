// Pepper: an access token for the connectors, the AI settings, a chat
// with a message and a card waiting for an answer (written here: chats only
// come from the model), a slide deck in that chat (363), a form draft
// (migration 275), a capture (281), a field of the group's own and its value
// on a supplier (285), and a rule with one run (286).
import { sql } from '../app.mjs'
import { MONDAY } from './parts.mjs'
import { normaliseDeck } from '../../../../shared/pepperDecks.js'

export const order = 220
export const kinds = { deckId: ['ai_decks'] }

export async function fill(ctx) {
  const { mark, sub, tenantId, step, post, patch, put, get, V } = ctx
  // A field of the group's own on suppliers (migration 285), and its value on one.
  const field = await step('custom field', () => post('/api/custom-fields', { object_key: 'purchasing.suppliers', label: 'Payment terms', type: 'choice', options: ['7 days', '30 days'] }))
  // A rule made from a sentence (migration 286), saved as Confirm saves it, and one run of it.
  const rule = await step('rule', () => post('/api/ai/rules', {
    rule: { name: mark + ' Warm fridge', trigger: 'fridge_reading', conditions: { above: 30 }, venue_id: V, action_tool: 'add_hs_action', action_input: { task: 'Check {equipment}' } },
    sentence: 'when a fridge reads above 30 add an H&S action',
  }))
  if (rule) {
    await sql`INSERT INTO pepper_rule_firings (tenant_id, rule_id, event_key, day, status, result)
              VALUES (${tenantId}, ${rule.id}, 'fridge_reading:fixture', ${MONDAY}, 'done', ${sql.json({ message: 'Added to the action log.' })})`
  }
  if (field) {
    const sups = await step('suppliers for a custom value', () => get('/api/suppliers'))
    if (sups?.[0]) await step('custom value', () => patch('/api/suppliers/' + sups[0].id, { custom: { [field.field_key]: '30 days' } }))
  }
  await step('access token', () => post('/api/ai/tokens', { name: mark + ' Claude Code' }))
  await step('form draft', () => put('/api/form-drafts', { form: 'delivery', venue_id: V, day: MONDAY, values: { supplier: mark + ' Fresh Co', notes: mark + ' two boxes short' } }))
  await step('ai settings', () => patch('/api/ai/settings', { guest_chat_enabled: false, chat_retention_days: 90 }))
  // A capture waiting on For review (migration 281): words, no model call.
  await step('capture', () => post('/api/ai/captures', { venue_id: V, kind: 'text', note: mark + ' bread short by 14 loaves' }))
  const [conv] = await sql`
    INSERT INTO ai_conversations (tenant_id, channel, user_sub, user_email, system_prompt, title, model_tier)
    VALUES (${tenantId}, 'staff_chat', ${sub}, ${sub + '@test.local'}, 'test', ${mark + ' chat'}, 'fast') RETURNING id
  `
  await sql`INSERT INTO ai_messages (conversation_id, tenant_id, seq, role, content) VALUES (${conv.id}, ${tenantId}, 1, 'user', ${sql.json([{ type: 'text', text: mark + ' hello' }])})`
  // One model request (migration 271): written by addUsage() after a model call.
  await sql`INSERT INTO ai_requests (tenant_id, channel, use, model, input_tokens, output_tokens, units, cost_usd, ms)
            VALUES (${tenantId}, 'staff_chat', 'chat', 'claude-sonnet-5-5', 1200, 80, 3400, 0.0032, 1800)`
  await sql`INSERT INTO ai_pending_actions (tenant_id, conversation_id, tool_use_id, tool, input, card, expires_at)
            VALUES (${tenantId}, ${conv.id}, 'toolu_x', 'set_rota', ${sql.json({})}, ${sql.json({ title: mark + ' card', lines: [] })}, now() + interval '30 minutes')`
  // A slide deck in the chat (migration 363), as make_deck keeps it: its
  // checked slides, so GET /api/ai/decks/:id draws it.
  const input = {
    title: mark + ' Week 50', kind: 'slides',
    slides: [
      { layout: 'title', heading: mark + ' Week 50 at a glance' },
      { layout: 'table', heading: 'Sales by venue', table: { columns: [{ label: 'Venue' }, { label: 'Net', format: 'money' }], rows: [['Soho', 1200], ['Leeds', 950]] } },
    ],
  }
  const deck = normaliseDeck(input, { currency: 'GBP' })
  await sql`INSERT INTO ai_decks (tenant_id, conversation_id, deck_key, version, title, kind, spec, bytes)
            VALUES (${tenantId}, ${conv.id}, gen_random_uuid(), 1, ${deck.title}, ${deck.kind}, ${sql.json({ slides: deck.slides })}, ${Buffer.byteLength(JSON.stringify(input))})`
}
