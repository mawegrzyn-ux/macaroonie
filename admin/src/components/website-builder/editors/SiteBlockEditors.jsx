// editors/SiteBlockEditors.jsx
//
// The settings of the blocks that draw the site's own parts: header, footer,
// scrolling text, story, dishes typed in, a menu, reviews, ways to order,
// gallery and the booking widget. Bundled together because each is small.
// They follow the editor contract: { data, onChange, blockType }, where
// onChange(d) replaces the block's data object. What a guest reads comes
// first, how it looks next, and what is rarely needed is folded.

import { useState } from 'react'
import { Check as Tapped, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Field, Pick } from '@/components/kit'
import { RichTextEditor } from '@/components/RichTextEditor'
import { LinkPicker } from '../LinkPicker'
import {
  GALLERY_ICONS, GALLERY_OVERLAY_STYLES, GALLERY_OVERLAY_SIZES, OVERLAY_TEXT_MAX, OVERLAY_LABEL_MAX,
  overlayFor, cleanOverlays, galleryIconSvg, galleryIconLabel, galleryIconKey,
} from '@shared/galleryBlock.js'
import { ThemeColourPicker, THEME_ROLES } from '../ThemeColourPicker'
import { useSiteNames } from '../siteNames'
import { usingLine, fillHint, wordingProblems, copyrightLine, FOOTER_KEYS } from '@shared/businessNames.js'
import {
  Box, Choice, ColourRow, Elsewhere, Fold, FontRow, Group, Hint, Line, LinkRow, List, Num, PictureRow, Rows, Slide, Tick, Words,
} from './parts'

function roleLabel(roleKey) {
  if (!roleKey) return null
  const r = THEME_ROLES.find(x => x.key === roleKey)
  return r ? r.label : roleKey
}

// A thing to pick from many, on or off (a menu's sections, its dishes).
function Pickable({ on, faint = false, onClick, children }) {
  return (
    /* kit-ok: many on or off, side by side */
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn('inline-flex items-center gap-1.5 text-sm rounded-full px-4 min-h-[48px] text-left touch-manipulation',
        on ? 'bg-foreground text-background font-medium' : 'bg-accent hover:bg-muted', faint && !on && 'text-muted-foreground')}>
      {on && <Tapped className="w-4 h-4 shrink-0" />}{children}
    </button>
  )
}

// ── Header ─────────────────────────────────────────────────

export function HeaderBlockEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const names = useSiteNames()
  const links = data.links || []
  const cta = data.cta || {}
  return (
    <div className="space-y-5">
      <Group title="Your name and logo">
        <Hint testid="header-name-using">
          {(usingLine(names?.website) || 'Shows your brand name') + '. Change it on Brand & theme.'}
        </Hint>
        <Line label="Small line under the name" hint="Empty: your tagline." value={data.brand_subtitle} onChange={set('brand_subtitle')} placeholder="Your tagline" />
        <div>
          <Tick label="Show the logo" checked={data.show_logo !== false} onChange={set('show_logo')} />
          <Tick label="Keep the header in view while scrolling" checked={data.sticky !== false} onChange={set('sticky')} />
        </div>
      </Group>

      <Group title="Links">
        <Rows items={links} onChange={set('links')} name="link" add="Add a link" fresh={() => ({ label: 'New link', url: '/' })}
          empty="No links yet. The name and the button still show."
          render={(link, put) => (
            <>
              <Box name="Words of the link" value={link.label} onChange={v => put({ ...link, label: v })} />
              <LinkPicker value={link.url} onChange={v => put({ ...link, url: v })} />
            </>
          )} />
      </Group>

      <Group title="Button">
        <Tick label="Show a button" hint="Most restaurants use it for booking." checked={cta.show !== false} onChange={v => set('cta')({ ...cta, show: v })} />
        {cta.show !== false && (
          <>
            <Line label="Words on the button" value={cta.text} onChange={v => set('cta')({ ...cta, text: v })} placeholder="Book a Table" />
            <LinkRow label="Where it goes" value={cta.url} onChange={v => set('cta')({ ...cta, url: v })} />
          </>
        )}
      </Group>

      <div>
        <Fold id="header-phones" title="On phones" says="What shows where there is little room.">
          <div>
            <Tick label="Logo" checked={data.mobile_show_logo !== false} onChange={set('mobile_show_logo')} />
            <Tick label="Name" checked={data.mobile_show_brand !== false} onChange={set('mobile_show_brand')} />
            <Tick label="Small line under the name" checked={data.mobile_show_subtitle === true} onChange={set('mobile_show_subtitle')} />
            <Tick label="Links" checked={data.mobile_show_links === true} onChange={set('mobile_show_links')} />
            <Tick label="Button" checked={data.mobile_show_cta !== false} onChange={set('mobile_show_cta')} />
          </div>
          <Num label="Counts as a phone up to" unit="px wide" max={4000} value={data.mobile_breakpoint ?? 768} onChange={v => set('mobile_breakpoint')(v || 768)}
            hint="768 suits most websites." />
        </Fold>
      </div>
    </div>
  )
}

// ── Footer ─────────────────────────────────────────────────

const MAX_FOOTER_COLUMNS = 6

