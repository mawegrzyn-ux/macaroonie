// canvas/useBlockFont.js
//
// Loads a Google Font a block names (its heading, text or button font) into
// the builder, once per font, with the weights that font has and its italics
// (shared/fonts.js googleFontsUrl(): Google refuses a weight a font doesn't
// have), as the site loads it. The theme's own fonts are loaded by ThemeFrame. On the site a block
// loads the fonts it names in its partial.
import { useEffect } from 'react'
import { googleFontsUrl } from '@shared/fonts.js'

export function useBlockFont(name) {
  useEffect(() => {
    const href = name ? googleFontsUrl([name], { italic: true }) : null
    if (!href || document.querySelector(`link[data-maca-font="${name}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.dataset.macaFont = name
    document.head.appendChild(link)
  }, [name])
}
