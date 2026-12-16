// The simulator's seeded random generator (docs/SIMULATOR.md D6): sfc32,
// seeded through splitmix32. Same seed, same numbers, on any machine. Not a
// business rule (rule 12): if app code ever needs one, it moves to shared/.

/** A 32-bit seed from a number or a string (FNV-1a for strings). */
export function seedOf(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0
  let h = 0x811c9dc5
  for (const ch of String(seed)) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function splitmix32(a) {
  return function next() {
    a |= 0
    a = (a + 0x9e3779b9) | 0
    let t = a ^ (a >>> 16)
    t = Math.imul(t, 0x21f0aaad)
    t ^= t >>> 15
    t = Math.imul(t, 0x735a2d97)
    t ^= t >>> 15
    return t >>> 0
  }
}

export function sfc32(a, b, c, d) {
  return function next() {
    a |= 0; b |= 0; c |= 0; d |= 0
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return t >>> 0
  }
}

/**
 * A generator with helpers. fork(label) gives an independent generator for
 * one part of the plan, so adding a guest does not shift every other draw.
 */
export function makeRandom(seed) {
  const base = seedOf(seed)
  const sm = splitmix32(base)
  const u32 = sfc32(sm(), sm(), sm(), sm())
  for (let i = 0; i < 12; i++) u32()
  const float = () => u32() / 4294967296

  const r = {
    seed: base,
    u32,
    float,
    /** An integer from min to max, both included. */
    int(min, max) {
      if (max < min) [min, max] = [max, min]
      return min + Math.floor(float() * (max - min + 1))
    },
    /** A number from min (included) to max (not). */
    between(min, max) { return min + float() * (max - min) },
    chance(p) { return float() < p },
    pick(list) {
      if (!list.length) throw new Error('pick from an empty list')
      return list[Math.floor(float() * list.length)]
    },
    /** entries: [[value, weight], ...]; weights need not add up to 1. */
    weighted(entries) {
      const total = entries.reduce((s, [, w]) => s + Math.max(0, w), 0)
      if (!(total > 0)) throw new Error('weighted pick with no weight')
      let x = float() * total
      for (const [v, w] of entries) {
        x -= Math.max(0, w)
        if (x < 0) return v
      }
      return entries[entries.length - 1][0]
    },
    /** A shuffled copy (Fisher-Yates). */
    shuffle(list) {
      const out = [...list]
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(float() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]]
      }
      return out
    },
    fork(label) { return makeRandom(seedOf(base + ':' + label)) },
  }
  return r
}