export function FooterBlockEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const names = useSiteNames()
  const copyrightProblems = wordingProblems(data.copyright_text, { keys: FOOTER_KEYS, what: 'The copyright line' })
  const cols = data.columns || []
  return (
    <div className="space-y-5">
      <Group title="What it shows">
        <div>
          <Tick label="Your logo, tagline and social links" checked={data.show_brand_block !== false} onChange={set('show_brand_block')} />
          <Tick label="Links to your legal pages" hint="Terms, Privacy and Cookies." checked={data.show_legal_links !== false} onChange={set('show_legal_links')} />
          <Tick label="Powered by Macaroonie" checked={data.show_powered_by !== false} onChange={set('show_powered_by')} />
        </div>
      </Group>

      <Group title="Columns of links" hint="Your logo and your venues show by themselves.">
        <Rows items={cols} onChange={set('columns')} name="column" add="Add a column" max={MAX_FOOTER_COLUMNS}
          fresh={() => ({ title: '', items: [{ label: '', url: '' }] })} empty="No columns of your own yet."
          render={(col, put) => (
            <>
              <Box name="Title of the column" value={col.title} onChange={v => put({ ...col, title: v })} className="font-medium" />
              <LinkLines items={col.items || []} onChange={items => put({ ...col, items })} />
            </>
          )} />
      </Group>

      <Group title="Copyright line">
        <Line label="Words" value={data.copyright_text} onChange={set('copyright_text')} placeholder={'\u00a9 {year} {legal_name}.'}
          hint={'Empty: \u00a9 {year} {legal_name}.' + (names ? ' ' + fillHint(names.values, FOOTER_KEYS) : '')} />
        {names && (
          <Hint testid="footer-copyright-using">
            {(data.copyright_text ? 'Guests see: ' : 'Using: ') + copyrightLine(data.copyright_text, names.values)}
          </Hint>
        )}
        {copyrightProblems.map(p => (
          <p key={p} className="text-sm text-red-700" data-testid="footer-copyright-problem">
            {p + '. Guests would see it as typed.'}
          </p>
        ))}
      </Group>

      <div>
        <Fold id="footer-colour" title="Colour behind it" says={data.bg_colour ? 'Its own.' : 'The page\'s own.'}>
          <ColourRow label="Behind the footer" none="As the page" value={data.bg_colour} onChange={set('bg_colour')} />
        </Fold>
      </div>
    </div>
  )
}

// The links of one footer column. Drag is for the columns: a list inside a
// list keeps the order its links were added in.
function LinkLines({ items, onChange }) {
  const patch = (i, next) => onChange(items.map((x, j) => (j === i ? next : x)))
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="space-y-1.5">
          <Box name={'Words of link ' + (i + 1)} value={it.label} onChange={v => patch(i, { ...it, label: v })} placeholder="Words of the link" />
          <LinkPicker value={it.url} onChange={v => patch(i, { ...it, url: v })} />
          <Btn kind="quiet" busy={false} onClick={() => onChange(items.filter((_, j) => j !== i))}>Take this link off</Btn>
        </div>
      ))}
      <Btn busy={false} onClick={() => onChange([...items, { label: '', url: '' }])}>Add a link</Btn>
    </div>
  )
}

// ── Story ──────────────────────────────────────────────────

export function StoryWithStampEditor({ data, onChange, blockType }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-5">
      <Group>
        <Line label="Heading" value={data.heading} onChange={set('heading')} />
        <Field group label="Your story">
          <RichTextEditor value={data.body_html || ''} onChange={set('body_html')} scope="website:text" placeholder="Tell your story" minHeight={160} />
        </Field>
      </Group>
      <Group title="Picture">
        <PictureRow label="Picture" url={data.image_url} onChange={v => set('image_url')(v || null)} scope={`website:${blockType || 'story'}`} />
        <Choice label="Where it goes" value={data.image_side || 'right'} onChange={set('image_side')}
          options={[['left', 'Left'], ['right', 'Right'], ['none', 'No picture']]} />
      </Group>
      <div>
        <Fold id="story-stamp" title="Years stamp" says={data.stamp_show !== false ? [data.stamp_number, data.stamp_label].filter(Boolean).join(' ') || 'Shown.' : 'Not shown.'}>
          <Tick label="Show a stamp, such as 10 years in Ware" checked={data.stamp_show !== false} onChange={set('stamp_show')} />
          {data.stamp_show !== false && (
            <>
              <Line label="Number" value={data.stamp_number} onChange={set('stamp_number')} placeholder="10" />
              <Line label="Words after it" value={data.stamp_label} onChange={set('stamp_label')} placeholder="years in Ware" />
            </>
          )}
        </Fold>
      </div>
    </div>
  )
}

// ── Dishes typed in ────────────────────────────────────────

const HEAT = [['', 'Not hot'], ['\u25cf\u25cb\u25cb', 'Mild'], ['\u25cf\u25cf\u25cb', 'Medium'], ['\u25cf\u25cf\u25cf', 'Hot']]
const MAX_DISH_COLUMNS = 3

