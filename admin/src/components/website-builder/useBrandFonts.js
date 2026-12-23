// components/website-builder/useBrandFonts.js (website, public)
//
// A group's own fonts in the admin (brand fonts, 22 Dec 2026;
// shared/brandFonts.js): the list from GET /api/website/fonts, and its
// @font-face rules in one <style id="maca-brand-fonts"> in the document's
// head, so every font list (FontPicker), the page builder's canvas and the
// designers' previews draw them. @font-face rules are the whole document's,
// so one style element serves every part of the page, a portalled picker
// list too. Someone who may list no fonts (no View on a font designer's
// module) gets an empty list.
//
//   useBrandFonts() -> { fonts: rows, families: [names], isLoading, error }

import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { brandFamilies, fontFaceCss } from '@shared/brandFonts.js'

const STYLE_ID = 'maca-brand-fonts'
const EMPTY = []

function putFaces(css) {
  if (typeof document === 'undefined') return
  let el = document.getElementById(STYLE_ID)
  if (!css) { el?.remove(); return }
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  if (el.textContent !== css) el.textContent = css
}

export function useBrandFonts() {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['brand-fonts'],
    queryFn: () => api.get('/website/fonts').catch(e => (e?.status === 403 ? EMPTY : Promise.reject(e))),
    staleTime: 60_000,
    retry: false,
  })
  const fonts = Array.isArray(data) ? data : EMPTY
  const css = useMemo(() => fontFaceCss(fonts), [fonts])
  useEffect(() => { putFaces(css) }, [css])
  const families = useMemo(() => brandFamilies(fonts), [fonts])
  return { fonts, families, isLoading, error: data ? null : error }
}
