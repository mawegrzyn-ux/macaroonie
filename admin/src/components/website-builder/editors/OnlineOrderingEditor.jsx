// Editor for the Online ordering block (migration 126): the ordering app
// (menu, basket, checkout) as a page block. See
// api/src/views/site/blocks/online_ordering.eta for how the venue is chosen
// and how these settings reach shared/ordering.eta.
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Choice, ColourRow, Fold, Line, List, Num, Tick, Words } from './parts'

export function OnlineOrderingEditor({ data, onChange }) {
  const api = useApi()
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn: () => api.get('/venues'),
    staleTime: 60_000,
  })
  const mode = data.basket_mode === 'modal' ? 'modal' : 'side'
  const sticks = data.sticky_nav !== false || (mode === 'side' && data.basket_sticky !== false)
  return (
    <div className="space-y-4">
      <Line label="Heading" hint="Shown above the menu." value={data.heading} onChange={set('heading')} placeholder="None" />
      <List label="Venue" value={data.venue_id || ''} onChange={v => set('venue_id')(v || null)}
        hint="Work it out: the venue the guest chose, or the venue this page is about, or the only one taking orders online. If none of those fits, guests pick one. Venues show here once online ordering is switched on for them (Online ordering setup)."
        options={[['', 'Work it out'], ...venues.map(v => [v.id, v.name])]} />

      <div>
        <Fold id="order-title" title="Title" says={data.hide_title ? 'Hidden.' : data.title_text || 'The venue\'s name.'}>
          <Tick label="Hide the title" hint="When a banner or heading above already says where the order is from." checked={data.hide_title} onChange={set('hide_title')} />
          {!data.hide_title && (
            <Line label="Title" hint="Empty: the venue's name. {venue} and {address} fill in this venue's name and address."
              value={data.title_text} onChange={set('title_text')} placeholder="The venue's name" />
          )}
          <Tick label="Hide the words under the title" checked={data.hide_subtitle} onChange={set('hide_subtitle')} />
          {!data.hide_subtitle && (
            <Words label="Words under the title" rows={2} hint="Empty: Order for collection (or delivery, where you deliver) and the address. {venue} and {address} work here too."
              value={data.subtitle_text} onChange={set('subtitle_text')} placeholder="Order for collection, and the address" />
          )}
        </Fold>

        <Fold id="order-basket" title="Basket" says={mode === 'modal' ? 'Behind a button.' : 'Beside the menu.'}>
          <Choice label="Where it shows" value={mode} onChange={set('basket_mode')}
            hint={mode === 'modal' ? 'A basket button floats at the bottom, as on phones.' : 'On phones it is always behind a button.'}
            options={[['side', 'Beside the menu'], ['modal', 'Behind a button']]} />
          <div>
            {mode === 'side' && (
              <Tick label="Keep the basket in view while scrolling" hint="On computers and tablets. A long basket scrolls inside itself."
                checked={data.basket_sticky !== false} onChange={set('basket_sticky')} />
            )}
            <Tick label="Show the VAT under the total" hint="In the basket and at checkout." checked={data.show_vat !== false} onChange={set('show_vat')} />
            <Tick label="Show promotions" hint="Those marked to show in the promo box (Promotions): above the basket on computers, under the title on phones."
              checked={data.show_promo_box !== false} onChange={set('show_promo_box')} />
          </div>
          <ColourRow label="Behind the basket" value={data.basket_bg || ''} onChange={set('basket_bg')} />
          <ColourRow label="Words in the basket" hint="Pick one if what is behind them is dark." value={data.basket_text || ''} onChange={set('basket_text')} />
        </Fold>

        <Fold id="order-menu" title="Finding a dish" says={data.show_search ? 'With a search box.' : 'By category, with no search box.'}>
          <Tick label="Keep the categories in view while scrolling" hint="They stay at the top, with the one the guest is in marked."
            checked={data.sticky_nav !== false} onChange={set('sticky_nav')} />
          <Tick label="A search box" hint="Guests search every menu by a dish's name or description." checked={data.show_search} onChange={set('show_search')} />
          {data.show_search && (
            <List label="How the search shows" hint="A magnifier takes less room: a tap opens the box."
              value={data.search_style || 'bar'} onChange={set('search_style')}
              options={[['bar', 'A box across the page'], ['icon_phone', 'A magnifier on phones'], ['icon', 'A magnifier everywhere']]} />
          )}
          {sticks && (
            <Num label="Room for your website's header" unit="px" min={0} max={200} value={data.sticky_offset ?? 0} onChange={v => set('sticky_offset')(v ?? 0)}
              hint="Leave it at 0: what stays in view sits below your header by itself. Type a height only if it doesn't." />
          )}
        </Fold>

        <Fold id="order-dishes" title="Dishes" says={data.highlight_favourites ? 'House favourites stand out.' : 'All alike.'}>
          <Tick label="Make house favourites stand out" hint="Dishes ticked as a house favourite on the menu get a badge and a coloured edge."
            checked={data.highlight_favourites} onChange={set('highlight_favourites')} />
          {data.highlight_favourites && (
            <>
              <Line label="Words on the badge" value={data.favourite_label} onChange={set('favourite_label')} placeholder="House favourite" />
              <ColourRow label="Behind a favourite" value={data.favourite_bg || ''} onChange={set('favourite_bg')} />
              <ColourRow label="Words of a favourite" hint="Pick one if what is behind them is dark." value={data.favourite_text || ''} onChange={set('favourite_text')} />
            </>
          )}
          <Tick label="Let guests add a note to a dish" hint="The notes and allergy boxes at checkout stay either way."
            checked={data.item_notes !== false} onChange={set('item_notes')} />
        </Fold>
      </div>
    </div>
  )
}
