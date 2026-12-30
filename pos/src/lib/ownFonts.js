// A design's own fonts on a kiosk or a customer display (shared/brandFonts.js).
import { useEffect, useMemo } from 'react'
import { fontFaceCss } from '@shared/brandFonts.js'

/**
 * The group's own fonts the design names (brand fonts: config.fonts,
 * kioskSvc.js, displaySvc.js): their @font-face rules in one style element. The files come
 * from the device's own address (/uploads), kept by its service worker.
 */
export function useOwnFonts(fonts) {
  const css = useMemo(() => fontFaceCss(fonts || []), [fonts])
  useEffect(() => {
    let el = document.getElementById('k-own-fonts')
    if (!css) { el?.remove(); return }
    if (!el) {
      el = document.createElement('style')
      el.id = 'k-own-fonts'
      document.head.appendChild(el)
    }
    if (el.textContent !== css) el.textContent = css
  }, [css])
}
