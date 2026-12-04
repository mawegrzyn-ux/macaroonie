// canvas/LiveBlockFrame.jsx
//
// The page builder's live previews (7 Nov 2026), used by the data blocks
// whose look comes from data drawn in the guest's browser (canvas/dataBlocks.jsx,
// canvas/siteBlocks.jsx), and the dashed placeholder the data blocks show
// while they have nothing to draw. Public in areas.json: the loyalty card's
// canvas lives in a loyalty file.

import { createContext, useContext, useState, useEffect, useRef } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'

// Generic dashed-border placeholder shown when a block has no data yet.
// offSite: the site draws nothing for the block until it has data, so the
// panel says so (blocks/contact.eta, find_us.eta, opening_hours.eta...).
// offSite: true adds "Not shown on your site until then." (the block shows
// once its data exists); 'page' adds "Not shown on this page." (it never
// will there).
export function EmptyPanel({ Icon, title, hint, where, offSite = false }) {
  return (
    <div style={{
      padding: '36px 24px', textAlign: 'center',
      background: 'repeating-linear-gradient(45deg, rgba(99,8,18,0.025) 0 12px, transparent 12px 24px)',
      border: '1px dashed rgba(99,8,18,0.25)',
      borderRadius: 'var(--r-md, 8px)', margin: '0 24px',
    }}>
      {Icon && <Icon size={20} style={{ color: 'var(--c-primary)', margin: '0 auto 8px' }} />}
      <p style={{ fontFamily: 'var(--f-heading)', color: 'var(--c-primary)', margin: '0 0 4px', fontWeight: 500 }}>
        {title}
      </p>
      <p style={{ color: 'var(--c-muted)', fontSize: 13, margin: 0 }}>
        {hint}
        {where && <em> · {where}</em>}
      </p>
      {offSite && (
        <p style={{ color: 'var(--c-muted)', fontSize: 12, margin: '6px 0 0', fontWeight: 600 }}>
          {offSite === 'page' ? 'Not shown on this page.' : 'Not shown on your site until then.'}
        </p>
      )}
    </div>
  )
}

// ── Live previews from the site itself ───────────────────────────────
// Blocks whose look comes from live data drawn in the guest's browser (the
// ordering app, the loyalty card, the AI chat, Guestplan's widget, reviews
// from the reviews list) aren't copied here: the site renders the block in
// a frame (GET /_preview/block, api/src/services/blockPreview.js), from the
// draft site and the block as it is in the builder now. The address comes
// from POST /website/block-preview, asked again (after a short pause) when
// the block's settings change. The frame grows with the block (the page
// sends its height) up to maxHeight, then scrolls inside. A cover lets the
// first tap select the block; once selected, taps reach the block itself.

function useDebounced(value, ms) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

// The builder's preview (desktop or mobile), set by PageBuilder around the
// canvas. A frame is told it after a # in its address, so the block's
// Design tab spacing follows the preview, not the frame's own width
// (block_preview.eta, blockBaseCss({ preview }) in shared/blockStyle.js).
export const PreviewModeContext = createContext('desktop')

export function LiveBlockFrame({ type, blockId, data, config, selected, sample = false, minHeight = 160, maxHeight = 1400, note, title }) {
  const api = useApi()
  const previewMode = useContext(PreviewModeContext)
  const venueId = config?.venue_id || null
  const json = useDebounced(JSON.stringify(data || {}), 450)
  const { data: res, error, isLoading } = useQuery({
    queryKey: ['block-preview', type, blockId || null, venueId, !!sample, json],
    queryFn: () => api.post('/website/block-preview', {
      block: { id: blockId || undefined, type, data: JSON.parse(json) },
      venue_id: venueId, sample: !!sample,
    }),
    placeholderData: keepPreviousData,
    // The link lasts two hours: ask for a fresh one well before.
    staleTime: 80 * 60_000,
    refetchInterval: 80 * 60_000,
    retry: false,
  })
  const frame = useRef(null)
  const [height, setHeight] = useState(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const url = res?.url || null

  useEffect(() => { setLoading(true) }, [url, reload])
  useEffect(() => {
    const onMessage = e => {
      if (e.source !== frame.current?.contentWindow) return
      if (e.data?.type === 'mcrn:block-preview' && Number.isFinite(e.data.height)) setHeight(e.data.height)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (!url) {
    return (
      <section className="block" style={{ padding: '32px 0' }}>
        <EmptyPanel Icon={isLoading ? Loader2 : AlertTriangle} title={title}
          hint={isLoading ? 'Loading the live preview…' : (error?.message || 'This block can\'t be previewed here.')} />
      </section>
    )
  }
  const h = Math.min(maxHeight, Math.max(minHeight, height ?? minHeight))
  return (
    <div style={{ position: 'relative' }} data-testid="live-block" data-block-type={type}>
      <iframe
        key={reload}
        ref={frame}
        src={url + '#' + (previewMode === 'mobile' ? 'mobile' : 'desktop')}
        title={(title || 'Block') + ' preview'}
        onLoad={() => setLoading(false)}
        data-testid="live-block-frame"
        style={{ display: 'block', width: '100%', height: h, border: 0, background: 'transparent' }}
      />
      {loading && (
        <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(17,17,17,.75)', color: '#fff', fontSize: 12, padding: '6px 12px', borderRadius: 999, pointerEvents: 'none' }}>
          <Loader2 size={14} className="animate-spin" /> Loading the live preview…
        </div>
      )}
      {!selected && (
        // Taps on the block select it, as on every other block.
        <div data-testid="live-block-cover" title="Tap to select. Then you can use the block here."
          style={{ position: 'absolute', inset: 0, cursor: 'pointer', touchAction: 'manipulation' }} />
      )}
      {selected && (
        <div onClick={e => e.stopPropagation()}
          style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 12px', background: '#fffbeb', borderTop: '1px solid #fcd34d', color: '#92400e', fontFamily: 'system-ui, sans-serif', fontSize: 13 }}>
          <span style={{ flex: '1 1 220px', minWidth: 0 }} data-testid="live-block-note">
            <strong>Live from your site.</strong> {note || 'You can use it here, as guests would.'}
          </span>
          <button type="button" onClick={() => setReload(r => r + 1)} data-testid="live-block-reload"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 48, padding: '0 14px', borderRadius: 8, border: '1px solid #fcd34d', background: '#fff', color: '#92400e', fontWeight: 600, touchAction: 'manipulation' }}>
            <RefreshCw size={14} /> Reload
          </button>
        </div>
      )}
    </div>
  )
}