export function DishListEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const cols = data.columns || []
  const patchCol = (i, next) => set('columns')(cols.map((c, j) => (j === i ? { ...c, ...next } : c)))
  return (
    <div className="space-y-5">
      <Group>
        <Hint>These dishes and prices don&apos;t change with your menus. To show a menu that keeps itself up to date, add a Menu block.</Hint>
        <Line label="Heading" value={data.heading} onChange={set('heading')} />
        <Line label="Line below" value={data.subheading} onChange={set('subheading')} placeholder="None" />
      </Group>
      {cols.map((col, ci) => (
        <Group key={ci} title={cols.length > 1 ? 'Column ' + (ci + 1) : 'Dishes'}>
          <Line label="Title above the dishes" value={col.title} onChange={v => patchCol(ci, { title: v })} placeholder="None" />
          <Rows items={col.dishes || []} onChange={dishes => patchCol(ci, { dishes })} name="dish" add="Add a dish"
            fresh={() => ({ name: '', thai: '', heat: '', price: '', desc: '' })} empty="No dishes yet."
            render={(dish, put) => (
              <>
                <Box name="Name of the dish" value={dish.name} onChange={v => put({ ...dish, name: v })} className="font-medium" />
                <Box name="Its name in Thai or another script" placeholder="Its name in another script" value={dish.thai} onChange={v => put({ ...dish, thai: v })} />
                <div className="flex gap-2">
                  <Box name="Price" placeholder={'\u00a30.00'} value={dish.price} onChange={v => put({ ...dish, price: v })} className="w-24" />
                  <Pick label="How hot it is" value={dish.heat || ''} onChange={v => put({ ...dish, heat: v })} className="flex-1 min-w-0"
                    options={HEAT.map(([v, words]) => ({ value: v, label: words }))} />
                </div>
                <Box name="A few words about it" lines={2} value={dish.desc} onChange={v => put({ ...dish, desc: v })} />
              </>
            )} />
          {cols.length > 1 && <TakeOff what={'column ' + (ci + 1)} holds={(col.dishes || []).length} onYes={() => set('columns')(cols.filter((_, j) => j !== ci))} />}
        </Group>
      ))}
      {cols.length < MAX_DISH_COLUMNS && (
        <Btn busy={false} onClick={() => set('columns')([...cols, { title: 'New column', dishes: [] }])}>Add another column of dishes</Btn>
      )}
    </div>
  )
}

// A column with its dishes goes only after a question; an empty one at once.
function TakeOff({ what, holds, onYes }) {
  const [asking, setAsking] = useState(false)
  if (asking) {
    return (
      <Ask title={'Take ' + what + ' off?'} text={'Its ' + holds + (holds === 1 ? ' dish goes' : ' dishes go') + ' with it. Undo brings it back.'}
        yes="Yes, take it off" no="Keep it" onNo={() => setAsking(false)} onYes={() => { setAsking(false); onYes() }} />
    )
  }
  return <Btn kind="quiet" busy={false} onClick={() => (holds ? setAsking(true) : onYes())}>{'Take ' + what + ' off'}</Btn>
}

// ── Menu ───────────────────────────────────────────────────

export function MenuInlineEditor({ data, onChange }) {
  const api = useApi()
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const { data: menus = [] } = useQuery({
    queryKey: ['menus'],
    queryFn:  () => api.get('/menus'),
  })
  // The chosen menu, for its sections and dishes below.
  const { data: menu, isLoading: menuLoading } = useQuery({
    queryKey: ['menu', data.menu_id],
    queryFn:  () => api.get(`/menus/${data.menu_id}`),
    enabled:  !!data.menu_id,
    staleTime: 30_000,
  })

  const sectionIds = Array.isArray(data.section_ids) ? data.section_ids : []
  const itemIds    = Array.isArray(data.item_ids)    ? data.item_ids    : []
  const flip = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])

  // With some sections picked, only their dishes can be picked.
  const visibleSections = (menu?.sections || []).filter(s =>
    sectionIds.length === 0 || sectionIds.includes(s.id),
  )
  const sectionsOf = menu?.sections?.length || 0

  return (
    <div className="space-y-5">
      <Group>
        <List label="Which menu" hint="Its dishes, prices and pictures come from Menus and stay up to date."
          value={data.menu_id || ''}
          // Another menu: the sections and dishes picked were the last one's.
          onChange={v => onChange({ ...data, menu_id: v || null, section_ids: [], item_ids: [] })}
          options={[['', 'Choose a menu'], ...menus.map(m => [m.id, m.name + (m.venue_name ? ' (' + m.venue_name + ')' : '')])]} />
        <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="None" />
      </Group>

      {data.menu_id && (
        <>
          <Group title="What to show">
            {menuLoading ? <Hint>Reading the menu...</Hint> : (
              <>
                <Field group label="Sections" hint={sectionIds.length === 0 ? 'All of them. Tap some to show only those.' : 'Showing ' + sectionIds.length + ' of ' + sectionsOf + '.'}>
                  {!sectionsOf ? <Hint>This menu has no sections yet.</Hint> : (
                    <div className="flex flex-wrap gap-1.5">
                      {menu.sections.map(s => (
                        <Pickable key={s.id} on={sectionIds.includes(s.id)} faint={sectionIds.length > 0} onClick={() => set('section_ids')(flip(sectionIds, s.id))}>
                          {s.title}{(s.visibility || 'show') !== 'show' && ' (hidden on the website)'}
                        </Pickable>
                      ))}
                    </div>
                  )}
                  {sectionIds.length > 0 && <Btn kind="quiet" className="mt-1.5" onClick={() => set('section_ids')([])}>Show every section</Btn>}
                </Field>
                <Fold id="menu-dishes" title="Only some dishes" says={itemIds.length ? itemIds.length + (itemIds.length === 1 ? ' dish' : ' dishes') + ' picked.' : 'Every dish shows.'}>
                  <Hint>{itemIds.length ? 'Only the dishes tapped here show.' : 'Tap the dishes to show. With none tapped, all of them show.'}</Hint>
                  {visibleSections.map(s => (
                    <div key={s.id} className="space-y-1.5">
                      <p className="text-sm font-medium">{s.title}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(s.items || []).map(item => (
                          <Pickable key={item.id} on={itemIds.includes(item.id)} onClick={() => set('item_ids')(flip(itemIds, item.id))}>{item.name}</Pickable>
                        ))}
                      </div>
                    </div>
                  ))}
                  {itemIds.length > 0 && <Btn kind="quiet" onClick={() => set('item_ids')([])}>Show every dish</Btn>}
                </Fold>
              </>
            )}
          </Group>

          <Group title="How it looks">
            <Choice label="Columns" hint={'As the menu: ' + (menu?.print_columns || 3) + '.'} value={data.columns ?? null} onChange={set('columns')}
              options={[[null, 'As the menu'], [1, '1'], [2, '2'], [3, '3'], [4, '4']]} />
            <Choice label="Order of the sections" value={data.direction || 'columns'} onChange={set('direction')}
              hint={(data.direction || 'columns') === 'columns' ? 'Down the first column, then the next.' : 'Left to right, row by row.'}
              options={[['columns', 'Down'], ['rows', 'Across']]} />
            <div>
              <Tick label="Prices" checked={!data.hide_prices} onChange={v => set('hide_prices')(!v)} />
              <Tick label="Names of the sections" checked={data.show_section_headers !== false} onChange={set('show_section_headers')} />
              <Tick label="Pictures of the dishes" checked={data.show_dish_photos !== false} onChange={set('show_dish_photos')} />
              <Tick label="Pictures of the sections" checked={data.show_section_images !== false} onChange={set('show_section_images')} />
              <Tick label="The allergen notice" hint="Its words are set on Allergen and diet tags." checked={data.show_allergen_notice !== false} onChange={set('show_allergen_notice')} />
              <Tick label="A line under the heading" checked={data.show_subheader !== false} onChange={set('show_subheader')} />
            </div>
            {data.show_subheader !== false && (
              <Line label="The line" hint={'Empty: ' + (menu?.tagline ? '"' + menu.tagline + '"' : 'the menu\'s own line, when it has one') + '.'}
                value={data.subheader_text} onChange={set('subheader_text')} placeholder={menu?.tagline || ''} />
            )}
          </Group>

          <a href={`/api/menus/${data.menu_id}/print`} target="_blank" rel="noopener"
            className="inline-flex items-center gap-1.5 min-h-[48px] text-sm font-medium underline underline-offset-2 touch-manipulation">
            See the menu to print <ExternalLink className="w-4 h-4" />
          </a>
        </>
      )}
    </div>
  )
}

