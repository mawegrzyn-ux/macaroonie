// canvas/themeResolver.js
//
// Mirror of api/src/views/site/shared/head.eta theme resolution. Keep
// the two in sync — when a knob is added on the public side, add it
// here too.

import { boxedStepVarCss, boxedStepVarsCss, boxedStepMobileVarsCss, setBoxedSteps, DEFAULT_BOXED_STEP, DEFAULT_BOXED_STEPS, DEFAULT_CONTAINER_MAX_PX } from '../boxedLayout'
import { googleFontsUrl as fontsUrl, themeFonts, fontStack, accentFontStyle } from '@shared/fonts.js'
import { siteColours } from '@shared/blockStyle.js'

export function resolveTheme(config) {
  const t = (config && config.theme) || {}
  const colors     = t.colors     || {}
  const typography = t.typography || {}
  const spacing    = t.spacing    || {}
  const radii      = t.radii      || {}
  const logo       = t.logo       || {}
  const buttons    = t.buttons    || {}
  const hero       = t.hero       || {}

  // The theme's colours with the site's defaults, as head.eta.
  const sc = siteColours(config)
  const primary    = sc.primary
  const accent     = sc.accent
  const background = sc.background
  const backgroundImage = colors.background_image || null
  const surface    = sc.surface
  const textColor  = sc.text
  const mutedColor = sc.muted
  const border     = sc.border

  // The heading, body and accent fonts with their defaults, as head.eta.
  const tf = themeFonts(typography, config?.font_family)
  const headingFont = tf.heading
  const bodyFont    = tf.body
  const accentFont  = tf.accent
  const accentStack = fontStack(accentFont)
  const accentStyle = accentFontStyle(accentFont)
  const baseSize    = typography.base_size_px   || 16
  const hScale      = typography.heading_scale  || 1.25
  const hWeight     = typography.heading_weight || 700
  const bWeight     = typography.body_weight    || 400
  const lineHeight  = typography.line_height    || 1.5
  const letterSp    = typography.letter_spacing || 'normal'

  const boxedSteps = (Array.isArray(spacing.boxed_steps) && spacing.boxed_steps.length === DEFAULT_BOXED_STEPS.length)
    ? spacing.boxed_steps : DEFAULT_BOXED_STEPS
  // Make the tenant's real step values visible to per-block boxed_step
  // overrides computed elsewhere in the canvas (see boxedLayout.js).
  setBoxedSteps(boxedSteps)

  const containerMax = spacing.container_max_px    || DEFAULT_CONTAINER_MAX_PX
  const boxedStep    = spacing.boxed_step          || DEFAULT_BOXED_STEP
  // boxedPad resolves through the shared --boxed-step-N vars (see
  // boxedLayout.js) so it picks up each step's own mobile_value too.
  const boxedPad         = boxedStepVarCss(boxedStep)
  const boxedStepVars    = boxedStepVarsCss()
  const boxedMobileVars  = boxedStepMobileVarsCss()
  // "Use a different step index on mobile" override — still supported
  // alongside per-step mobile values; composes fine since it just points
  // at another --boxed-step-N var.
  const boxedPadMobileOverride = spacing.boxed_step_mobile ? boxedStepVarCss(spacing.boxed_step_mobile) : null
  const hasBoxedMobileBlock = !!boxedMobileVars || !!boxedPadMobileOverride
  const sectionY     = spacing.section_y_px        || 72
  const sectionYMob  = spacing.section_y_mobile_px || 48
  const gap          = spacing.gap_px              || 24

  const rSm = (radii.sm_px != null ? radii.sm_px :  4)
  const rMd = (radii.md_px != null ? radii.md_px :  8)
  const rLg = (radii.lg_px != null ? radii.lg_px : 16)

  const logoH = logo.height_px || 36

  const btnR  = (buttons.radius_px    != null ? buttons.radius_px    : 4)
  const btnPy = (buttons.padding_y_px != null ? buttons.padding_y_px : 12)
  const btnPx = (buttons.padding_x_px != null ? buttons.padding_x_px : 28)
  const btnW  = buttons.weight   || 600

  const heroOpacity = (hero.overlay_opacity != null ? hero.overlay_opacity : 0.4)
  const heroMinH    = hero.min_height_px || 520

  // The heading, body and accent fonts: the builder always loads the
  // accent font (the site only where a block uses it, head.eta
  // ACCENT_BLOCKS). Each font's own weights (shared/fonts.js), or Google
  // refuses the whole sheet.
  // With their italics, as the site loads them (head.eta).
  const googleFontsUrl = fontsUrl([headingFont, bodyFont, accentFont], { italic: true })

  return {
    primary, accent, background, backgroundImage, surface, textColor, mutedColor, border,
    headingFont, bodyFont, accentFont, accentStack, accentStyle, baseSize, hScale, hWeight, bWeight, lineHeight, letterSp,
    containerMax, boxedStep, boxedPad, boxedStepVars, boxedMobileVars, boxedPadMobileOverride, hasBoxedMobileBlock, boxedSteps, sectionY, sectionYMob, gap,
    rSm, rMd, rLg,
    logoH,
    btnR, btnPy, btnPx, btnW,
    heroOpacity, heroMinH,
    googleFontsUrl,
  }
}
