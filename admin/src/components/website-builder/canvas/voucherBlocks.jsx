// canvas/voucherBlocks.jsx
//
// The page builder's previews of the gift voucher blocks (gift vouchers step
// W2; docs/VOUCHERS.md 9). The live site draws the shop in the browser
// (api/src/assets/voucherApp.js, through blocks/voucher_shop.eta); this
// mirrors its look with real cards: the designs on sale on the website, each
// drawn by shared/voucherLayout.js (the card's one renderer) with
// shopContext() and sample names, never a real code.
//   useVoucherShop()       GET /api/vouchers/shop: { on, designs, site, brand, words, payment { ready } }
//   VoucherShopCanvas      the shop block, Your details with the two ticks in the group's
//                          words and the privacy link (business names)
//   VoucherBalanceCanvas   the balance look-up block (W3): its look, with an example answer
//                          (nothing is looked up in the builder)
// Like the SSR partial, a block shows nothing on the website while Vouchers
// are off; here it says so. A display option added to the block goes into
// its partial (voucher_shop.eta, voucher_balance.eta) and this file together (website.md: the canvas is a
// second implementation of the partial).

import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ticket, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { shopContext, normaliseVoucherLayout, shopInk } from '@shared/voucherLayout.js'
import { moneyShort } from '@shared/vouchers.js'
import { CardFace, useCardFonts } from '@/components/vouchers/CardFace'
import { innerContainerStyle } from '../boxedLayout'

/** The shop as the website shows it, for the canvas, the editor and which blocks the builder offers. */
export function useVoucherShop() {
  const api = useApi()
  return useQuery({ queryKey: ['vouchers', 'shop'], queryFn: () => api.get('/vouchers/shop'), staleTime: 30_000, retry: false })
}

const HEX = /^#[0-9a-fA-F]{6}$/
const ROLE_VAR = { primary: '--c-primary', accent: '--c-accent', background: '--c-bg', surface: '--c-surface', text: '--c-text', muted: '--c-muted', border: '--c-border' }
/** A block colour (a theme role or #rrggbb) as CSS, as voucher_shop.eta works it out. */
const colour = (v, dflt) => (HEX.test(v || '') ? v : ROLE_VAR[v] ? 'var(' + ROLE_VAR[v] + ')' : dflt)
/** A colour as CSS gives it back (#rrggbb, #rgb or rgb()) as #rrggbb, or ''. */
function hexOfCss(v) {
  const s = String(v || '').trim()
  if (HEX.test(s)) return s
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return '#' + s.slice(1).split('').map(c => c + c).join('')
  const m = /^rgba?\((\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s)
  return m ? '#' + m.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('') : ''
}

/** A design's prices in words, as the shop says them. */
export function priceWords(d) {
  if (d.kind === 'item') return moneyShort(d.amounts[0])
  const fixed = d.amounts.map(moneyShort)
  const open = d.open ? 'any amount from ' + moneyShort(d.open.min) + ' to ' + moneyShort(d.open.max) : ''
  if (fixed.length && open) return fixed.join(', ') + ' or ' + open
  return open ? open.charAt(0).toUpperCase() + open.slice(1) : fixed.join(', ')
}

function Placeholder({ busy, title, hint, testId }) {
  const Icon = busy ? Loader2 : Ticket
  return (
    <section className="block" style={{ padding: 'var(--blk-pt, 32px) 0 var(--blk-pb, 32px)' }} data-testid={testId}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '24px', border: '2px dashed var(--c-border, #e5e7eb)', borderRadius: 12, textAlign: 'center', color: 'var(--c-muted, #6b7280)' }}>
        <Icon size={28} style={{ margin: '0 auto 8px', display: 'block' }} className={busy ? 'animate-spin' : ''} />
        <div style={{ fontWeight: 700, color: 'var(--c-text, #111)' }}>{title}</div>
        <div style={{ fontSize: 14, marginTop: 4 }}>{hint}</div>
      </div>
    </section>
  )
}

/** The element's width, followed as it changes (the inspector opening narrows the canvas). */
function useWidth() {
  // A callback ref: the box is drawn only once the shop has loaded.
  const [el, setEl] = useState(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, width, el]
}

/**
 * The words' colour on a filled button of block colour `v` (a theme role or
 * #rrggbb): shopInk() on the colour the canvas paints, the theme's as the
 * frame sets it (ThemeFrame's --c-* on this box), as voucher_shop.eta works
 * out --mvch-on-primary on the site (W2 review fixes: the canvas once used
 * the page background, white on a pale colour).
 */
