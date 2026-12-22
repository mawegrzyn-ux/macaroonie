// src/services/brandFontsSvc.js (website, public)
//
// A group's own fonts (brand fonts, 22 Dec 2026; migration 377), read by
// whatever draws them: the website (siteRenderer.js) and the booking widget,
// the kiosk's and the menu screens' configs, the printed menu, voucher
// prints and guest emails. Each turns the rows into @font-face rules with
// fontFaceCss() (shared/brandFonts.js), for the families it uses.
//
//   loadBrandFonts(tx, tenantId)  in the caller's tenant transaction
//   brandFontsOf(tenantId)        in system mode, for work that found its
//                                 tenant itself (a site by its address, a
//                                 device by its token: rule 2)
// Both -> [{ family, weight, style, format, url }], by family, weight, style.

import { systemSql } from '../config/db.js'

export async function loadBrandFonts(tx, tenantId) {
  if (!tenantId) return []
  return tx`SELECT family, weight, style, format, url FROM brand_fonts
             WHERE tenant_id = ${tenantId} ORDER BY family, weight, style`
}

export async function brandFontsOf(tenantId) {
  if (!tenantId) return []
  return systemSql`SELECT family, weight, style, format, url FROM brand_fonts
                    WHERE tenant_id = ${tenantId} ORDER BY family, weight, style`
}
