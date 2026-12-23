// Editor for the Loyalty block (migration 211): promotes the loyalty
// programme with a button to its web app (/loyalty). See
// api/src/views/site/blocks/loyalty_cta.eta.
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { ErrorNote } from '@/components/kit'
import { Choice, ColourRow, Elsewhere, Fold, Line, Off, Tick, Words } from './parts'

/** What the block shows: null while loyalty or its web app is off. */
export function useLoyaltyTeaser() {
  const api = useApi()
  return useQuery({ queryKey: ['loyalty-teaser'], queryFn: () => api.get('/loyalty/teaser'), staleTime: 30_000, retry: false })
}

/** How points and stamps are earned, in words (the block's text when left blank). */
export function teaserText(t) {
  if (!t) return ''
  const points = t.how || ''
  const stamps = t.stamp_cards.map(c => c.name + ': ' + c.stamps_needed + ' stamps fill a card.').join(' ')
  return [points, stamps].filter(Boolean).join(' ')
}

export function LoyaltyCtaEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: res, isError } = useLoyaltyTeaser()
  const t = res?.teaser || null
  const style = data.style === 'card' ? 'card' : 'banner'
  return (
    <div className="space-y-4" data-testid="loyalty-cta-editor">
      {res && !t && <Off testid="loyalty-cta-off">Guests don&apos;t see this block: loyalty, or its page on your website, is switched off.</Off>}
      {isError && <ErrorNote error={{ message: 'Your loyalty programme couldn\'t be read. Reload the page to try again.' }} />}
      <Line label="Heading" hint="Empty: Join and your programme's name." value={data.heading} onChange={set('heading')} placeholder={t ? 'Join ' + t.name : ''} />
      <Words label="Words under it" rows={2} hint="Empty: how points and stamps are earned." value={data.text} onChange={set('text')} placeholder={teaserText(t)} />
      <Line label="Words on the button" value={data.button_text} onChange={set('button_text')} placeholder="Join or sign in" />
      <Tick label="Show some rewards" hint="The three that take the fewest points." checked={data.show_rewards !== false} onChange={set('show_rewards')} />
      <Choice label="Shape" value={style} onChange={set('style')} options={[['banner', 'Banner'], ['card', 'Card']]} />
      <div>
        <Fold id="cta-colours" title="Colours" says="Behind the words, and the words.">
          <ColourRow label="Behind the words" required value={data.bg || 'primary'} onChange={set('bg')} />
          <ColourRow label="Words" hint="As usual: white, or your text colour on a light background." value={data.fg || ''} onChange={v => set('fg')(v || '')} />
        </Fold>
      </div>
      <Elsewhere to="/loyalty?tab=programme">Loyalty programme settings</Elsewhere>
    </div>
  )
}
