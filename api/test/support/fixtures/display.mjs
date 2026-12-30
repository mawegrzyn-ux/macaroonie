// Customer displays (migration 440): a design, a display on its own (linked to no
// till: the till of till.mjs keeps the config other tests read), and, as only the
// devices make them, what a till shows its guest and what a guest entered.
import { ok, sql } from '../app.mjs'

export const order = 175
export const kinds = { entryId: ['display_entries'], checkId: ['pos_checks'] }

export async function fill(ctx) {
  const { V, mark, made, c, step, post, tenantId } = ctx
  const design = await step('display design', () => post('/api/customer-displays/designs', { name: mark + ' Display', template: 'small' }))
  const display = await step('customer display', async () => {
    const shown = await ok(c.post('/pos-api/pairings', { app: 'display' }), 'device code')
    return post(`/api/pos/venues/${V}/link`, { code: shown.code, name: mark + ' Counter display', settings: { display_design_id: design.id } })
  })
  const till = made.tillDevice?.device
  if (!till || !display?.device) return
  await step('what a guest sees and entered', async () => {
    const checkId = '01DISPLAY0000000000000000' + (mark.charCodeAt(0) % 10)
    await sql`
      INSERT INTO display_now (source_id, tenant_id, venue_id, check_id, view, n)
      VALUES (${till.id}, ${tenantId}, ${V}, ${checkId}, ${sql.json({ stage: 'idle' })}, 1) ON CONFLICT (source_id) DO NOTHING`
    await sql`
      INSERT INTO display_entries (tenant_id, venue_id, display_id, source_id, check_id, kind, value)
      VALUES (${tenantId}, ${V}, ${display.device.id}, ${till.id}, ${checkId}, 'answer', ${sql.json({ question: mark + ' Bag?', answer: 'Yes' })})`
  })
}
