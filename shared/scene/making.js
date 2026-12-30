// Pepper checks what it built (docs/RESTAURANT_SCENE.md 21): each go is drawn from a
// few sides and shown to it beside the pictures; it says which of the last two is more
// like them and what to change. The best one is kept, which isn't always the last. The
// page does the drawing and the asking (designer/ownThings.jsx); this is the order. Pure.

/** How often it may put its work right, after building and after somebody's own words. Each is a question to the model, and one more compares the last two. */
export const ROUNDS = { built: 2, asked: 1 }
export const MAX_PICTURES = 6 // of one thing, to build it from
export const MAX_LOOKED = 12 // looked through for sizes at a time
export const MAX_FOUND = 12 // things told apart in them
export const PAGE_WORDS = 3000 // letters of a PDF page's own words

/**
 * Goes on from `first` until nothing worth putting right is left, `rounds` are over or `stopped()`:
 * the best of them. draw(it) gives its picture; ask({ now, before, last }), each { it, drawn }, gives
 * { better: 'now' | 'before', done, wrong, next } (`next` null when it changes nothing); tell({ round,
 * shown (the newest), wrong, doing: 'looking' | 'comparing' | 'fixed' }) hears how it goes. One that fails ends it: what there is stays.
 */
export async function improve({ first, draw, ask, rounds, stopped = () => false, tell = () => {} }) {
  let best = { it: first, drawn: null }
  let now = best
  let most = rounds
  for (let round = 1; round <= most + 1; round += 1) {
    const last = round > most
    tell({ round: Math.min(round, rounds), shown: now.it, wrong: [], doing: last ? 'comparing' : 'looking' })
    let said
    try {
      now.drawn = await draw(now.it)
      if (stopped()) break
      said = await ask({ now, before: now === best ? null : best, last })
    } catch (error) { return { best: best.it, error: stopped() ? null : error } }
    if (stopped()) break
    if (said.better !== 'before') best = now
    if (last || !said.next) break
    if (said.done) most = round // what it changed with its last word is still held against the one before
    now = { it: said.next, drawn: null }
    tell({ round, shown: now.it, wrong: said.wrong || [], doing: 'fixed' })
  }
  return { best: best.it, error: null }
}
