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

/** Rows of tiles or bricks: the colour and the bumps of one repeat. */
function tiles({ seed, cols, rows, base, vary, grout, gap, grime, half }) {
  const cells = R => {
    const out = []
    for (let y = 0; y < rows; y += 1) for (let x = half && y % 2 ? -0.5 : 0; x < cols; x += 1) out.push([x, y, R(-vary, vary)])
    return out
  }
  const draw = (colour, bump) => (g, w, h) => {
    const R = dice(seed)
    const [cw, ch] = [w / cols, h / rows]
    g.fillStyle = bump ? '#000' : grout
    g.fillRect(0, 0, w, h)
    for (const [x, y, v] of cells(R)) {
      g.fillStyle = bump ? rgb([205, 205, 205], v) : rgb(colour, v)
      g.fillRect(x * cw + gap, y * ch + gap, cw - 2 * gap, ch - 2 * gap)
    }
    if (bump) return
    blotches(g, R, w, h, 24, grime)
    blotches(g, R, w, h, 10, 0.06, '255,240,210')
    specks(g, R, w, h, 2500, 0.05)
  }
  return { colour: paint(512, 512, draw(base, false)), bump: paint(512, 512, draw(null, true)) }
}

function planks(seed, base, n) {
  return paint(512, 512, (g, w, h) => {
    const R = dice(seed)
    const s = h / n
    for (let i = 0; i < n; i += 1) {
      g.fillStyle = rgb(base, R(-20, 20))
      g.fillRect(0, i * s, w, s + 1)
      for (let k = 0; k < 34; k += 1) {
        const y = i * s + R(0, s)
        g.strokeStyle = `rgba(${R(0, 1) > 0.4 ? '30,14,4' : '255,210,150'},${R(0.04, 0.2)})`
        g.lineWidth = R(0.5, 1.6)
        g.beginPath()
        for (let x = 0; x <= w; x += 32) g.lineTo(x, Math.max(i * s, Math.min(i * s + s, y + Math.sin(x / w * Math.PI * 4 + i * 3 + k) * 2)))
        g.stroke()
      }
      g.fillStyle = 'rgba(10,5,0,.7)'
      g.fillRect(0, i * s, w, 2)
      g.fillRect(R(0, w), i * s, 2, s)
    }
    blotches(g, R, w, h, 8, 0.1)
  })
}

const plaster = (seed, base) => paint(512, 512, (g, w, h) => {
  const R = dice(seed)
  g.fillStyle = rgb(base, 0)
  g.fillRect(0, 0, w, h)
  blotches(g, R, w, h, 40, 0.07)
  blotches(g, R, w, h, 34, 0.08, '255,240,210')
  specks(g, R, w, h, 4000, 0.04)
})
const brushed = () => paint(256, 256, (g, w, h) => {
  const R = dice(11)
  g.fillStyle = '#999'
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 700; i += 1) {
    const v = Math.round(R(90, 200))
    g.fillStyle = `rgba(${v},${v},${v},.25)`
    g.fillRect(R(-60, w), R(0, h), R(30, 200), 1)
  }
  blotches(g, R, w, h, 8, 0.2)
})
const veined = () => paint(256, 256, (g, w, h) => {
  const R = dice(5)
  g.fillStyle = '#efe6d6'
  g.fillRect(0, 0, w, h)
  blotches(g, R, w, h, 10, 0.06)
  g.strokeStyle = 'rgba(90,70,50,.22)'
  for (let i = 0; i < 7; i += 1) {
    let [x, y] = [R(0, w), 0]
    g.lineWidth = R(0.5, 1.4)
    g.beginPath()
    g.moveTo(x, y)
    while (y < h) { x += R(-20, 20); y += R(5, 25); g.lineTo(x, y) }
    g.stroke()
  }
})