// ── Ways to order ──────────────────────────────────────────

export function OrderOptionsEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const cards = data.cards || []
  return (
    <div className="space-y-5">
      <Group>
        <Line label="Small line above" hint="Shown in capitals." value={data.eyebrow_text} onChange={set('eyebrow_text')} placeholder="None" />
        <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="Eating in tonight?" />
        <Line label="Line in your accent font" value={data.accent_text} onChange={set('accent_text')} placeholder="None" />
        <Words label="Words under it" rows={3} value={data.body_text} onChange={set('body_text')} />
      </Group>
      <Group title="Cards" hint="One for each way to order.">
        <Rows items={cards} onChange={set('cards')} name="card" add="Add a card" max={6}
          fresh={() => ({ tag: 'Delivery', badge: '', title: 'New option', description: '', cta_text: 'Open', cta_url: 'https://' })}
          render={(card, put) => (
            <>
              <Box name="Kind, such as Collection" value={card.tag} onChange={v => put({ ...card, tag: v })} />
              <Box name="Name, such as Order with us" value={card.title} onChange={v => put({ ...card, title: v })} className="font-medium" />
              <Box name="A few words" lines={2} value={card.description} onChange={v => put({ ...card, description: v })} />
              <Box name="Badge, such as 15% off" value={card.badge} onChange={v => put({ ...card, badge: v })} />
              <Box name="Words on the button" value={card.cta_text} onChange={v => put({ ...card, cta_text: v })} />
              <LinkPicker value={card.cta_url} onChange={v => put({ ...card, cta_url: v })} />
            </>
          )} />
      </Group>
    </div>
  )
}

// ── Reviews ────────────────────────────────────────────────

const STARS = [5, 4, 3, 2, 1].map(n => [String(n), n + (n === 1 ? ' star' : ' stars')])

export function ReviewsBandEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const items  = data.items || []
  const source = data.source || 'static'
  return (
    <div className="space-y-5">
      <Group>
        <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="None" />
        <Choice label="Which reviews" value={source} onChange={set('source')}
          options={[['db', 'From Reviews'], ['static', 'Typed in here']]} />
      </Group>
      {source === 'db' && (
        <Group title="From Reviews" hint="Only reviews you have approved, the featured ones first.">
          <List label="At least" value={String(data.min_rating || 4)} onChange={v => set('min_rating')(Number(v))} options={STARS} />
          <List label="How many" value={String(data.max_count || 6)} onChange={v => set('max_count')(Number(v))}
            options={[3, 4, 5, 6, 8, 10].map(n => [String(n), n + ' reviews'])} />
          <List label="Left on" value={data.platform || ''} onChange={set('platform')}
            options={[['', 'Anywhere'], ['google', 'Google'], ['tripadvisor', 'Tripadvisor'], ['justeat', 'Just Eat'], ['deliveroo', 'Deliveroo'], ['manual', 'Added by hand']]} />
          <Elsewhere to="/reviews">Your reviews</Elsewhere>
        </Group>
      )}
      {source === 'static' && (
        <Group title="Reviews">
          <Rows items={items} onChange={set('items')} name="review" add="Add a review" fresh={() => ({ stars: 5, text: '', attr: '' })} empty="No reviews yet."
            render={(r, put) => (
              <>
                <Pick label="Stars" className="w-full" value={String(r.stars || 5)} onChange={v => put({ ...r, stars: Number(v) })}
                  options={STARS.map(([v, words]) => ({ value: v, label: words }))} />
                <Box name="What they said" lines={3} value={r.text} onChange={v => put({ ...r, text: v })} />
                <Box name="Who said it, such as Mark, regular since 2018" value={r.attr} onChange={v => put({ ...r, attr: v })} />
              </>
            )} />
        </Group>
      )}
    </div>
  )
}

