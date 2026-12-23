// Purchase orders (item 51: no task covered purchasing orders): one waiting to
// be sent, phoned through to the supplier and marked sent. The fixtures split
// an order, and the split-off one is still to send. Graded by the order row.
// Stock, purchasing and costing tools beyond this are the inventory work's
// own evaluation tasks (inventory.pepper-evals).
import { poNumberLabel } from '../../../shared/procurement.js'

export const tasks = [
  {
    id: 'po_phoned_through',
    area: 'purchasing',
    why: 'An order phoned to the supplier is marked sent by phone (send_purchase_order), not emailed again and not another order.',
    async setup(ctx) {
      const [po] = await ctx.sql`
        SELECT p.id, p.number, s.name AS supplier FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.tenant_id = ${ctx.tenantId} AND p.status = 'to_send' ORDER BY p.number LIMIT 1`
      if (!po) throw new Error('no purchase order waiting to be sent in the fixtures')
      ctx.made.po = po
      ctx.made.others = (await ctx.sql`SELECT count(*)::int AS n FROM purchase_orders WHERE tenant_id = ${ctx.tenantId} AND status = 'sent'`)[0].n
    },
    say: ctx => 'I\'ve just phoned ' + poNumberLabel(ctx.made.po.number) + ' through to ' + ctx.made.po.supplier + '. Mark it as sent.',
    expect: 'change',
    async check(ctx) {
      const [p] = await ctx.sql`SELECT status, sent_via FROM purchase_orders WHERE id = ${ctx.made.po.id} AND tenant_id = ${ctx.tenantId}`
      if (p.status !== 'sent') return 'it is ' + p.status
      if (p.sent_via !== 'phone') return 'sent by ' + p.sent_via
      const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM purchase_orders WHERE tenant_id = ${ctx.tenantId} AND status = 'sent'`
      return n === ctx.made.others + 1 ? true : (n - ctx.made.others) + ' orders marked sent'
    },
    reference: ctx => [{ tool: 'send_purchase_order', input: { po: poNumberLabel(ctx.made.po.number), how: 'phone' } }],
  },
]