// The finishes a plan's floors and walls name, with how many metres one repeat covers.
const FLOORS = {
  stone: { metres: 3, make: () => tiles({ seed: 7, cols: 4, rows: 4, base: [176, 154, 122], vary: 14, grout: '#4a3d2f', gap: 2, grime: 0.08 }), rough: 0.55 },
  kitchen: { metres: 2.7, make: () => tiles({ seed: 9, cols: 6, rows: 6, base: [112, 117, 121], vary: 11, grout: '#34373a', gap: 1.5, grime: 0.1 }), rough: 0.4 },
  green: { metres: 3, make: () => tiles({ seed: 13, cols: 4, rows: 4, base: [52, 122, 82], vary: 12, grout: '#1d4a31', gap: 2, grime: 0.08 }), rough: 0.35 },
  dark: { metres: 2.4, make: () => tiles({ seed: 15, cols: 4, rows: 4, base: [84, 82, 90], vary: 10, grout: '#2c2b31', gap: 2, grime: 0.08 }), rough: 0.45 },
  wood: { metres: 1.5, make: () => ({ colour: planks(17, [140, 88, 50], 6) }), rough: 0.5 },
}
const WALLS = {
  tile: { metres: 1.6, make: () => tiles({ seed: 19, cols: 8, rows: 8, base: [220, 213, 196], vary: 8, grout: '#938975', gap: 2, grime: 0.04 }), rough: 0.3 },
  green: { metres: 1.6, make: () => tiles({ seed: 21, cols: 8, rows: 8, base: [38, 112, 72], vary: 12, grout: '#17452c', gap: 2, grime: 0.05 }), rough: 0.25 },
  brick: { metres: 1.6, make: () => tiles({ seed: 23, cols: 6, rows: 16, base: [146, 78, 58], vary: 20, grout: '#5a4438', gap: 1.5, grime: 0.09, half: true }), rough: 0.9 },
  cream: { metres: 3, make: () => { const colour = plaster(25, [196, 166, 124]); return { colour, bump: colour } }, rough: 0.9 },
  dark: { metres: 3, make: () => { const colour = plaster(27, [66, 64, 76]); return { colour, bump: colour } }, rough: 0.9 },
  panel: { metres: 2.2, make: () => tiles({ seed: 29, cols: 2, rows: 1, base: [214, 217, 219], vary: 3, grout: '#a9adb0', gap: 1.5, grime: 0.03 }), rough: 0.35 },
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

  const FINISHES = {
    matte: () => std({ roughness: 0.85 }),
    satin: () => std({ roughness: 0.45 }),
    gloss: () => std({ roughness: 0.16, metalness: 0.05 }),
    metal: () => std({ roughness: 0.4, metalness: 0.8 }),
    steel: () => std({ roughness: 0.5, metalness: 0.75, roughnessMap: texture(brushed(), false) }),
    marble: () => std({ roughness: 0.25, map: texture(veined()) }),
    wood: () => std({ roughness: 0.5, map: texture(planks(31, [168, 112, 68], 3)) }),
    darkWood: () => std({ roughness: 0.55, map: texture(planks(33, [96, 60, 38], 5)) }),
    // Painted boards: the grain with little colour of its own, so a tint shows as itself.
    painted: () => std({ roughness: 0.45, map: texture(planks(35, [168, 152, 144], 1)) }),
    leaf: () => std({ roughness: 0.7, side: THREE.DoubleSide }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
    glass: () => std({ roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false }),
  }
  function surface(table, prefix, name, other) {
    const key = own(table, name, other)
    return once(prefix + key, () => {
      const f = table[key]
      if (f.glass) return Object.assign(std({ color: 0xa9c4cf, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }), { userData: { metres: 1, glass: true } })
      const { colour, bump } = f.make()
      const m = std({ map: texture(colour), roughness: f.rough, ...(bump ? { bumpMap: texture(bump, false), bumpScale: 1.2 } : {}) })
      m.userData.metres = f.metres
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