// ── Scrolling text ─────────────────────────────────────────
//
// The site's partial (scrolling_text.eta) loads the chosen font with its own
// <link>, so what is picked here is what guests see.

export function ScrollingTextEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const items = data.items || []
  return (
    <div className="space-y-5">
      <Group title="Phrases" hint="They go past in this order, round and round.">
        <Rows slim items={items} onChange={set('items')} name="phrase" add="Add a phrase" fresh="New phrase" empty="No phrases yet."
          render={(phrase, put) => <Box name="Phrase" value={phrase} onChange={put} placeholder="Such as Made to order" />} />
      </Group>
      <Group title="How it looks">
        <List label="Size" value={data.font_scale || 'lg'} onChange={set('font_scale')}
          options={[['sm', 'Small'], ['base', 'Medium'], ['lg', 'Large'], ['xl', 'Extra large'], ['2xl', 'Very large'], ['3xl', 'Huge']]} />
        <Choice label="Speed" value={data.speed || 'medium'} onChange={set('speed')} options={[['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']]} />
        <Tick label="A dot between the phrases" checked={data.show_separators !== false} onChange={set('show_separators')} />
        <div>
          <Fold id="scroll-letters" title="Letters" says="Font, how bold, italic and colour.">
            <FontRow label="Font" part="accent" value={data.font_family} onChange={set('font_family')} />
            <List label="How bold" value={String(data.font_weight ?? 500)} onChange={v => set('font_weight')(Number(v))}
              options={[['400', 'Regular'], ['500', 'Medium'], ['600', 'Semi-bold'], ['700', 'Bold']]} />
            <Tick label="Italic" checked={(data.font_style || 'normal') === 'italic'} onChange={v => set('font_style')(v ? 'italic' : 'normal')} />
            <ColourRow label="Colour of the words" hint="As usual: the colour that goes with the band (under Look)." value={data.text_colour} onChange={set('text_colour')} />
          </Fold>
        </div>
      </Group>
    </div>
  )
}

// ── Gallery ────────────────────────────────────────────────
//
// Source-or-pick model:
//   * source='category' + category_id=<uuid>   → all images in that category
//   * source='category' + category_id=null     → all images for the tenant
//   * source='items'    + item_ids=[uuid,...]  → exactly those images, in order
//
// Layout (grid / masonry / horizontal scroll), columns (2-4), gap, aspect
// ratio, captions, lightbox — all controllable. The pictures it shows are
// listed under Words and buttons on the pictures.

