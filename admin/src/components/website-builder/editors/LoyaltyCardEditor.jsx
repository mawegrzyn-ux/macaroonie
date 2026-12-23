// Editor for the Loyalty card block: the guest's own loyalty card on the
// website (join or sign in, QR card, points, stamps, rewards, history, and
// from gift vouchers step A2 their gift vouchers). It sits on the built-in
// Loyalty page (/loyalty) and can go on any page.
// See api/src/views/site/blocks/loyalty_card.eta.
import { ErrorNote } from '@/components/kit'
import { Choice, ColourRow, Elsewhere, Fold, Group, Line, Off, Tick, Words } from './parts'
import { useLoyaltyTeaser, teaserText } from './LoyaltyCtaEditor'

export const LOYALTY_CARD_PARTS = [
  ['show_how', 'How it works', 'Above the sign-in, unless you write your own words.'],
  ['show_stamps', 'Stamp cards', 'Each stamp card with its stamps.'],
  ['show_rewards', 'Rewards', 'Rewards ready to use, and rewards for points.'],
  ['show_wallet', 'Wallet buttons', 'Add to Apple Wallet or Google Wallet, once they are set up.'],
  ['show_history', 'History', 'Points and stamps earned and spent.'],
  ['show_vouchers', 'Vouchers', 'Their gift vouchers: what is left, the code, and the gifts they sent. Only while Gift vouchers are switched on.'],
  ['show_settings', 'Settings', 'Name, phone, newsletter, a new card code, download my data, leave.'],
]

export function LoyaltyCardEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: res, isError } = useLoyaltyTeaser()
  const t = res?.teaser || null
  const container = ['narrow', 'boxed', 'wide'].includes(data.container) ? data.container : 'narrow'
  return (
    <div className="space-y-4" data-testid="loyalty-card-editor">
      {res && !t && <Off testid="loyalty-card-off">Guests don&apos;t see this block: loyalty, or its page on your website, is switched off.</Off>}
      {isError && <ErrorNote error={{ message: 'Your loyalty programme couldn\'t be read. Reload the page to try again.' }} />}
      <Line label="Heading" hint="Empty: your programme's name, until the guest signs in. With a heading, it shows on the card too."
        value={data.heading} onChange={set('heading')} placeholder={t ? t.name : ''} testid="loyalty-card-heading" />
      <Words label="Words above the sign-in" rows={2} hint="Empty: how points and stamps are earned, while How it works is ticked."
        value={data.intro} onChange={set('intro')} placeholder={teaserText(t)} />
      <Group title="What guests see">
        <div>
          {LOYALTY_CARD_PARTS.map(([k, label, hint]) => (
            <Tick key={k} label={label} hint={hint} checked={data[k] !== false} onChange={set(k)} testid={'loyalty-card-' + k} />
          ))}
        </div>
      </Group>
      <Choice label="Width" value={container} onChange={set('container')} options={[['narrow', 'Narrow'], ['boxed', 'Normal'], ['wide', 'Wide']]} />
      <div>
        <Fold id="card-colours" title="Colours" says="Of the buttons, the boxes and the card.">
          <ColourRow label="Buttons" required value={data.accent || 'primary'} onChange={set('accent')} />
          <ColourRow label="Boxes" hint="Behind the sign-in, the stamps and the rewards." required value={data.panel || 'surface'} onChange={set('panel')} />
          <ColourRow label="Card" hint="As usual: the card colours set on the Loyalty page, in Settings, The card." value={data.card_bg || ''} onChange={v => set('card_bg')(v || '')} />
          <ColourRow label="Words on the card" hint="As usual: whatever reads on the card." value={data.card_text || ''} onChange={v => set('card_text')(v || '')} />
        </Fold>
      </div>
      <Elsewhere to="/loyalty?tab=programme">Loyalty programme settings</Elsewhere>
    </div>
  )
}
