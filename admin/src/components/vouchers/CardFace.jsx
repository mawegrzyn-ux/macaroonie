// src/components/vouchers/CardFace.jsx
//
// A gift voucher card drawn in the office (gift vouchers step V3): one face
// at a given width, from shared/voucherLayout.js's renderFaceHtml(), the
// renderer the print files and the guest's page use, so what is shown here is
// what prints. CardPreview shows a design's front and back with sample words
// (sampleContext(): the brand, the design's amount, a sample code, marked
// Sample). useCardStyles() puts VOUCHER_LAYOUT_CSS on the page while a card
// is shown; useCardFonts() loads the Google Fonts a card uses.

import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { PX_PER_MM } from '@shared/printGrid.js'
import {
  VOUCHER_LAYOUT_CSS, renderFaceHtml, cardGeometry, sampleContext, layoutFontsUrl, normaliseVoucherLayout,
} from '@shared/voucherLayout.js'

// One <style> for every card on the page, removed with the last one.
let styleUsers = 0
let styleEl = null
export function useCardStyles(extra = '') {
  useEffect(() => {
    styleUsers++
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.dataset.voucherCards = ''
      styleEl.textContent = VOUCHER_LAYOUT_CSS
      document.head.appendChild(styleEl)
    }
    let own = null
    if (extra) {
      own = document.createElement('style')
      own.textContent = extra
      document.head.appendChild(own)
    }
    return () => {
      own?.remove()
      if (--styleUsers === 0) { styleEl?.remove(); styleEl = null }
    }
  }, [extra])
}

/** The Google Fonts stylesheet for a card's fonts, while it is shown. onLoad runs once the fonts have loaded. */
export function useCardFonts(layout, onLoad) {
  const url = useMemo(() => (layout ? layoutFontsUrl(layout) : null), [layout])
  useEffect(() => {
    if (!url) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = url
    link.onload = link.onerror = () => { document.fonts?.ready?.then(() => onLoad?.()) }
    document.head.appendChild(link)
    return () => link.remove()
  }, [url])
}

/** The brand the card designer and previews draw with (GET /api/vouchers/brand). */
export function useVoucherBrand() {
  const api = useApi()
  return useQuery({ queryKey: ['vouchers', 'brand'], queryFn: () => api.get('/vouchers/brand'), staleTime: 60_000 })
}

/**
 * One face of a card, widthPx wide (bleed off: the card as it is cut). shop:
 * no scratch-off panel, as on a real voucher (the website shop's sample,
 * W2's page builder canvas, which draws it through this file: public in
 * areas.json).
 */
export function CardFace({ layout, ctx, face = 'front', widthPx = 320, shop = false, testId }) {
  useCardStyles()
  const g = cardGeometry(layout)
  const scale = widthPx / (g.pageW * PX_PER_MM)
  const html = useMemo(() => renderFaceHtml(layout, ctx, face, { scale, shop }), [layout, ctx, face, scale, shop])
  if (!html) return null
  return (
    <div data-testid={testId} className="own-look shadow-sm rounded-sm overflow-hidden border bg-white" style={{ width: widthPx, height: g.pageH * PX_PER_MM * scale }}
      dangerouslySetInnerHTML={{ __html: html }} />
  )
}

/** A design's front and back with sample words, each widthPx wide. */
export function CardPreview({ design, brand, venues, amount = null, widthPx = 300, testId }) {
  const layout = useMemo(() => normaliseVoucherLayout(design.layout, design.kind), [design.layout, design.kind])
  useCardFonts(layout)
  const ctx = useMemo(() => sampleContext(design, { ...(brand || {}), venues }, { amount }), [design, brand, venues, amount])
  return (
    <div className="flex flex-wrap gap-4" data-testid={testId}>
      {['front', 'back'].map(face => (face === 'back' && !layout.back) ? null : (
        <figure key={face} className="space-y-1">
          <CardFace layout={layout} ctx={ctx} face={face} widthPx={widthPx} testId={testId ? testId + '-' + face : undefined} />
          <figcaption className="text-xs text-muted-foreground">{face === 'front' ? 'Front' : 'Back'}</figcaption>
        </figure>
      ))}
    </div>
  )
}