export function GalleryEditor({ data, onChange }) {
  const api = useApi()
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const source     = data.source || 'category'
  const categoryId = data.category_id || null
  const itemIds    = Array.isArray(data.item_ids) ? data.item_ids : []

  const { data: categories = [] } = useQuery({
    queryKey: ['media-categories'],
    queryFn:  () => api.get('/media/categories'),
    staleTime: 60_000,
  })

  // Library list — used for the multi-pick UI when source='items', AND
  // to render thumbnails of the resolved selection.
  const { data: libraryItems = [], isLoading: libLoading } = useQuery({
    queryKey: ['media-items', { categoryId: source === 'category' ? categoryId : null }],
    queryFn:  () => {
      const qs = source === 'category' && categoryId
        ? '?category_id=' + encodeURIComponent(categoryId)
        : ''
      return api.get('/media/items' + qs)
    },
    staleTime: 30_000,
  })

  // Filter to images only (Media library can hold non-images).
  const images = libraryItems.filter(i => /^image\//.test(i.mimetype || ''))

  // The set actually rendered by the SSR partial — used for the live
  // thumb preview inside the editor.
  let resolvedItems = []
  if (source === 'items') {
    const byId = Object.fromEntries(images.map(i => [i.id, i]))
    resolvedItems = itemIds.map(id => byId[id]).filter(Boolean)
  } else {
    resolvedItems = images
  }
  if (data.max_items && resolvedItems.length > data.max_items) {
    resolvedItems = resolvedItems.slice(0, data.max_items)
  }

  function toggleItem(id) {
    if (itemIds.includes(id)) {
      // A picture taken out takes its words and button with it.
      const overlays = { ...(data.overlays || {}) }
      delete overlays[id]
      onChange({ ...data, item_ids: itemIds.filter(x => x !== id), overlays: cleanOverlays(overlays) })
    } else {
      set('item_ids')([...itemIds, id])
    }
  }

  const layout = data.layout || 'grid'
  return (
    <div className="space-y-5">
      <Group>
        <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="None" />
        <Choice label="Which pictures" value={source} onChange={set('source')}
          options={[['category', 'A whole category'], ['items', 'The ones I pick']]} />
        {source === 'category' && (
          <List label="Category in Media" value={categoryId || ''} onChange={v => set('category_id')(v || null)}
            hint={libLoading ? null : resolvedItems.length === 0 ? 'No pictures in it yet: add some on the Media page.' : 'Shows ' + resolvedItems.length + (resolvedItems.length === 1 ? ' picture.' : ' pictures.')}
            options={[['', 'Every picture'], ...categories.map(c => [c.id, c.name])]} />
        )}
        {source === 'items' && (
          <Field group label="Pick the pictures" hint={itemIds.length === 0 ? 'Tap the pictures to show, in the order you want them.' : itemIds.length + ' picked. They show in the order you tapped them.'}>
            {libLoading ? <Hint>Reading your pictures...</Hint>
              : images.length === 0 ? <Hint>No pictures in Media yet: add some on the Media page.</Hint>
              : (
                <div className="grid grid-cols-4 gap-1.5 max-h-[320px] overflow-y-auto p-1">
                  {images.map(img => {
                    const at = itemIds.indexOf(img.id)
                    return (
                      /* kit-ok: the picture itself is what is tapped */
                      <button key={img.id} type="button" onClick={() => toggleItem(img.id)} aria-pressed={at >= 0}
                        aria-label={img.alt_text || img.filename} title={img.filename}
                        className={cn('relative aspect-square min-h-[48px] overflow-hidden rounded-lg touch-manipulation', at >= 0 && 'ring-[3px] ring-foreground')}>
                        <img src={img.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                        {at >= 0 && (
                          <span className="absolute top-1 right-1 min-w-[1.5rem] h-6 px-1 rounded-full bg-foreground text-background text-sm font-bold flex items-center justify-center">{at + 1}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            {itemIds.length > 0 && <Btn kind="quiet" className="mt-1.5" onClick={() => set('item_ids')([])}>Pick none</Btn>}
          </Field>
        )}
      </Group>

      <Group title="How it looks">
        <List label="Laid out" value={layout} onChange={set('layout')}
          options={[['grid', 'In rows, all the same size'], ['masonry', 'In columns, each its own height'], ['horizontal', 'In one row that moves sideways']]} />
        {layout !== 'horizontal' && (
          <Choice label="Pictures in a row" value={data.columns || 3} onChange={set('columns')} options={[[2, '2'], [3, '3'], [4, '4']]} />
        )}
        <Choice label="Space between them" value={data.gap || 'normal'} onChange={set('gap')}
          options={[['tight', 'Small'], ['normal', 'Medium'], ['wide', 'Large']]} />
        <List label="Shape" value={data.aspect || 'square'} onChange={set('aspect')}
          options={[['square', 'Square'], ['4:3', 'Landscape'], ['16:9', 'Wide'], ['natural', 'As each picture is']]} />
        <div>
          <Tick label="Open a picture full size when it is tapped" checked={data.lightbox !== false} onChange={set('lightbox')} />
          <Tick label="Show each picture's description" hint="Its description in Media, along its bottom, when it has no words of its own." checked={!!data.show_captions} onChange={set('show_captions')} />
        </div>
        <Num label="Show at most" unit="pictures" min={0} value={data.max_items ?? null} onChange={set('max_items')} placeholder="All" />
      </Group>

      <GalleryOverlaysEditor data={data} onChange={onChange} pictures={resolvedItems} />
    </div>
  )
}

// ── Gallery: words and buttons on the pictures ──────────────
//
// Each picture's own words along its bottom and a round icon button that
// goes somewhere (shared/galleryBlock.js; drawn by gallery.eta and
// GalleryCanvas). Kept by the picture's Media library id in data.overlays.

function GalleryOverlaysEditor({ data, onChange, pictures }) {
  const [openId, setOpenId] = useState(null)
  const [clearing, setClearing] = useState(null)      // the picture whose words are asked to go
  const style = Object.hasOwn(GALLERY_OVERLAY_STYLES, data.overlay_style) ? data.overlay_style : 'shade'
  const size = Object.hasOwn(GALLERY_OVERLAY_SIZES, data.overlay_size) ? data.overlay_size : 'md'
  const written = pictures.filter(p => { const o = overlayFor(data, p.id); return o.text.trim() || o.link.trim() }).length
  function patch(id, change) {
    const next = { ...overlayFor(data, id), ...change }
    onChange({ ...data, overlays: cleanOverlays({ ...(data.overlays || {}), [id]: next }) })
  }
  function clear(id) {
    const overlays = { ...(data.overlays || {}) }
    delete overlays[id]
    onChange({ ...data, overlays: cleanOverlays(overlays) })
    setClearing(null)
  }
  return (
    <div data-testid="gallery-overlays">
      <Fold id="gallery-overlays" title="Words and buttons on the pictures"
        says={written ? 'On ' + written + (written === 1 ? ' picture.' : ' pictures.') : 'None.'}>
        {pictures.length === 0 ? <Hint>Pick the gallery&apos;s pictures first.</Hint> : (
          <>
            <Hint>Tap a picture to give it words, and a round button that goes to a page, booking, ordering or a phone number.</Hint>
            <ul className="rounded-lg bg-background divide-y overflow-hidden">
              {pictures.map(img => {
                const o = overlayFor(data, img.id)
                const open = openId === img.id
                const summary = [o.text.trim() && '"' + o.text.trim() + '"', o.link.trim() && 'a button'].filter(Boolean).join(' and ')
                return (
                  <li key={img.id} data-testid="gallery-overlay-row" data-item={img.id}>
                    {/* kit-ok: the whole row opens the picture's words */}
                    <button type="button" aria-expanded={open}
                      onClick={() => { setOpenId(open ? null : img.id); setClearing(null) }}
                      className="w-full flex items-center gap-2 px-2 min-h-[56px] text-left hover:bg-accent touch-manipulation">
                      <img src={img.url} alt="" className="w-10 h-10 rounded object-cover shrink-0" loading="lazy" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm truncate">{img.alt_text || img.filename}</span>
                        <span className="block text-sm text-muted-foreground truncate">{summary ? 'Shows ' + summary : 'Nothing on it'}</span>
                      </span>
                      {open ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
                    </button>
                    {open && (
                      <div className="px-2 pb-3 pt-1 space-y-4" data-testid="gallery-overlay-form">
                        <Line label="Words" hint={'Along the picture\'s bottom, up to ' + OVERLAY_TEXT_MAX + ' letters.'} maxLength={OVERLAY_TEXT_MAX}
                          value={o.text} onChange={v => patch(img.id, { text: v })} placeholder="Such as Our Pad Thai, made to order" testid="gallery-overlay-text" />
                        <LinkRow label="The button goes to" hint="Leave it empty for no button." value={o.link} onChange={v => patch(img.id, { link: v })} placeholder="No button" />
                        <Field group label="Picture on the button">
                          <div className="grid grid-cols-4 gap-1.5">
                            {GALLERY_ICONS.map(ic => {
                              const on = galleryIconKey(o.icon) === ic.key
                              return (
                                /* kit-ok: a picture to choose by, its name for screen readers */
                                <button key={ic.key} type="button" aria-pressed={on} aria-label={ic.label} title={ic.label}
                                  data-testid={'gallery-icon-' + ic.key}
                                  onClick={() => patch(img.id, { icon: ic.key })}
                                  className={cn('flex items-center justify-center h-12 rounded-lg touch-manipulation',
                                    on ? 'bg-foreground text-background' : 'bg-accent hover:bg-muted')}>
                                  <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: galleryIconSvg(ic.key, 20) }} />
                                </button>
                              )
                            })}
                          </div>
                        </Field>
                        <Line label="What the button does, for screen readers" maxLength={OVERLAY_LABEL_MAX}
                          hint={'Empty: "' + galleryIconLabel(o.icon) + '". Say where it goes, such as Book a table for this dish.'}
                          value={o.label} onChange={v => patch(img.id, { label: v })} placeholder={galleryIconLabel(o.icon)} />
                        {(o.text || o.link || o.label) && (clearing === img.id ? (
                          <Ask title="Take the words and button off this picture?" yes="Yes, take them off" no="Keep them" testid="gallery-overlay-clear"
                            onYes={() => clear(img.id)} onNo={() => setClearing(null)} />
                        ) : (
                          <Btn kind="quiet" onClick={() => setClearing(img.id)} data-testid="gallery-overlay-clear">Take the words and button off</Btn>
                        ))}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            <Choice label="Behind the words" value={style} onChange={k => onChange({ ...data, overlay_style: k })}
              options={Object.entries(GALLERY_OVERLAY_STYLES).map(([k, v]) => [k, v.label, 'gallery-band-' + k])} />
            <Choice label="Size of the words" value={size} onChange={k => onChange({ ...data, overlay_size: k })}
              options={Object.entries(GALLERY_OVERLAY_SIZES)} />
          </>
        )}
      </Fold>
    </div>
  )
}

// ── Booking widget ─────────────────────────────────────────
//
// Per-block overrides for the booking widget. The group's own settings are on
// the Booking widget page: anything left as usual here takes them, and each
// box shows the value it would use as its placeholder.

function ConfirmationButtons({ value, onChange }) {
  return (
    <Rows items={value || []} onChange={onChange} name="button" add="Add a button" max={4} empty="No buttons."
      fresh={() => ({ label: '', url: '', bg: 'primary', fg: '' })}
      render={(cta, put) => (
        <>
          <Box name="Words on the button" value={cta.label} onChange={v => put({ ...cta, label: v })} />
          <LinkPicker value={cta.url} onChange={v => put({ ...cta, url: v })} />
          <Field group label="Its colour"><ThemeColourPicker value={cta.bg} onChange={v => put({ ...cta, bg: v })} /></Field>
          <Field group label="Its words"><ThemeColourPicker value={cta.fg} onChange={v => put({ ...cta, fg: v })} /></Field>
        </>
      )} />
  )
}

const MERGE_FIELDS = ['guest_name', 'reference', 'date', 'time', 'covers', 'venue_name', 'email'].map(f => '{{' + f + '}}').join(', ')

export function ReservationsWidgetEditor({ data, onChange }) {
  const api = useApi()
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const names = useSiteNames()

  // What the Booking widget page says, for what is left as usual here.
  const { data: tenantSite } = useQuery({
    queryKey: ['tenant-site'],
    queryFn:  () => api.get('/website/tenant-site'),
    staleTime: 60_000,
  })
  const ws = (tenantSite && tenantSite.widget_settings) || {}

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
    staleTime: 60_000,
  })
  const asUsual = role => 'As usual: ' + role + '.'

  return (
    <div className="space-y-5">
      <Group>
        <Line label="Heading" hint="Above the booking widget." value={data.heading} onChange={set('heading')} placeholder="None" />
        <List label="Venue" value={data.venue_id || ''} onChange={v => set('venue_id')(v || null)}
          hint="Work it out: the venue this page is about, or the one set on the Booking widget page. If neither fits, guests pick one."
          options={[['', 'Work it out'], ...venues.map(v => [v.id, v.name])]} />
        <Hint>Its look comes from the Booking widget page. What you change below is for this block only.</Hint>
        <Elsewhere to="/website/reservations-widget">Booking widget settings</Elsewhere>
      </Group>

      <div>
        <Fold id="widget-top" title="Words at the top" says={data.header_show === false ? 'Hidden here.' : data.header_text || data.subheader_text ? 'Its own.' : 'As usual.'}>
          <Choice label="Show them" value={data.header_show ?? null} onChange={set('header_show')}
            options={[[null, 'As usual'], [true, 'Yes'], [false, 'No']]} />
          <Line label="Name" hint={ws.header_text ? 'Empty: ' + ws.header_text + ', from the Booking widget page.' : 'Empty: your website\'s name.'}
            value={data.header_text} onChange={set('header_text')} placeholder={ws.header_text || names?.website?.name || ''} />
          {!data.header_text && !ws.header_text && usingLine(names?.website) && (
            <Hint testid="widget-header-using">{usingLine(names.website)}</Hint>
          )}
          <Line label="Line under it" hint={'Empty: ' + (ws.subheader_text || 'Book a table') + '.'}
            value={data.subheader_text} onChange={set('subheader_text')} placeholder={ws.subheader_text || 'Book a table'} />
          <Words label="For bigger parties" rows={2} value={data.large_party_text} onChange={set('large_party_text')}
            hint={'Shown under the number of guests. Empty: ' + (ws.large_party_text ? '"' + ws.large_party_text + '"' : 'the usual words') + '. A single space hides it.'}
            placeholder={ws.large_party_text || 'Larger party? Call us and we\'ll arrange combined tables.'} />
        </Fold>

        <Fold id="widget-colours" title="Button, lines and corners" says="The colours and how round the corners are.">
          <ColourRow label="Button" hint={asUsual(roleLabel(ws.button_bg) || 'the booking widget\'s own')} value={data.button_bg} onChange={set('button_bg')} />
          <ColourRow label="Words on the button" hint={asUsual(roleLabel(ws.button_fg) || 'white')} value={data.button_fg} onChange={set('button_fg')} />
          <Slide label="Corners of the button" min={0} max={40} value={data.button_radius_px ?? ws.button_radius_px ?? 8} onChange={set('button_radius_px')} />
          <ColourRow label="Lines" hint={asUsual(roleLabel(ws.border_colour) || 'the website\'s lines')} value={data.border_colour} onChange={set('border_colour')} />
          <Slide label="Corners of the boxes" min={0} max={40} value={data.card_radius_px ?? ws.card_radius_px ?? 8} onChange={set('card_radius_px')} />
        </Fold>

        <Fold id="widget-letters" title="Letters" says="The words, the calendar and the times.">
          <FontRow label="Font" hint={'As usual: ' + (ws.font_family || 'the Booking widget page\'s') + '.'} inherit="As usual" value={data.font_family} onChange={set('font_family')} />
          <Slide label="Size" min={11} max={22} value={data.font_size_px ?? ws.font_size_px ?? 16} onChange={set('font_size_px')} />
          <FontRow label="Font of the calendar" hint={'As usual: ' + (ws.font_calendar_family || 'the font above') + '.'} inherit="As usual" value={data.font_calendar_family} onChange={set('font_calendar_family')} />
          <Slide label="Size in the calendar" min={10} max={28} value={data.font_calendar_size_px ?? ws.font_calendar_size_px ?? 15} onChange={set('font_calendar_size_px')} />
          <FontRow label="Font of the times" hint={'As usual: ' + (ws.font_slots_family || 'the font above') + '.'} inherit="As usual" value={data.font_slots_family} onChange={set('font_slots_family')} />
          <Slide label="Size of the times" min={10} max={28} value={data.font_slots_size_px ?? ws.font_slots_size_px ?? 14} onChange={set('font_slots_size_px')} />
        </Fold>

        <Fold id="widget-days" title="Colours of the days" says="Days with tables free, and closed days.">
          <ColourRow label="Open days" value={data.cal_open_bg} onChange={set('cal_open_bg')} />
          <ColourRow label="Open days, the number" value={data.cal_open_fg} onChange={set('cal_open_fg')} />
          <ColourRow label="Open days, the line round" value={data.cal_open_border} onChange={set('cal_open_border')} />
          <ColourRow label="Closed days" value={data.cal_closed_bg} onChange={set('cal_closed_bg')} />
          <ColourRow label="Closed days, the number" value={data.cal_closed_fg} onChange={set('cal_closed_fg')} />
          <ColourRow label="Closed days, the line round" value={data.cal_closed_border} onChange={set('cal_closed_border')} />
        </Fold>

        <Fold id="widget-thanks" title="After booking" says={data.confirmation_heading || data.confirmation_body_html || data.confirmation_ctas?.length ? 'Its own words.' : 'As usual.'}>
          <Line label="Heading" hint="Empty: as on the Booking widget page." value={data.confirmation_heading} onChange={set('confirmation_heading')}
            placeholder={ws.confirmation_heading || 'You\'re booked!'} />
          <Words label="Words under the booking" rows={4} value={data.confirmation_body_html} onChange={set('confirmation_body_html')}
            placeholder={ws.confirmation_body_html || '<p>See you soon!</p>'}
            hint={'Written as HTML: paragraphs, bold, italic, lists, headings and links. These fill themselves in: ' + MERGE_FIELDS + '.'} />
          <Field group label="Buttons under the words">
            <ConfirmationButtons value={data.confirmation_ctas || []} onChange={v => onChange({ ...data, confirmation_ctas: v })} />
          </Field>
        </Fold>

        <Fold id="widget-support" title="For Macaroonie support" says={data.debug_enabled ? 'On: guests see it too.' : 'Off.'}>
          <Choice label="Show how the widget is set up" hint="Shows its workings at the top, to guests too. Leave it off unless support asks." value={data.debug_enabled ?? null} onChange={set('debug_enabled')}
            options={[[null, 'As usual'], [true, 'On'], [false, 'Off']]} />
        </Fold>
      </div>
    </div>
  )
}