function useInk(el, v) {
  const [ink, setInk] = useState('#ffffff')
  // Every render: the theme the frame paints can change under the block.
  useLayoutEffect(() => {
    if (!el) return
    const style = getComputedStyle(el)
    // On the primary colour, a block scheme's button ink (its Design tab)
    // wins, as voucher_shop.eta writes it.
    const schemeInk = (!v || v === 'primary') ? style.getPropertyValue('--c-on-primary').trim() : ''
    const hex = HEX.test(v || '') ? v : hexOfCss(style.getPropertyValue(ROLE_VAR[v] || '--c-primary'))
    setInk(schemeInk || shopInk(hex))
  })
  return ink
}

/** One design's front with the shop's words, widthPx wide. */
function ShopFace({ design, site, live, widthPx, testId }) {
  const layout = useMemo(() => normaliseVoucherLayout(design.layout, design.kind), [design.layout, design.kind])
  useCardFonts(layout)
  const ctx = useMemo(() => shopContext(design, site, live || {}), [design, site, live])
  return <CardFace layout={layout} ctx={ctx} face="front" widthPx={widthPx} shop testId={testId} />
}

export function VoucherShopCanvas({ data }) {
  const { data: shop, isLoading, isError } = useVoucherShop()
  const [pick, setPick] = useState(0)
  const [boxRef, boxWidth, boxEl] = useWidth()
  const ink = useInk(boxEl, data.accent || 'primary')
  if (isLoading) return <Placeholder busy title="Gift voucher shop" hint="Loading your gift vouchers…" testId="voucher-shop-canvas" />
  if (isError) return <Placeholder title="Gift voucher shop" hint="Could not load your gift vouchers." testId="voucher-shop-canvas" />
  if (!shop?.on) {
    return <Placeholder title="Gift voucher shop" hint="Hidden on the website: switch gift vouchers on (Gift vouchers, Settings)." testId="voucher-shop-canvas" />
  }
  const site = { name: shop.brand.name, logo_url: shop.brand.logo_url, venues: shop.brand.venues || [], terms: shop.brand.terms }
  const heading = (data.heading || '').trim() || shop.site.title
  const intro = (data.intro || '').trim() || shop.site.intro
  const max = data.container === 'wide' ? 1100 : data.container === 'narrow' ? 520 : 880
  const accent = colour(data.accent || 'primary', 'var(--c-primary)')
  const panel = colour(data.panel || 'surface', 'var(--c-surface)')
  const box = { background: panel, border: '1px solid var(--c-border)', borderRadius: 14, padding: 16, margin: '0 0 14px' }
  const chip = on => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 64, padding: '0 14px', borderRadius: 999, border: '1px solid ' + (on ? accent : 'var(--c-border)'), background: on ? accent : 'transparent', color: on ? ink : 'inherit', fontWeight: 600, fontSize: 14 })
  const designs = shop.designs || []
  const d = designs[Math.min(pick, designs.length - 1)] || null
  const showFace = data.show_face !== false
  // Two columns from 760 px across, as the shop's own container query (assets/voucherApp.js .mvch-layout).
  const wide = boxWidth >= 760
  // The live face with sample words: what a guest sees once they have typed a name and a message.
  const live = d ? { amount: d.kind === 'item' ? null : (d.amounts[0] ?? d.open?.min ?? null), recipient: 'Sam', buyer: 'Alex', message: 'Happy birthday! Enjoy a meal on us.', hour: shop.send.hour, tz: shop.send.time_zone } : null
  return (
    <section className="block" style={{ padding: 'var(--blk-pt, 40px) 0 var(--blk-pb, 40px)' }} data-testid="voucher-shop-canvas">
      <div ref={boxRef} style={{ ...innerContainerStyle('boxed', data.boxed_step), maxWidth: max, fontFamily: 'var(--f-body)', color: 'var(--c-text)' }}>
        <h2 style={{ fontFamily: 'var(--f-heading)', fontSize: 'clamp(1.6rem, 4vw, 2.2rem)', margin: '12px 0 6px', color: 'inherit' }}>{heading}</h2>
        {intro && <p style={{ color: 'var(--c-muted)', margin: '0 0 12px' }}>{intro}</p>}
        {!shop.payment?.ready && (
          <p style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f', borderRadius: 10, padding: '10px 12px', fontSize: 14 }} data-testid="voucher-shop-canvas-not-online">
            Guests see this, and can&apos;t buy, until card payments are set up (connect Stripe in Online ordering setup).
          </p>
        )}
        {!designs.length ? (
          <div style={box}>No gift vouchers are on sale online just now. Please ask the restaurant.</div>
        ) : (
          <div style={{ display: 'grid', gap: '0 24px', gridTemplateColumns: wide && showFace ? 'minmax(0, 1fr) minmax(0, 300px)' : 'minmax(0, 1fr)' }}>
            <div>
              <div style={box}>
                <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Choose a gift voucher</div>
                <div style={{ display: 'grid', gap: 10 }}>
                  {designs.map((x, i) => (
                    <button type="button" key={x.id} onClick={() => setPick(i)} aria-pressed={x === d}
                      style={{ display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', padding: 10, borderRadius: 12, border: '2px solid ' + (x === d ? accent : 'var(--c-border)'), background: 'var(--c-bg)', color: 'inherit' }}>
                      {showFace && <span style={{ flex: '0 0 96px', width: 96 }}><ShopFace design={x} site={site} widthPx={96} /></span>}
                      <span>
                        <strong style={{ display: 'block' }}>{x.name}</strong>
                        <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>{priceWords(x)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                {d && d.kind !== 'item' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                    {d.amounts.map((a, i) => <span key={a} style={chip(i === 0)}>{moneyShort(a)}</span>)}
                    {d.open && <span style={chip(!d.amounts.length)}>Other amount</span>}
                  </div>
                )}
              </div>
              <div style={box}>
                <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Who is it for?</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <span style={{ ...chip(true), borderRadius: 10 }}>For someone else</span>
                  <span style={{ ...chip(false), borderRadius: 10 }}>For me</span>
                </div>
                <div style={{ color: 'var(--c-muted)', fontSize: 14, marginTop: 10 }}>Their name and email, a message, the day to send it.</div>
              </div>
              <div style={box}>
                <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Your details</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, background: accent, color: ink, fontWeight: 600 }}>
                  {shop.accounts?.open ? 'Sign in or make an account' : 'Your name and email'}
                </div>
                {shop.accounts?.open && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, border: '1px solid var(--c-border)', marginTop: 10, fontWeight: 600 }}>Continue as a guest</div>
                )}
                {/* The two ticks in the group's words, its names filled in
                    (business names: shopWords() on the server), and the
                    privacy link, as the shop shows them; not ticked. */}
                {[['terms', shop.words?.terms_text], ['marketing', shop.words?.marketing_text]].filter(([, t]) => t).map(([k, t]) => (
                  <div key={k} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', margin: '12px 0', fontSize: 14, lineHeight: 1.4 }} data-testid={'voucher-shop-canvas-' + k}>
                    <span aria-hidden="true" style={{ flex: '0 0 auto', width: 22, height: 22, borderRadius: 4, border: '2px solid var(--c-border)', background: 'var(--c-bg)' }} />
                    <span>{t}</span>
                  </div>
                ))}
                {shop.words?.policy_url && (
                  <div style={{ color: 'var(--c-muted)', fontSize: 14 }} data-testid="voucher-shop-canvas-privacy">
                    See our <span style={{ textDecoration: 'underline' }}>privacy policy</span> for how we look after your details and your rights.
                  </div>
                )}
              </div>
              <div style={box}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 18 }}>
                  <span>Total</span><span>{d ? moneyShort(d.kind === 'item' ? d.amounts[0] : (live.amount ?? 0)) : ''}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, background: accent, color: ink, fontWeight: 600, marginTop: 14 }}>Continue to payment</div>
              </div>
            </div>
            {showFace && d && (
              <div style={wide ? { gridColumn: 2, gridRow: 1 } : { gridRow: 1, marginBottom: 14 }}>
                <div style={{ color: 'var(--c-muted)', fontSize: 14, marginBottom: 6 }}>How it will look</div>
                <ShopFace design={d} site={site} live={live} widthPx={wide ? 300 : Math.max(200, Math.min(320, Math.floor(boxWidth) - 48))} testId="voucher-shop-canvas-face" />
                <div style={{ color: 'var(--c-muted)', fontSize: 13, marginTop: 6 }}>Sample names: the guest&apos;s own show as they type.</div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * The balance look-up block (voucher_balance, gift vouchers step W3): the
 * look of blocks/voucher_balance.eta and mountVoucherBalance() (the title,
 * the Code and email and My account tabs while guest accounts are open, the
 * form) with an example answer marked as one. Nothing here looks a voucher up.
 */
export function VoucherBalanceCanvas({ data }) {
  const { data: shop, isLoading, isError } = useVoucherShop()
  const [tab, setTab] = useState('code')
  const [boxRef, , boxEl] = useWidth()
  const ink = useInk(boxEl, data.accent || 'primary')
  if (isLoading) return <Placeholder busy title="Gift voucher balance" hint="Loading your gift vouchers…" testId="voucher-balance-canvas" />
  if (isError) return <Placeholder title="Gift voucher balance" hint="Could not load your gift vouchers." testId="voucher-balance-canvas" />
  if (!shop?.on) {
    return <Placeholder title="Gift voucher balance" hint="Hidden on the website: switch gift vouchers on (Gift vouchers, Settings)." testId="voucher-balance-canvas" />
  }
  const heading = (data.heading || '').trim() || 'Check a gift voucher'
  const intro = (data.intro || '').trim()
  const max = data.container === 'wide' ? 1100 : data.container === 'boxed' ? 880 : 520
  const accent = colour(data.accent || 'primary', 'var(--c-primary)')
  const panel = colour(data.panel || 'surface', 'var(--c-surface)')
  const withAccount = data.show_account !== false && !!shop.accounts?.open
  const box = { background: panel, border: '1px solid var(--c-border)', borderRadius: 14, padding: 16, margin: '0 0 14px' }
  const field = { display: 'block', width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid var(--c-border)', background: '#fff', marginTop: 6 }
  const label = { display: 'block', fontSize: 14, fontWeight: 600, marginTop: 12 }
  const button = { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, background: accent, color: ink, fontWeight: 600, marginTop: 14 }
  const chip = on => ({ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, border: '1px solid ' + (on ? accent : 'var(--c-border)'), background: on ? accent : 'transparent', color: on ? ink : 'inherit', fontWeight: 600, fontSize: 14 })
  const shown = withAccount ? tab : 'code'
  return (
    <section className="block" style={{ padding: 'var(--blk-pt, 40px) 0 var(--blk-pb, 40px)' }} data-testid="voucher-balance-canvas">
      <div ref={boxRef} style={{ ...innerContainerStyle('boxed', data.boxed_step), maxWidth: max, fontFamily: 'var(--f-body)', color: 'var(--c-text)' }}>
        <h2 style={{ fontFamily: 'var(--f-heading)', fontSize: 'clamp(1.4rem, 3.4vw, 1.9rem)', margin: '12px 0 6px', color: 'inherit' }}>{heading}</h2>
        {intro && <p style={{ color: 'var(--c-muted)', margin: '0 0 12px' }}>{intro}</p>}
        {withAccount && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, margin: '0 0 14px' }}>
            <button type="button" onClick={() => setTab('code')} aria-pressed={shown === 'code'} style={chip(shown === 'code')}>Code and email</button>
            <button type="button" onClick={() => setTab('account')} aria-pressed={shown === 'account'} style={chip(shown === 'account')} data-testid="voucher-balance-canvas-account">My account</button>
          </div>
        )}
        {shown === 'code' ? (
          <>
            <div style={box}>
              <span style={{ ...label, marginTop: 0 }}>Gift voucher code</span>
              <span style={field} />
              <span style={label}>Email</span>
              <span style={field} />
              <div style={{ color: 'var(--c-muted)', fontSize: 14, marginTop: 4 }}>The email it was sent to, or yours if you bought it for yourself.</div>
              <div style={button}>Check it</div>
            </div>
            <div style={box} data-testid="voucher-balance-canvas-example">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <strong>Gift card</strong>
                <span style={{ fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '3px 10px', border: '1px solid var(--c-border)' }}>Example</span>
              </div>
              <div style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.1, marginTop: 6 }}>{moneyShort(3800)}</div>
              <div style={{ color: 'var(--c-muted)', fontSize: 14 }}>left of {moneyShort(5000)}</div>
              <div style={{ fontSize: 14, marginTop: 8 }}>What a guest sees with the email the voucher was sent to: what is left, its expiry and history.</div>
            </div>
          </>
        ) : (
          <div style={box}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>Sign in or make an account</div>
            <div style={{ color: 'var(--c-muted)', fontSize: 14 }}>We&apos;ll email you a 6-digit code. Signed in, guests see the gift vouchers sent to their email, show a voucher&apos;s code at the till and add one sent to another email.</div>
            <span style={label}>Email</span>
            <span style={field} />
            <div style={button}>Send me a code</div>
          </div>
        )}
      </div>
    </section>
  )
}
