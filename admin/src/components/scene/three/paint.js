// What surfaces are painted with on a canvas: dice that fall the same way every
// time, clouds, specks, boards and brushed steel. No three.js here: the store
// designer's swatches are painted with them too (looks.js, materials.js).

// The same marks every time: a floor doesn't change between two visits.
export function dice(seed) {
  let s = seed
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647
  return (a, b) => a + next() * (b - a)
}

export function paint(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  return c
}
export function blotches(g, R, w, h, n, strength, rgb = '20,12,6') {
  for (let i = 0; i < n; i += 1) {
    const [x, y, r] = [R(0, w), R(0, h), R(w * 0.03, w * 0.22)]
    const fade = g.createRadialGradient(x, y, 0, x, y, r)
    fade.addColorStop(0, `rgba(${rgb},${strength})`)
    fade.addColorStop(1, `rgba(${rgb},0)`)
    g.fillStyle = fade
    // What goes over an edge comes back at the other: a repeat shows no seam.
    for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
      if (x + dx + r < 0 || x + dx - r > w || y + dy + r < 0 || y + dy - r > h) continue
      g.save()
      g.translate(dx, dy)
      g.fillRect(x - r, y - r, 2 * r, 2 * r)
      g.restore()
    }
  }
}
export function specks(g, R, w, h, n, strength) {
  for (let i = 0; i < n; i += 1) {
    g.fillStyle = R(0, 1) > 0.5 ? `rgba(255,255,255,${strength})` : `rgba(0,0,0,${strength})`
    g.fillRect(R(0, w), R(0, h), R(1, 2), R(1, 2))
  }
}
export const rgb = (base, by) => `rgb(${base.map(c => Math.max(0, Math.min(255, Math.round(c + by)))).join(',')})`

export const grey = (g, v) => { const n = Math.max(0, Math.min(255, Math.round(v))); g.fillStyle = `rgb(${n},${n},${n})` }

/** Boards side by side: the grain runs along x. With `bump`, only how high it stands; `soft` under 1 is paint over the grain. */
export function planks(seed, base, n, bump = false, soft = 1) {
  return paint(1024, 512, (g, w, h) => {
    const R = dice(seed)
    const s = h / n
    for (let i = 0; i < n; i += 1) {
      const by = R(-15, 15) * soft
      const warm = R(-4, 4) * soft
      if (bump) grey(g, 190 + by * 0.6); else g.fillStyle = rgb([base[0] + warm, base[1], base[2] - warm], by)
      g.fillRect(0, i * s, w, s + 1)
      g.save()
      g.beginPath()
      g.rect(0, i * s, w, s)
      g.clip()
      // The grain bends round a knot now and then.
      const knots = Array.from({ length: R(0, 1) > 0.45 && soft === 1 ? 1 : 0 }, () => [R(0.1, 0.9) * w, i * s + R(0.25, 0.75) * s, R(5, 11)])
      for (let k = 0; k < 46; k += 1) {
        const y = i * s + (k + R(0, 1)) * s / 46
        const dark = R(0, 1) > 0.34
        g.strokeStyle = bump ? `rgba(0,0,0,${R(0.05, 0.3)})` : `rgba(${dark ? '38,20,8' : '255,218,168'},${R(0.03, dark ? 0.2 : 0.12) * soft})`
        g.lineWidth = R(0.5, 2)
        g.beginPath()
        const [slow, high] = [R(1, 2.4), R(1, 4)]
        for (let x = 0; x <= w; x += 16) {
          let at = y + Math.sin(x / w * Math.PI * 2 * Math.round(slow) + i * 3 + k * 0.12) * high
          for (const [kx, ky, kr] of knots) at += Math.sign(at - ky || 1) * kr * Math.exp(-(((x - kx) / (kr * 4)) ** 2) - Math.abs(at - ky) / (kr * 1.6))
          g.lineTo(x, at)
        }
        g.stroke()
      }
      for (const [kx, ky, kr] of knots) { g.fillStyle = bump ? 'rgba(0,0,0,.4)' : 'rgba(44,22,10,.55)'; g.beginPath(); g.ellipse(kx, ky, kr * 1.1, kr * 0.5, 0, 0, 7); g.fill() }
      g.restore()
      g.fillStyle = bump ? '#000' : 'rgba(14,7,2,.75)'
      g.fillRect(0, i * s, w, 2)
      g.fillRect(R(0, w), i * s, 2, s)
    }
    if (!bump) blotches(g, R, w, h, 10, 0.1)
  })
}

/** Brushed steel, the brush along x: how light it is, or how dull. Wiped by hand here and there. */
export const brushed = dull => paint(512, 512, (g, w, h) => {
  const R = dice(11)
  grey(g, dull ? 92 : 240)
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 5200; i += 1) {
    const up = R(0, 1) > 0.5
    g.fillStyle = `rgba(${up ? '255,255,255' : '0,0,0'},${R(0.005, dull ? 0.05 : 0.016)})`
    const [x, y, long] = [R(-200, w), R(0, h), R(80, 500)]
    g.fillRect(x, y, long, R(0.4, 1))
    if (x + long > w) g.fillRect(x - w, y, long, 1)
  }
  blotches(g, R, w, h, 12, dull ? 0.14 : 0.035, dull ? '255,255,255' : '40,44,50')
  if (dull) blotches(g, R, w, h, 8, 0.14, '0,0,0')
})
