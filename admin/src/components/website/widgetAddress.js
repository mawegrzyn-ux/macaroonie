// The booking widget's address with a group's settings in it: the Booking
// widget page's preview, its link and its code for another website.

import { resolveRole } from '@/components/website-builder/ThemeColourPicker'

/** What guests are told under the number of guests where the group wrote nothing. */
export const BIGGER_PARTY = 'Larger party? Call us \u2014 we\u2019ll arrange combined tables.'

export const WIDGET_DEFAULTS = {
  header_show: true, header_text: '', subheader_text: '',
  button_bg: '', button_fg: '', button_radius_px: 8, card_radius_px: 8, border_colour: '',
  font_family: '', font_size_px: 16, font_calendar_family: '', font_calendar_size_px: 15, font_slots_family: '', font_slots_size_px: 14,
  // Theme role names; '' is the widget's own.
  cal_open_bg: '', cal_open_fg: '', cal_open_border: '', cal_closed_bg: '', cal_closed_fg: '', cal_closed_border: '',
  large_party_text: BIGGER_PARTY,
  debug_enabled: false,
  confirmation_heading: '', confirmation_body_html: '', confirmation_ctas: [],
}

/** What another website puts on its page. */
export const embedCode = src => '<iframe src="' + src + '" style="width:100%; min-height:640px; border:0;" loading="lazy" title="Book a table"></iframe>'

// Builds the same query string the booking_widget block partial sends —
// so previewing the embed in this page matches what visitors see. Resolves
// theme role names to actual hex colours since the widget URL params
// require hex (the widget route can't query the theme).
export function buildEmbedSrc({ tenantId, subdomain, venueId, settings, theme }) {
  const origin = subdomain ? `https://${subdomain}.macaroonie.com` : ''
  const path   = `/reservations/${venueId}`
  const params = []
  const hexFromRole = (v) => {
    const out = resolveRole(v, theme)
    return out ? out.replace(/^#/, '') : null
  }
  params.push('theme=light')
  if (settings.header_show === false) params.push('headerShow=0')
  if (settings.header_show === true)  params.push('headerShow=1')
  if (settings.header_text)    params.push('header='   + encodeURIComponent(settings.header_text))
  if (settings.subheader_text) params.push('sub='      + encodeURIComponent(settings.subheader_text))
  const btnBgHex = hexFromRole(settings.button_bg)
  const btnFgHex = hexFromRole(settings.button_fg)
  const brdHex   = hexFromRole(settings.border_colour)
  if (btnBgHex) params.push('btnBg=' + btnBgHex)
  if (btnFgHex) params.push('btnFg=' + btnFgHex)
  if (brdHex)   params.push('brd='   + brdHex)
  if (typeof settings.button_radius_px === 'number') params.push('btnR='  + settings.button_radius_px)
  if (typeof settings.card_radius_px   === 'number') params.push('cardR=' + settings.card_radius_px)
  if (settings.font_family)    params.push('font='     + encodeURIComponent(settings.font_family))
  if (typeof settings.font_size_px === 'number') params.push('fontS=' + settings.font_size_px)
  if (settings.font_calendar_family) params.push('calFont='  + encodeURIComponent(settings.font_calendar_family))
  if (typeof settings.font_calendar_size_px === 'number') params.push('calSz=' + settings.font_calendar_size_px)
  if (settings.font_slots_family)    params.push('slotFont=' + encodeURIComponent(settings.font_slots_family))
  if (typeof settings.font_slots_size_px === 'number')    params.push('slotSz=' + settings.font_slots_size_px)
  // Calendar day colours — resolve role names to hex for the URL params.
  const coBg = hexFromRole(settings.cal_open_bg)
  const coFg = hexFromRole(settings.cal_open_fg)
  const coBd = hexFromRole(settings.cal_open_border)
  const ccBg = hexFromRole(settings.cal_closed_bg)
  const ccFg = hexFromRole(settings.cal_closed_fg)
  const ccBd = hexFromRole(settings.cal_closed_border)
  if (coBg) params.push('coBg=' + coBg)
  if (coFg) params.push('coFg=' + coFg)
  if (coBd) params.push('coBd=' + coBd)
  if (ccBg) params.push('ccBg=' + ccBg)
  if (ccFg) params.push('ccFg=' + ccFg)
  if (ccBd) params.push('ccBd=' + ccBd)
  if (settings.large_party_text) params.push('lp='     + encodeURIComponent(settings.large_party_text))
  if (settings.debug_enabled) params.push('debug=1')
  if (settings.confirmation_heading) params.push('confHead=' + encodeURIComponent(settings.confirmation_heading))
  if (settings.confirmation_body_html) params.push('confBody=' + encodeURIComponent(settings.confirmation_body_html))
  if (settings.confirmation_ctas && settings.confirmation_ctas.length > 0) {
    const ctas = settings.confirmation_ctas
      .filter(c => c.label && c.url)
      .map(c => ({
        label: c.label,
        url:   c.url,
        bg:    hexFromRole(c.bg) ? '#' + hexFromRole(c.bg) : null,
        fg:    hexFromRole(c.fg) ? '#' + hexFromRole(c.fg) : null,
      }))
    if (ctas.length > 0) params.push('ctas=' + encodeURIComponent(JSON.stringify(ctas)))
  }
  return origin + path + '?' + params.join('&')
}
