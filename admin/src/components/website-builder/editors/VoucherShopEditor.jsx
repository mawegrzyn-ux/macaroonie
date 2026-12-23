// Editors for the Gift voucher shop block (gift vouchers step W2) and the
// Gift voucher balance block (step W3): display options only. What is sold,
// its cards and its words are the Gift vouchers page's (designs and
// Settings); the blocks read them live. Both sit on the built-in Gift
// vouchers page (/vouchers) and can go on any page.
// See api/src/views/site/blocks/voucher_shop.eta and voucher_balance.eta.
import { ErrorNote } from '@/components/kit'
import { useVoucherShop } from '../canvas/voucherBlocks'
import { Choice, ColourRow, Elsewhere, Fold, Hint, Line, Off, Tick, Words } from './parts'

const WIDTHS = [['narrow', 'Narrow'], ['boxed', 'Normal'], ['wide', 'Wide']]
const NOT_READ = { message: 'Your gift vouchers couldn\'t be read. Reload the page to try again.' }

function Colours({ data, set, boxes }) {
  return (
    <div>
      <Fold id="voucher-colours" title="Colours" says="Of the buttons and the boxes.">
        <ColourRow label="Buttons" required value={data.accent || 'primary'} onChange={set('accent')} />
        <ColourRow label="Boxes" hint={boxes} required value={data.panel || 'surface'} onChange={set('panel')} />
      </Fold>
    </div>
  )
}

export function VoucherShopEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: shop, isError } = useVoucherShop()
  const container = ['narrow', 'boxed', 'wide'].includes(data.container) ? data.container : 'boxed'
  return (
    <div className="space-y-4" data-testid="voucher-shop-editor">
      {shop && !shop.on && <Off testid="voucher-shop-off">Guests don&apos;t see this block: gift vouchers are switched off (Gift vouchers, Settings).</Off>}
      {shop?.on && !shop.designs?.length && (
        <Off testid="voucher-shop-none">No design is on sale on the website yet. Put one on sale, with Website ticked under where it is sold.</Off>
      )}
      {shop?.on && !shop.payment?.ready && (
        <Off testid="voucher-shop-no-payments">
          Card payments aren&apos;t set up: guests see your vouchers but can&apos;t buy them until Stripe is connected (Online ordering setup).
        </Off>
      )}
      {isError && <ErrorNote error={NOT_READ} />}
      <Line label="Heading" hint="Empty: the title from Gift vouchers, Settings." value={data.heading} onChange={set('heading')}
        placeholder={shop?.site?.title || 'Gift vouchers'} testid="voucher-shop-heading" />
      <Words label="Words under it" rows={2} hint="Empty: the line from Gift vouchers, Settings." value={data.intro} onChange={set('intro')}
        placeholder={shop?.site?.intro || ''} testid="voucher-shop-intro" />
      <Tick label="Show the card" hint="Each design's card, and the chosen one as the guest fills it in." checked={data.show_face !== false} onChange={set('show_face')} testid="voucher-shop-show-face" />
      <Choice label="Width" value={container} onChange={set('container')} options={WIDTHS} />
      <Colours data={data} set={set} boxes="Behind the steps." />
      <div className="flex flex-wrap gap-x-5">
        <Elsewhere to="/vouchers?tab=designs">Gift voucher designs</Elsewhere>
        <Elsewhere to="/vouchers?tab=settings">Gift voucher settings</Elsewhere>
      </div>
    </div>
  )
}

/**
 * The balance look-up block (voucher_balance, gift vouchers step W3): display
 * options only. What a guest is shown is the D15 rule on the server; whether
 * My account shows is the settings' guest accounts (live). See
 * api/src/views/site/blocks/voucher_balance.eta.
 */
export function VoucherBalanceEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: shop, isError } = useVoucherShop()
  const container = ['narrow', 'boxed', 'wide'].includes(data.container) ? data.container : 'narrow'
  const accountsOpen = !!shop?.accounts?.open
  return (
    <div className="space-y-4" data-testid="voucher-balance-editor">
      {shop && !shop.on && <Off testid="voucher-balance-off">Guests don&apos;t see this block: gift vouchers are switched off (Gift vouchers, Settings).</Off>}
      {isError && <ErrorNote error={NOT_READ} />}
      <Hint>
        Guests type a voucher&apos;s code and the email it was sent to, and see what is left on it. Someone who bought a gift
        for another person sees only whether it was sent and when it runs out, never what is left.
      </Hint>
      <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="Check a gift voucher" testid="voucher-balance-heading" />
      <Words label="Words under it" rows={2} value={data.intro} onChange={set('intro')} testid="voucher-balance-intro" />
      <Tick label="My account" hint="Guests sign in with an emailed code to see their gift vouchers, show their codes and add one sent to another email."
        checked={data.show_account !== false} onChange={set('show_account')} testid="voucher-balance-show-account" />
      {shop?.on && !accountsOpen && data.show_account !== false && (
        <Off testid="voucher-balance-no-accounts">
          Guest accounts are off, so only Code and email shows. Turn on Offer guest accounts in Gift vouchers, Settings.
        </Off>
      )}
      <Choice label="Width" value={container} onChange={set('container')} options={WIDTHS} />
      <Colours data={data} set={set} boxes="Behind the boxes guests type in." />
      <Elsewhere to="/vouchers?tab=settings">Gift voucher settings</Elsewhere>
    </div>
  )
}
