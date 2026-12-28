// What the live restaurant's things are made of (docs/RESTAURANT_SCENE.md, How
// it is drawn): tiles, planks, plaster and steel painted into canvases as the
// page opens, so no picture file is loaded. Every material takes its colour
// from the points of the shape (tint() in kinds.js), so things made of the
// same stuff in different colours are drawn together.

import * as THREE from 'three'

export const BACK = 0x15131a // behind the room

// The same marks every time: a floor doesn't change between two visits.
function dice(seed) {
  let s = seed
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647
  return (a, b) => a + next() * (b - a)
}

function paint(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  return c
}
function blotches(g, R, w, h, n, strength, rgb = '20,12,6') {
  for (let i = 0; i < n; i += 1) {
    const [x, y, r] = [R(0, w), R(0, h), R(w * 0.03, w * 0.22)]
    const fade = g.createRadialGradient(x, y, 0, x, y, r)
    fade.addColorStop(0, `rgba(${rgb},${strength})`)
    fade.addColorStop(1, `rgba(${rgb},0)`)
    g.fillStyle = fade
    g.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
}
function specks(g, R, w, h, n, strength) {
  for (let i = 0; i < n; i += 1) {
    g.fillStyle = R(0, 1) > 0.5 ? `rgba(255,255,255,${strength})` : `rgba(0,0,0,${strength})`
    g.fillRect(R(0, w), R(0, h), R(1, 2), R(1, 2))
  }
}
const rgb = (base, by) => `rgb(${base.map(c => Math.max(0, Math.min(255, Math.round(c + by)))).join(',')})`

const grey = (g, v) => { const n = Math.max(0, Math.min(255, Math.round(v))); g.fillStyle = `rgb(${n},${n},${n})` }

/** Rows of tiles or bricks: the colour, the bumps and the shine of one repeat. `rough` is a tile's own, 0 (a mirror) to 1; the grout has none. */
function tiles({ seed, cols, rows, base, vary, grout, gap, grime, rough, half, pits = 0 }) {
  const cells = R => {
    const out = []
    for (let y = 0; y < rows; y += 1) for (let x = half && y % 2 ? -0.5 : 0; x < cols; x += 1) out.push([x, y, R(-1, 1)])
    return out
  }
  const draw = what => (g, w, h) => {
    const R = dice(seed)
    const [cw, ch] = [w / cols, h / rows]
    const each = cells(R)
    const tile = (x, y, by) => g.fillRect(x * cw + gap + by, y * ch + gap + by, cw - 2 * (gap + by), ch - 2 * (gap + by))
    if (what === 'colour') g.fillStyle = grout
    else grey(g, what === 'bump' ? 0 : 242)
    g.fillRect(0, 0, w, h)
    for (const [x, y, v] of each) {
      if (what === 'colour') {
        const [l, t] = [x * cw, y * ch]
        const across = g.createLinearGradient(l, t, l + cw, t + ch)
        across.addColorStop(0, rgb(base, v * vary + 5))
        across.addColorStop(1, rgb(base, v * vary - 6))
        g.fillStyle = across
        tile(x, y, 0)
      } else if (what === 'bump') {
        // The edges roll over into the grout.
        for (const [by, up] of [[0, 90], [1, 140], [2.2, 178], [3.6, 200]]) { grey(g, up + v * 9); tile(x, y, by) }
      } else { grey(g, (rough + v * 0.07) * 255); tile(x, y, 0) }
    }
    if (what === 'colour') {
      blotches(g, R, w, h, 30, grime)
      blotches(g, R, w, h, 14, 0.06, '255,240,210')
      specks(g, R, w, h, 7000, 0.05)
    } else if (what === 'rough') {
      // Worn and wiped: duller in places, and here and there wet-looking.
      blotches(g, R, w, h, 26, 0.2, '255,255,255')
      blotches(g, R, w, h, 16, 0.16, '0,0,0')
    }
    if (pits && what !== 'rough') for (let i = 0; i < pits; i += 1) { g.fillStyle = `rgba(0,0,0,${R(0.05, what === 'bump' ? 0.5 : 0.22)})`; g.fillRect(R(0, w), R(0, h), R(1, 4), R(1, 2.4)) }
  }
  return { colour: paint(1024, 1024, draw('colour')), bump: paint(1024, 1024, draw('bump')), rough: paint(512, 512, (g, w, h) => { g.scale(0.5, 0.5); draw('rough')(g, w * 2, h * 2) }) }
}

/** Boards side by side: the grain runs along x. With `bump`, only how high it stands. */
function planks(seed, base, n, bump = false) {
  return paint(1024, 512, (g, w, h) => {
    const R = dice(seed)
    const s = h / n
    for (let i = 0; i < n; i += 1) {
      const by = R(-15, 15)
      const warm = R(-4, 4)
      if (bump) grey(g, 190 + by * 0.6); else g.fillStyle = rgb([base[0] + warm, base[1], base[2] - warm], by)
      g.fillRect(0, i * s, w, s + 1)
      g.save()
      g.beginPath()
      g.rect(0, i * s, w, s)
      g.clip()
      // The grain bends round a knot now and then.
      const knots = Array.from({ length: R(0, 1) > 0.45 ? 1 : 0 }, () => [R(0.1, 0.9) * w, i * s + R(0.25, 0.75) * s, R(5, 11)])
      for (let k = 0; k < 46; k += 1) {
        const y = i * s + (k + R(0, 1)) * s / 46
        const dark = R(0, 1) > 0.34
        g.strokeStyle = bump ? `rgba(0,0,0,${R(0.05, 0.3)})` : `rgba(${dark ? '38,20,8' : '255,218,168'},${R(0.03, dark ? 0.2 : 0.12)})`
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

const plaster = (seed, base) => paint(512, 512, (g, w, h) => {
  const R = dice(seed)
  g.fillStyle = rgb(base, 0)
  g.fillRect(0, 0, w, h)
  blotches(g, R, w, h, 40, 0.07)
  // Lighter by its own colour: cream clouds on a dark wall look like stains.
  blotches(g, R, w, h, 34, 0.16, base.map(c => Math.min(255, Math.round(c * 1.16 + 6))).join(','))
  specks(g, R, w, h, 4000, 0.04)
})
/** Brushed steel, the brush along x: how light it is, or how dull. Wiped by hand here and there. */
const brushed = dull => paint(512, 512, (g, w, h) => {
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
/** Pale stone for counters: fine grains, and soft veins that wander. */
const veined = () => paint(1024, 1024, (g, w, h) => {
  const R = dice(5)
  g.fillStyle = '#ece5d8'
  g.fillRect(0, 0, w, h)
  blotches(g, R, w, h, 26, 0.06, '120,104,84')
  blotches(g, R, w, h, 18, 0.2, '255,252,244')
  for (let i = 0; i < 9; i += 1) {
    let [x, y, way] = [R(0, w), R(0, h), R(0, 6.3)]
    const soft = R(0.05, 0.16)
    for (const [thick, times] of [[9, 0.35], [2.2, 1]]) {
      const [x0, y0, way0] = [x, y, way]
      const turns = dice(101 + i * 37)
      g.strokeStyle = `rgba(112,96,78,${soft * times})`
      g.lineWidth = thick
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(x, y)
      for (let k = 0; k < 90; k += 1) { way += turns(-0.16, 0.16); x += Math.cos(way) * 9; y += Math.sin(way) * 9; g.lineTo(x, y) }
      g.stroke()
      x = x0; y = y0; way = way0
    }
  }
  for (let i = 0; i < 9000; i += 1) { g.fillStyle = R(0, 1) > 0.55 ? 'rgba(255,255,255,.35)' : `rgba(96,82,66,${R(0.05, 0.28)})`; g.fillRect(R(0, w), R(0, h), R(1, 2.4), R(1, 2.4)) }
})
/** A frying basket's wire: nothing between the wires. */
const wires = () => paint(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h)
  g.strokeStyle = '#fff'
  g.lineWidth = 13
  for (let i = 0; i < 5; i += 1) { const at = (i + 0.5) * w / 5; g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.moveTo(0, at); g.lineTo(w, at); g.stroke() }
})

// The finishes a plan's floors and walls name: how many metres one repeat covers
// (`tall` times as many up as along, for a picture wider than it is high).
const FLOORS = {
  stone: { metres: 3, make: () => tiles({ seed: 7, cols: 4, rows: 4, base: [176, 154, 122], vary: 14, grout: '#4a3d2f', gap: 3, grime: 0.08, rough: 0.42, pits: 900 }) },
  kitchen: { metres: 2.7, make: () => tiles({ seed: 9, cols: 6, rows: 6, base: [112, 117, 121], vary: 11, grout: '#34373a', gap: 2.5, grime: 0.06, rough: 0.34 }) },
  green: { metres: 3, make: () => tiles({ seed: 13, cols: 4, rows: 4, base: [52, 122, 82], vary: 12, grout: '#1d4a31', gap: 2, grime: 0.08, rough: 0.46 }) },
  dark: { metres: 2.4, make: () => tiles({ seed: 15, cols: 4, rows: 4, base: [84, 82, 90], vary: 10, grout: '#2c2b31', gap: 2, grime: 0.08, rough: 0.45 }) },
  wood: { metres: 1.8, make: () => ({ colour: planks(17, [134, 90, 56], 5), bump: planks(17, [134, 90, 56], 5, true) }), rough: 0.42, tall: 2 },
}
const WALLS = {
  tile: { metres: 1.6, make: () => tiles({ seed: 19, cols: 8, rows: 8, base: [226, 221, 208], vary: 6, grout: '#9a917f', gap: 2, grime: 0.03, rough: 0.3 }) },
  green: { metres: 1.6, make: () => tiles({ seed: 21, cols: 8, rows: 8, base: [38, 112, 72], vary: 12, grout: '#17452c', gap: 2, grime: 0.05, rough: 0.25 }) },
  brick: { metres: 1.6, make: () => tiles({ seed: 23, cols: 6, rows: 16, base: [146, 78, 58], vary: 20, grout: '#5a4438', gap: 1.5, grime: 0.09, half: true, rough: 0.9 }) },
  cream: { metres: 3, make: () => { const colour = plaster(25, [196, 166, 124]); return { colour, bump: colour } }, rough: 0.9 },
  dark: { metres: 3, make: () => { const colour = plaster(27, [66, 64, 76]); return { colour, bump: colour } }, rough: 0.9 },
  panel: { metres: 2.2, make: () => tiles({ seed: 29, cols: 2, rows: 1, base: [214, 217, 219], vary: 3, grout: '#a9adb0', gap: 1.5, grime: 0.03, rough: 0.35 }) },
}
// Windows between posts, drawn by room.js; no repeat of their own.
WALLS.glass = { metres: 1, glass: true, rough: 0.05 }
const own = (table, name, other) => (Object.hasOwn(table, name) ? name : other)

/** The materials of one room. finish(), floor() and wall() make each once; dispose() lets them all go. */
export function makeMaterials(renderer) {
  const made = new Map()
  const textures = []
  const sharp = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  function texture(canvas, colour = true) {
    const t = new THREE.CanvasTexture(canvas)
    t.wrapS = THREE.RepeatWrapping
    t.wrapT = THREE.RepeatWrapping
    t.anisotropy = sharp
    if (colour) t.colorSpace = THREE.SRGBColorSpace
    textures.push(t)
    return t
  }
  const once = (key, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key) }
  const std = o => new THREE.MeshStandardMaterial({ vertexColors: true, ...o })

  // A finish with a picture says how many metres it covers (`across`): room.js lays it at that size on every face.
  const laid = (across, tall, o) => Object.assign(std(o), { userData: { across, tall } })
  const FINISHES = {
    matte: () => std({ roughness: 0.85 }),
    satin: () => std({ roughness: 0.42 }),
    gloss: () => std({ roughness: 0.14, metalness: 0.05 }),
    metal: () => std({ roughness: 0.38, metalness: 0.8 }),
    steel: () => laid(0.7, 1, { roughness: 1, metalness: 0.82, map: texture(brushed(false)), roughnessMap: texture(brushed(true), false) }),
    marble: () => laid(1.7, 1, { roughness: 0.22, map: texture(veined()) }),
    wood: () => laid(1.5, 2, { roughness: 0.46, map: texture(planks(31, [168, 114, 72], 3)), bumpMap: texture(planks(31, [0, 0, 0], 3, true), false), bumpScale: 0.6 }),
    darkWood: () => laid(1.5, 2, { roughness: 0.5, map: texture(planks(33, [98, 62, 40], 4)) }),
    // Painted boards: the grain with little colour of its own, so a tint shows as itself.
    painted: () => laid(1.6, 2, { roughness: 0.4, map: texture(planks(35, [172, 158, 150], 1)) }),
    // Wire with nothing between: a frying basket.
    wire: () => laid(0.1, 1, { roughness: 0.35, metalness: 0.8, map: texture(wires()), alphaTest: 0.4, side: THREE.DoubleSide }),
    leaf: () => std({ roughness: 0.7, side: THREE.DoubleSide }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
    glass: () => std({ roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false }),
  }
  function surface(table, prefix, name, other) {
    const key = own(table, name, other)
    return once(prefix + key, () => {
      const f = table[key]
      if (f.glass) return Object.assign(std({ color: 0xa9c4cf, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }), { userData: { metres: 1, glass: true } })
      const { colour, bump, rough } = f.make()
      const m = std({ map: texture(colour), roughness: rough ? 1 : f.rough, ...(rough ? { roughnessMap: texture(rough, false) } : {}), ...(bump ? { bumpMap: texture(bump, false), bumpScale: 1.2 } : {}) })
      Object.assign(m.userData, { metres: f.metres, tall: f.tall || 1 })
      return m
    })
  }
  return {
    finish: name => once(name, FINISHES[name]),
    floor: name => surface(FLOORS, 'floor:', name, 'stone'),
    wall: name => surface(WALLS, 'wall:', name, 'cream'),
    dispose() { for (const m of made.values()) m.dispose(); for (const t of textures) t.dispose() },
  }
}
