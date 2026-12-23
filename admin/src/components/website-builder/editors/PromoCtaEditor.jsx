// Editor for the Promotion block (migration 131): advertises one online
// ordering promotion with a button to the ordering page that has it
// ready. See api/src/views/site/blocks/promo_cta.eta.
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { ErrorNote } from '@/components/kit'
import { promoSummary, promoLink } from '@shared/promotions.js'
import { Choice, ColourRow, Elsewhere, Fold, Hint, Line, List, Tick, Words } from './parts'

export function usePromotions() {
  const api = useApi()
  return useQuery({ queryKey: ['promotions'], queryFn: () => api.get('/promotions'), staleTime: 30_000, retry: false })
}

export function PromoCtaEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: promos = [], isError } = usePromotions()
  const promo = promos.find(p => p.id === data.promo_id)
  const style = data.style === 'card' ? 'card' : 'banner'
  return (
    <div className="space-y-4">
      <List label="Promotion" hint="The block shows only while the promotion is on, within its dates and not used up."
        value={data.promo_id || ''} onChange={v => set('promo_id')(v || null)}
        options={[['', 'Choose a promotion'], ...promos.map(p => [p.id, p.name + (p.is_active ? '' : ' (off)')])]} />
      {isError && <ErrorNote error={{ message: 'Your promotions couldn\'t be read. You may not have access to them.' }} />}
      {promo && (
        <Hint>
          {promoSummary(promo)}. The button goes to <span className="font-mono break-all">{promoLink(promo)}</span>.
          {promo.apply_mode === 'code' && ' This promotion has a code: putting it here shows the code to everyone.'}
        </Hint>
      )}
      <Line label="Heading" hint="Empty: the promotion's name." value={data.heading} onChange={set('heading')} placeholder={promo?.name || ''} />
      <Words label="Words under it" rows={2} hint="Empty: the promotion's own words, or what it takes off." value={data.text} onChange={set('text')} />
      <Line label="Words on the button" value={data.button_text} onChange={set('button_text')} placeholder="Order now" />
      <div>
        {promo?.apply_mode === 'code' && (
          <Tick label="Show the code" hint="The button uses the code either way." checked={data.show_code !== false} onChange={set('show_code')} />
        )}
        <Tick label="Show the small print" hint="Minimum spend, times and dates." checked={data.show_terms !== false} onChange={set('show_terms')} />
      </div>
      <Choice label="Shape" value={style} onChange={set('style')} options={[['banner', 'Banner'], ['card', 'Voucher card']]} />
      <div>
        <Fold id="cta-colours" title="Colours" says="Behind the words, and the words.">
          <ColourRow label="Behind the words" required value={data.bg || 'primary'} onChange={set('bg')} />
          <ColourRow label="Words" hint="As usual: white, or your text colour on a light background." value={data.fg || ''} onChange={v => set('fg')(v || '')} />
        </Fold>
        <Fold id="promo-link" title="Where the button goes" says={data.button_link ? data.button_link : 'The ordering page, with the offer ready.'}>
          <Line label="Another address" hint="Empty: the ordering page, with this offer ready." value={data.button_link} onChange={set('button_link')} placeholder="Such as /order" />
        </Fold>
      </div>
      <Elsewhere to="/promotions">Your promotions</Elsewhere>
    </div>
  )
}
