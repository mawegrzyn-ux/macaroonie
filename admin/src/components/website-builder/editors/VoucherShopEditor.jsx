// Editor for the Gift voucher shop block (gift vouchers step W2): display
// options only. What is sold, its cards and its words are the Gift vouchers
// page's (designs and Settings); the block reads them live. It sits on the
// built-in Gift vouchers page (/vouchers) and can go on any page.
// See api/src/views/site/blocks/voucher_shop.eta.
import { Link } from 'react-router-dom'
import { FormRow } from '../shared'
import { ThemeColourPicker } from '../ThemeColourPicker'
import { useVoucherShop } from '../canvas/voucherBlocks'

const input = 'w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]'
const note = 'text-xs rounded-md bg-amber-50 text-amber-900 border border-amber-200 p-2'

export function VoucherShopEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: shop, isError } = useVoucherShop()
  const container = ['narrow', 'boxed', 'wide'].includes(data.container) ? data.container : 'boxed'
  return (
    <div className="space-y-3" data-testid="voucher-shop-editor">
      {shop && !shop.on && (
        <p className={note} data-testid="voucher-shop-off">Hidden on the website: gift vouchers are switched off (Gift vouchers, Settings).</p>
      )}
      {shop?.on && !shop.designs?.length && (
        <p className={note} data-testid="voucher-shop-none">
          No design is on sale on the website yet: put a design on sale with Website ticked under where it is sold.
        </p>
      )}
      {shop?.on && !shop.payment?.ready && (
        <p className={note} data-testid="voucher-shop-no-payments">
          Card payments aren&apos;t set up: guests see your vouchers but can&apos;t buy them until Stripe is connected (Ordering setup).
        </p>
      )}
      {isError && <p className="text-xs text-destructive">Could not load your gift vouchers.</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Link to="/vouchers?tab=designs" className="text-xs text-primary underline inline-flex items-center min-h-[32px]">Gift voucher designs</Link>
        <Link to="/vouchers?tab=settings" className="text-xs text-primary underline inline-flex items-center min-h-[32px]">Gift voucher settings</Link>
      </div>
      <FormRow label="Heading" hint="Blank: the title in Gift vouchers, Settings, Website.">
        <input value={data.heading || ''} onChange={e => set('heading')(e.target.value)} placeholder={shop?.site?.title || 'Gift vouchers'} className={input} data-testid="voucher-shop-heading" />
      </FormRow>
      <FormRow label="Words under it" hint="Blank: the line in Gift vouchers, Settings, Website.">
        <textarea rows={2} value={data.intro || ''} onChange={e => set('intro')(e.target.value)} placeholder={shop?.site?.intro || ''} className={input} data-testid="voucher-shop-intro" />
      </FormRow>
      <label className="flex items-start gap-2 text-sm min-h-[36px] cursor-pointer">
        <input type="checkbox" className="mt-0.5" checked={data.show_face !== false} onChange={e => set('show_face')(e.target.checked)} data-testid="voucher-shop-show-face" />
        <span>Show the card<span className="block text-xs text-muted-foreground mt-0.5">Each design&apos;s card, and the chosen one drawn as the guest fills it in.</span></span>
      </label>
      <FormRow label="Width">
        <div className="grid grid-cols-3 gap-1.5">
          {[['narrow', 'Narrow'], ['boxed', 'Boxed'], ['wide', 'Wide']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => set('container')(k)} aria-pressed={container === k}
              className={'text-sm border rounded-md px-2 py-2 min-h-[44px] touch-manipulation ' + (container === k ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent')}>
              {label}
            </button>
          ))}
        </div>
      </FormRow>
      <FormRow label="Buttons">
        <ThemeColourPicker value={data.accent || 'primary'} onChange={set('accent')} allowNone={false} />
      </FormRow>
      <FormRow label="Boxes" hint="The background of the steps' boxes.">
        <ThemeColourPicker value={data.panel || 'surface'} onChange={set('panel')} allowNone={false} />
      </FormRow>
    </div>
  )
}

/**
 * The balance look-up block (voucher_balance) on the built-in Gift vouchers
 * page: nothing to set until gift vouchers step W3 builds it.
 */
export function VoucherBalanceEditor() {
  return (
    <p className="text-sm text-muted-foreground" data-testid="voucher-balance-editor">
      Guests will check what is left on a gift voucher here, with its code and email or their account. It comes in
      the next update and shows nothing on your website until then. Keep it on the Gift vouchers page.
    </p>
  )
}
