// The page builder in words: each block's name and its one line, the groups
// they are picked from, finding one, and what the builder says about the page.
// Relative imports only: api/test/website-builder-words.test.mjs reads it.
//
//   BLOCK_GROUPS, BLOCK_WORDS   type -> { name, line, group, also }: `also` is
//                               what else people call it (its old name too)
//   findBlocks(list, typed)     the blocks that fit what was typed, best first

/** The groups in the Add a block window, in the order they show. */
export const BLOCK_GROUPS = [
  { key: 'words', label: 'Words and pictures' },
  { key: 'venue', label: 'About your restaurant', hint: 'These fill themselves in from what you have set up.' },
  { key: 'guests', label: 'Booking, ordering and offers' },
  { key: 'layout', label: 'Side by side, tabs and space' },
  { key: 'ends', label: 'Top and bottom of the page', hint: 'Only for a page that needs its own. The website\'s header and footer are there already.' },
]

const w = (group, name, line, also = '') => Object.freeze({ group, name, line, also })

export const BLOCK_WORDS = Object.freeze({
  hero: w('words', 'Welcome banner', 'The big opening picture, with your main message and buttons.', 'hero opening banner top splash'),
  heading: w('words', 'Heading', 'A title for the next part of the page.', 'title'),
  text: w('words', 'Text', 'Paragraphs, lists and links.', 'rich text words paragraph writing'),
  image: w('words', 'Picture', 'One picture, with words under it if you like.', 'photo image'),
  story_with_stamp: w('words', 'Story', 'Your story beside a picture.', 'story with stamp about us years'),
  cta_strip: w('words', 'Banner with buttons', 'A coloured band that asks guests to do one thing, such as book.', 'cta strip call to action button band'),
  scrolling_text: w('words', 'Scrolling text', 'Short phrases that move across the page.', 'ticker moving words'),
  faq: w('words', 'Questions and answers', 'What guests often ask: parking, allergies, children.', 'faq q and a'),

  menu_inline: w('venue', 'Menu', 'One of your menus, always up to date.', 'menu inline dishes prices food'),
  menu_pdfs: w('venue', 'PDF menus', 'Your menus as PDFs, to open or download.', 'menu download'),
  dish_list: w('venue', 'Dishes you type in', 'A few dishes with prices, typed here by hand.', 'dish menu dish list favourites'),
  allergens: w('venue', 'Allergens', 'Your allergen list, as a table or a PDF.', 'allergy'),
  gallery: w('venue', 'Gallery', 'Several pictures from Media.', 'photos images pictures'),
  opening_hours: w('venue', 'Opening hours', 'When you are open, from your booking hours.', 'times'),
  find_us: w('venue', 'Find us', 'Your address, a map and how to get there.', 'map address directions parking'),
  contact: w('venue', 'Contact', 'Your phone, email and social links.', 'telephone instagram facebook'),
  reviews_band: w('venue', 'Reviews', 'What guests say about you, with their stars.', 'reviews band testimonials quotes stars'),

  reservations_widget: w('guests', 'Booking widget', 'Guests book a table here.', 'reservations reserve table book'),
  online_ordering: w('guests', 'Online ordering', 'Guests order and pay here. One on a page.', 'takeaway collection order shop'),
  order_options: w('guests', 'Ways to order', 'Cards for collection and delivery, each with its button.', 'order options takeaway deliveroo just eat uber'),
  promo_cta: w('guests', 'Promotion', 'One of your promotions, with a button to order. It goes when the promotion ends.', 'promo offer discount code'),
  loyalty_cta: w('guests', 'Loyalty', 'Asks guests to join your loyalty programme.', 'points stamps rewards'),
  loyalty_card: w('guests', 'Loyalty card', 'Guests join, sign in and see their own card here.', 'points stamps rewards'),
  voucher_shop: w('guests', 'Gift voucher shop', 'Guests buy your gift vouchers here.', 'gift card present'),
  voucher_balance: w('guests', 'Gift voucher balance', 'Guests check what is left on a voucher.', 'gift card check'),
  ai_chat: w('guests', 'AI chat', 'A chat that answers guests and takes bookings.', 'pepper assistant questions'),
  guestplan_widget: w('guests', 'Guestplan booking widget', 'For restaurants that take bookings with Guestplan.', 'reservations'),

  columns: w('layout', 'Columns', 'Puts blocks side by side.', 'side by side row grid'),
  tabs: w('layout', 'Tabs', 'Puts blocks behind tabs, such as Lunch and Dinner.', 'sections'),
  divider: w('layout', 'Line or space', 'A thin line or a gap between two blocks.', 'divider spacer separator rule'),

  header: w('ends', 'Header', 'This page\'s own top: logo, links and a button.', 'navigation menu bar'),
  footer: w('ends', 'Footer', 'This page\'s own foot: links, legal pages and the copyright line.', 'bottom'),
})

