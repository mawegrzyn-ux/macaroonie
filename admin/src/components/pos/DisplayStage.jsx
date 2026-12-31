// A customer display's page drawn as the display draws it (shared/customerDisplayHtml.js),
// scaled into the room there is: the designer's canvas (with its handles as `children`) and
// the small pictures in the list of designs.

import { useLayoutEffect, useRef } from 'react'
import { DISPLAY_CSS, displayFonts, stageStyle, zoneHtml, zoneStyle } from '@shared/customerDisplayHtml.js'
import { screenFontsUrl } from '@shared/screenLayout.js'
import { useBrandFonts } from '@/components/website-builder/useBrandFonts'

function Zone({ zone, ctx }) {
  const ref = useRef(null)
  const html = zoneHtml(zone, ctx)
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('[data-scroll="end"]')
    if (el) el.scrollTop = el.scrollHeight
  }, [html])
  return <div ref={ref} style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: html }} />
}

export function stageScale(design, maxWidth, maxHeight) {
  return Math.max(0, Math.min(maxWidth / design.width, maxHeight / design.height))
}

export function DisplayStage({ design, page, view, venue, maxWidth, maxHeight, at = z => z, children }) {
  const scale = stageScale(design, maxWidth, maxHeight)
  useBrandFonts()   // the group's own fonts, on the page
  const fonts = screenFontsUrl(displayFonts(design))
  const ctx = { design, page, view, venue }
  return (
    <div className="own-look relative overflow-hidden rounded-md border shrink-0" style={{ width: design.width * scale, height: design.height * scale }}>
      <style>{DISPLAY_CSS}</style>
      {fonts && <link rel="stylesheet" href={fonts} />}
      <div className="cd" style={{ ...stageStyle(design), left: 0, top: 0, transform: `scale(${scale})`, pointerEvents: 'none' }}>
        {design.pages[page].zones.map(z => (
          <div key={page + z.id} className="cd-zone" style={zoneStyle(at(z), design)}><Zone zone={at(z)} ctx={ctx} /></div>
        ))}
      </div>
      {children}
    </div>
  )
}
