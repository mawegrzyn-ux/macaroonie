// src/pages/help/vouchers.jsx
// The Help page's "Gift vouchers" section. Help.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'vouchers'
export const label = 'Gift vouchers'
export const order = 355

export function Section() {
  return (
    <section id="vouchers" data-help="">
      <H2>Gift vouchers</H2>
      <P>
        Gift vouchers let guests give a meal with you. A <strong>money</strong> voucher holds a value (for example
        £50) that is spent over one or more visits, with what is left kept for next time. An <strong>item</strong>{' '}
        voucher buys a set dish or experience (for example Afternoon tea for two) and is used once. Open{' '}
        <strong>Gift vouchers</strong> in the main menu (under Loyalty). It has two tabs: Designs and Settings.
      </P>
      <InfoBox type="info">
        This first part sets vouchers up. Selling them on your website, at the till and from the office, and
        spending them at the till, the kiosk and online, come in the next updates. Gift vouchers start switched
        off, and nothing reaches guests until you switch them on in Settings and press Save.
      </InfoBox>

      <H3>Gift voucher designs</H3>
      <P>
        A design is something you sell. Tap <strong>New money voucher</strong> or <strong>New item voucher</strong>:
        a draft is added to your designs straight away and opens. Fill it in and press <strong>Save design</strong>;
        your changes are kept only when you press Save. A draft you don&apos;t want can be deleted. Drag the designs
        by their grip into the order buyers will see them in. Each design has:
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['Name', 'For you and on the website, for example Gift card.'],
          ['Kind', 'Money or Item. Once a design has vouchers it keeps its kind: copy it to make the other.'],
          ['Status', 'Draft while you set it up, On sale when it can be sold, Retired when it is no longer sold. Vouchers already sold keep working.'],
          ['Amounts', 'A money voucher: up to 8 fixed amounts (drag them into order), and if you like an amount the buyer types between a lowest and a highest. From £1 to £100,000.'],
          ['Price', 'An item voucher has one price.'],
          ['How long it lasts', 'From 1 to 60 months (12 unless you change it). It runs from when the voucher is sold, or from the day a gift is sent if that is later, so a gift never arrives near the end of its life. Months are counted on the selling venue\'s calendar: bought at 00:30 on 1 May, a 3-month voucher lasts to 1 August.'],
          ['Where it can be spent', 'Every venue (including ones you open later) or the venues you pick.'],
          ['Sold and spent', 'Where it is sold: your website, the till, the office. Where it is spent: the till, the kiosk, online ordering. Printed cards and item vouchers are spent at the till only.'],
          ['Words', 'A description for the website, and terms (empty: the terms in Settings).'],
        ]}
      />
      <P>
        A draft shows what still stops it going on sale, for example &ldquo;Add an amount, or let buyers type one&rdquo;.
        A design with no vouchers can be deleted (it asks you to confirm); one with vouchers can only be retired.
      </P>
      <P>
        <strong>Copy</strong> makes a new draft from the design as it was last saved, so it waits until you have
        saved your changes. Leaving a design or the Settings tab with changes not saved (the Designs button, or
        the tabs at the top) asks first: <strong>Discard changes</strong> or <strong>Keep editing</strong>.
      </P>

      <H3>Item vouchers and VAT</H3>
      <P>
        An item voucher covers chosen dishes: pick them (or whole sections, which also cover dishes added to them
        later), say how many it covers, and which order types it can be used on (none picked means any). At the till
        it takes the dish&apos;s own price off; options and upgrades are paid extra.
      </P>
      <P>
        An item voucher is charged VAT when it is sold, so its VAT must be known then. When you save, Macaroonie works
        the rate out from your live menus and tax rates, for every venue, till revenue stream and order type it can
        be used on, the way the till rings them up: a revenue stream whose own menus aren&apos;t live at a venue
        yet shows the venue&apos;s other menus at the till, so it counts too. The rate is shown on the design; you
        never type it. If its dishes pay different rates (for
        example afternoon tea at 20% eaten in and 0% taken away), the design can&apos;t be saved and the message says
        which dishes and where. Limit its order types (for example to Eat in), its venues or its dishes until there
        is one rate.
      </P>
      <InfoBox type="warn">
        Money vouchers carry no VAT when sold; the food they pay for carries its normal VAT. Item vouchers carry VAT
        when sold. Ask your accountant to confirm this is right for your business.
      </InfoBox>

      <H3>Switching gift vouchers on</H3>
      <P>
        In <strong>Settings</strong>, turn on <strong>Gift vouchers are on</strong> and press{' '}
        <strong>Save settings</strong>. Vouchers need your website address (set in Website), because each
        voucher&apos;s page and the guest&apos;s account are served from it. Your website doesn&apos;t have to be
        published.
      </P>

      <H3>Gift voucher settings</H3>
      <DataTable
        head={['Setting', 'What it does']}
        rows={[
          ['Offer guest accounts', 'Guests can make an account while they buy, to keep their vouchers and check balances. It is the same account as your loyalty programme\'s and works with loyalty switched off.'],
          ['A new design lasts', 'How many months a new design starts with.'],
          ['The till\'s name for vouchers', 'What the till calls the tender on its Pay screen and receipts.'],
          ['Terms', 'Shown on every voucher whose design has no terms of its own.'],
          ['Website', 'The title and line of the gift vouchers page on your website.'],
          ['Emails', 'The sender\'s name and reply address for voucher emails (an address that isn\'t an email is pointed out and can\'t be saved; leave it empty for your venue\'s email settings), and the hour a gift sent later goes out on its date (09:00 unless you change it), in the selling venue\'s time.'],
        ]}
      />

      <H3>Who can do what with gift vouchers</H3>
      <P>
        Gift vouchers have their own permission in Access. View sees the designs and settings. Use will also re-send
        a voucher&apos;s email to the address on file. Manage changes designs and settings. Owners and admins manage
        by default, operators use, viewers have none. A role your group made itself starts with what it has on
        Loyalty.
      </P>
    </section>
  )
}