/**
 * The blocks that fit what was typed: the name itself first, then names that
 * start with it, a word in the name, another word for it, then its line.
 * list: [{ label, description, also }].
 */
export function findBlocks(list, typed) {
  const q = String(typed || '').trim().toLowerCase()
  if (!q) return list
  const starts = (text, by) => String(text || '').toLowerCase().split(/[^a-z0-9]+/).some(x => x.startsWith(by))
  const score = b => {
    const name = b.label.toLowerCase(), also = String(b.also || '').toLowerCase()
    if (name === q) return 0
    if (name.startsWith(q)) return 1
    if (starts(name, q)) return 2
    if (also.startsWith(q)) return 3
    if (starts(also, q) || also.includes(q)) return 4
    if (name.includes(q)) return 5
    if (String(b.description || '').toLowerCase().includes(q)) return 6
    return -1
  }
  return list
    .map((b, i) => ({ b, s: score(b), i }))
    .filter(x => x.s >= 0)
    .sort((x, y) => x.s - y.s || x.i - y.i)
    .map(x => x.b)
}

export const blocks = n => n + (n === 1 ? ' block' : ' blocks')
const and = list => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1])

/** The line under the page's name in the builder's bar. */
export function pageSays({ count = 0, hidden = 0, writing = null } = {}) {
  if (writing) return writing + ' is working on this page.'
  if (!count) return 'Nothing on this page yet.'
  return blocks(count) + (hidden ? ', ' + hidden + ' hidden from guests' : '') + '.'
}

/**
 * What the bar says beside Save. state: the kit's saveState(). A page with
 * nothing changed is as it was saved, so it says so from the start.
 */
export function saveSays(state) {
  return { saving: 'Saving', failed: 'Not saved', unsaved: 'Not saved yet' }[state] || 'Saved'
}

/** Why a save was refused, and that nothing is lost. */
export function refusedSays(why) {
  const text = String(why || '').trim().replace(/[.\s]+$/, '')
  return 'This page wasn\'t saved' + (text ? ': ' + text : '') + '. Your changes are still here.'
}

/** After a delete, beside Undo. */
export const deletedSays = name => name + ' deleted.'

/** Why a change to a locked block does nothing. */
export const lockedSays = canLock => (canLock
  ? 'That block is locked. Unlock it first, in its settings under More or in the list of blocks.'
  : 'That block is locked. Only an owner or an admin can change it or unlock it.')

/** Before a ready-made page takes the place of what is there. look: the website's look it brings along (Home only). */
export function replaceSays({ count, look = null }) {
  return (count === 1 ? 'The block on this page goes. ' : 'The ' + blocks(count) + ' on this page go. ')
    + (look ? 'The whole website gets the ' + look + ' look too. ' : '')
    + 'Nothing is kept until you save, and Undo brings your page back.'
}

/** What a ready-made page holds, its blocks by name, each once. */
export function pageHolds(types) {
  const names = [...new Set(types.map(t => BLOCK_WORDS[t]?.name).filter(Boolean))]
  return names.length ? and(names) + '.' : 'Nothing: you add every block yourself.'
}

// ── Sizes in words ──────────────────────────────────────────

/** The spaces' names, by step: 0 none, 1 to 5 the group's own sizes. */
export const SPACE_WORDS = ['None', 'Very small', 'Small', 'Medium', 'Large', 'Very large']
const size = s => s.value + (s.unit === '%' ? '%' : ' ' + (s.unit || 'px'))

/**
 * The spaces to pick from, each with its size: 0 none, 1 to 5 the group's own
 * steps (Brand & theme). usual: what it says when nothing is set here.
 */
export function spaceChoices(steps, { usual = 'As usual', none = true } = {}) {
  const out = [{ value: '', label: usual }]
  if (none) out.push({ value: '0', label: SPACE_WORDS[0] })
  return out.concat(steps.map((s, i) => ({ value: String(i + 1), label: SPACE_WORDS[i + 1] + ' (' + size(s) + ')' })))
}

/** How wide a block is, for the three widths every block has. */
export const WIDTHS = [
  { value: 'boxed', label: 'Normal' },
  { value: 'wide', label: 'Wide' },
  { value: 'full', label: 'Edge to edge' },
]
