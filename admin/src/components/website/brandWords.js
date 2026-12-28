// Brand & theme in words: the sentence under the page's name, what each
// colour is for, when words won't be readable on it, what putting the brand
// on other designs does, and the rules a form keeps what was typed by.
// Relative imports only: api/test reads this file.

// The seven colours and when they can't be read: shared with Pepper's brand tools.
export { BRAND_COLOURS, colourName, colourProblems } from '../../../../shared/brandLook.js'

/**
 * The sentence under Brand & theme. `name` is the brand's name in use, `brand`
 * the saved row, `status` the website's (publish-status), or null while it
 * loads.
 */
export function brandSentence({ name, brand, status }) {
  if (!name || !brand) return ' '
  const logo = !!brand.logo_url
  const look = Object.keys(brand.theme?.colors || {}).length > 0
  const first = !logo && !look ? name + ' has no logo and no colours of its own yet.'
    : !logo ? name + ' has no logo yet.'
      : !look ? name + ' still has the standard colours and fonts.'
        : name + ' has its logo, colours and fonts.'
  const web = !status ? '' : waiting(status) ? ' Some of it isn\'t on the website yet.' : logo && look && !status.never_published ? ' The website shows them.' : ''
  return first + web
}

/** Whether the brand as saved here isn't what the live website shows (the change list's own name for it, publishSvc.js TENANT_AREAS). */
export const waiting = status => !!(status?.exists && !status.never_published && (status.changes || []).some(c => c.label === 'Brand & theme'))

/** "3 designs", "1 design". */
export const designs = n => n + (n === 1 ? ' design' : ' designs')

/** How putting the brand on the ticked designs went. */
export function applyResult(done, failed) {
  return [
    done && 'The brand is on ' + designs(done) + '. Kiosks and screens show it within a minute.',
    failed && designs(failed) + ' couldn\'t be changed: the list says why.',
  ].filter(Boolean).join(' ')
}

// ── What was typed and isn't saved ─────────────────────────────
//
// A form holds only what was changed, over the saved copy: a fresh copy
// arriving (another part saved, the tab came back) never takes back words
// being typed, and a save takes away only what it sent.

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** The changes with one more: putting a value back as saved is no change. */
export function withEdit(edits, saved, key, value) {
  const rest = Object.fromEntries(Object.entries(edits).filter(([k]) => k !== key))
  return same(value, saved[key]) || (value === '' && saved[key] == null) ? rest : { ...rest, [key]: value }
}

/** Whether anything held differs from the saved copy (another save may have caught up with it). */
export const unsaved = (edits, saved) => Object.entries(edits).some(([k, v]) => !same(v, saved[k]) && !(v === '' && saved[k] == null))

/** The changes left after a save that sent `sent`: those made since. */
export const leftAfter = (edits, sent) => Object.fromEntries(Object.entries(edits).filter(([k, v]) => !(k in sent) || !same(v, sent[k])))
