// What the live restaurant's things are made of (docs/RESTAURANT_SCENE.md, How
// it is drawn): tiles, planks, plaster and steel painted into canvases as the
// page opens, so no picture file is loaded. Every material takes its colour
// from the points of the shape (tint() in kinds.js), so things made of the
// same stuff in different colours are drawn together.

import * as THREE from 'three'
import { colourIn, lookIn, repeatOf } from '@shared/scene/finishes.js'
import { LOGO, STUFFS } from '@shared/scene/stuffs.js'
import { modelOf } from './models.js'
import { SHINE, paintLook } from './looks.js'
import { blotches, brushed, dice, grey, paint, planks, rgb, specks } from './paint.js'

export const BACK = 0x15131a // behind the room
const WORN = 6.7 // metres a floor's wear goes before it repeats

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

const plaster = (seed, base) => paint(512, 512, (g, w, h) => {
  const R = dice(seed)
  g.fillStyle = rgb(base, 0)
  g.fillRect(0, 0, w, h)
  blotches(g, R, w, h, 40, 0.07)
  // Lighter by its own colour: cream clouds on a dark wall look like stains.
  blotches(g, R, w, h, 34, 0.16, base.map(c => Math.min(255, Math.round(c * 1.16 + 6))).join(','))
  specks(g, R, w, h, 4000, 0.04)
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
/** What a window gives back: long soft streaks from top to bottom, more at its foot. Mostly nothing. */
const sheen = () => paint(256, 256, (g, w, h) => {
  const R = dice(71)
  const foot = g.createLinearGradient(0, 0, 0, h)
  for (const [at, a] of [[0, 0.62], [0.35, 0.42], [1, 0.8]]) foot.addColorStop(at, `rgba(255,255,255,${a})`)
  g.fillStyle = foot
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 9; i += 1) {
    const [x, wide] = [R(-60, w), R(6, 44)]
    g.fillStyle = `rgba(255,255,255,${R(0.1, 0.34)})`
    g.beginPath()
    g.moveTo(x + 90, 0)
    g.lineTo(x + 90 + wide, 0)
    g.lineTo(x + wide, h)
    g.lineTo(x, h)
    g.fill()
  }
})
/** A frying basket's wire: nothing between the wires. */
const wires = () => paint(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h)
  g.strokeStyle = '#fff'
  g.lineWidth = 13
  for (let i = 0; i < 5; i += 1) { const at = (i + 0.5) * w / 5; g.beginPath(); g.moveTo(at, 0); g.lineTo(at, h); g.moveTo(0, at); g.lineTo(w, at); g.stroke() }
})

/** Clouds that go on for ever: the right edge meets the left, the bottom the top. 0 to 1, `cells` lumps along a side. */
function clouds(size, seed, cells, across = 1) {
  const out = new Float32Array(size * size)
  let [strength, all] = [1, 0]
  for (let k = 0, [cx, cy] = [cells * across, cells]; k < 4; k += 1, cx *= 2, cy *= 2) {
    const R = dice(seed + k * 101)
    const lumps = Float32Array.from({ length: cx * cy }, () => R(0, 1))
    const soft = v => v * v * (3 - 2 * v)
    const [col, on, part] = [new Int32Array(size), new Int32Array(size), new Float32Array(size)]
    for (let x = 0; x < size; x += 1) { const u = x / size * cx; col[x] = Math.floor(u); on[x] = (col[x] + 1) % cx; part[x] = soft(u - col[x]) }
    for (let y = 0; y < size; y += 1) {
      const v = y / size * cy
      const row = Math.floor(v)
      const [fy, r1, r2] = [soft(v - row), row * cx, (row + 1) % cy * cx]
      for (let x = 0; x < size; x += 1) {
        const [a, b] = [lumps[r1 + col[x]], lumps[r2 + col[x]]]
        const [top, low] = [a + (lumps[r1 + on[x]] - a) * part[x], b + (lumps[r2 + on[x]] - b) * part[x]]
        out[y * size + x] += (top + (low - top) * fy) * strength
      }
    }
    all += strength
    strength /= 2
  }
  // Spread out: sums of lumps crowd round the middle.
  return out.map(v => Math.max(0, Math.min(1, (v / all - 0.5) * 1.9 + 0.5)))
}
/** Up to three of them in one picture, one a colour. */
const layers = (size, ...of) => paint(size, size, g => {
  const image = g.createImageData(size, size)
  for (let i = 0; i < size * size; i += 1) { for (let k = 0; k < 3; k += 1) image.data[i * 4 + k] = (of[k] ? of[k][i] : 0) * 255; image.data[i * 4 + 3] = 255 }
  g.putImageData(image, 0, 0)
})
/** A plain surface up close: `low` the darkest it gets, `specky` how grainy. */
const grain = (seed, low, cells, specky, size = 256) => paint(size, size, g => {
  const [c, R] = [clouds(size, seed, cells), dice(seed)]
  const image = g.createImageData(size, size)
  for (let i = 0; i < size * size; i += 1) {
    const v = 255 * (low + (1 - low) * c[i]) - R(0, specky)
    image.data.set([v, v, v, 255], i * 4)
  }
  g.putImageData(image, 0, 0)
})
/** Cardboard: the waves inside show through, and it is scuffed. */
const cardboard = () => paint(512, 512, (g, w, h) => {
  const R = dice(41)
  g.fillStyle = '#f0ece6'
  g.fillRect(0, 0, w, h)
  for (let y = 0; y < h; y += 8) { g.fillStyle = `rgba(70,40,12,${R(0.05, 0.13)})`; g.fillRect(0, y, w, 3) }
  for (let i = 0; i < 1500; i += 1) { g.fillStyle = R(0, 1) > 0.5 ? 'rgba(255,250,240,.28)' : 'rgba(80,46,16,.2)'; g.fillRect(R(0, w), R(0, h), R(3, 16), 1) }
  blotches(g, R, w, h, 18, 0.1, '80,46,16')
})
/** A blade's veins, along x. */
const veins = () => paint(256, 256, (g, w, h) => {
  const R = dice(43)
  g.fillStyle = '#e4e8dc'
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 70; i += 1) { g.fillStyle = R(0, 1) > 0.5 ? `rgba(255,255,230,${R(0.1, 0.4)})` : `rgba(10,40,10,${R(0.1, 0.35)})`; g.fillRect(0, R(0, h), w, R(1, 3)) }
  blotches(g, R, w, h, 10, 0.16, '10,30,6')
})
/** Rubber with holes for the water, or a drain's bars: dark where nothing is. */
const holes = bars => paint(256, 256, (g, w) => {
  g.fillStyle = '#fff'
  g.fillRect(0, 0, w, w)
  g.fillStyle = '#17171a'
  if (bars) for (let i = 0; i < 6; i += 1) g.fillRect(16, (i + 0.28) * w / 6, w - 32, w / 6 * 0.44)
  else for (let y = 0; y < 4; y += 1) for (let x = -1; x < 4; x += 1) { g.beginPath(); g.roundRect((x + (y % 2 ? 0.62 : 0.12)) * w / 4, (y + 0.2) * w / 4, w / 4 * 0.76, w / 4 * 0.6, 14); g.fill() }
})

/** Threads over and under each other. */
function weave() {
  const out = new Float32Array(256 * 256)
  for (let y = 0; y < 256; y += 1) for (let x = 0; x < 256; x += 1) out[y * 256 + x] = ((x >> 3) + (y >> 3)) % 2 ? Math.sin((x % 8 + 0.5) / 8 * Math.PI) : Math.sin((y % 8 + 0.5) / 8 * Math.PI) * 0.8
  return out
}
/**
 * What people are drawn with: skin, clothes, hair, shoes and eyes in one, so a person is drawn in one go.
 * Each point carries which picture it is in, its dye, what it is (STUFF in people/make/make.py) and how
 * light it is (`mark`). An apron and a cap have no picture: their weave and folds are `map`.
 */
function folkCloth(pictures, map) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, alphaTest: 0.3, alphaToCoverage: true })
  // Hair ends in strands: how much of a point they cover, with the picture itself left whole.
  Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor })
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { weave: { value: map }, pictures: { value: pictures } })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mark; varying vec4 vMark; varying vec2 vIn; varying vec3 vAt, vOut;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = mark; vIn = uv; vAt = position; vOut = normal;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D weave; uniform highp sampler2DArray pictures; varying vec4 vMark; varying vec2 vIn; varying vec3 vAt, vOut;
        vec3 round3(vec3 p) {
          vec3 w = vOut * vOut; w *= w; w /= w.x + w.y + w.z + 1e-4;
          return texture2D(weave, p.zy).rgb * w.x + texture2D(weave, p.xz).rgb * w.y + texture2D(weave, p.xy).rgb * w.z;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 pic = texture(pictures, vec3(vIn, floor(vMark.x + .5)));
        float kind = floor(vMark.z + .5);
        // Strands thin out when they are drawn small: they are kept as full as they look close by.
        if (kind == 2.) pic.a = clamp(pic.a * (vMark.x < .5 ? .8 : 1.65) - (vMark.x < .5 ? .06 : .2), 0., 1.);
        diffuseColor *= pic;
        float plain = vMark.x < .5 && (kind == 1. || kind == 5.) ? 1. : 0.;
        vec3 near3 = round3(vAt * 15.), wide3 = round3(vAt * vec3(1.9, 1.5, 1.9));
        float fold = wide3.g;
        diffuseColor.rgb *= mix(vec3(1.), vec3((.72 + .52 * fold) * (.93 + .12 * near3.r)) * 1.5, plain);`)
      // Hair keeps what it covers of a point, so its ends are soft: the picture's own points are cut finer than this.
      .replace('#include <alphatest_fragment>', 'if (diffuseColor.a < .03) discard;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = kind == 0. ? .52 : kind == 1. ? .9 : kind == 2. ? .6 : kind == 3. ? .45 : kind == 4. ? .06 : .85;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Folds and seams stand out: a picture's light and dark as heights.
          vec3 at = -vViewPosition, dx = dFdx(at), dy = dFdy(at);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1) * faceDirection;
          float high = kind == 1. ? mix(pic.r * .005, fold * .014 + near3.r * .0005, plain) : kind == 0. ? pic.g * .0018 : 0.;
          // Where two pictures meet the step between them is no fold.
          vec2 rise = clamp(vec2(dFdx(high), dFdy(high)), -.003, .003);
          normal = normalize(abs(det) * normal - sign(det) * (rise.x * r1 + rise.y * r2));
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // Light from behind catches their edges, so they stand out from the room; a little goes through skin.
        float edge = 1. - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += diffuseColor.rgb * (kind == 4. ? vec3(.2) : vec3(.3, .28, .26) * pow(edge, 3.) + (kind == 0. ? vec3(.1, .035, .02) : vec3(0.)));`)
  }
  return m
}

/** For shade and shadows: strands of hair are cards mostly seen through, which would lie on a face as dark squares, so they throw none. */
export function bald(material) {
  material.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mark;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nif (mark.z > 1.5 && mark.z < 2.5) gl_Position = vec4(2., 2., 2., 1.);')
  }
  return material
}

/** Wear over a floor, larger than its picture's repeat: lighter and duller where it is walked on, so no two spots look the same. */
function worn(material, cloud, wide) {
  material.onBeforeCompile = s => {
    Object.assign(s.uniforms, { wear: { value: cloud }, wide: { value: wide } })
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D wear; uniform vec2 wide;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nvec3 used = texture2D(wear, vMapUv * wide).rgb;\ndiffuseColor.rgb *= .8 + .36 * used.r;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * (.5 + used.g), .08, 1.);')
  }
  return material
}

/** A picture's light and dark in the colour of each point: `light` is how light it is by itself. */
function dyed(material, light) {
  material.userData.plain = true // its colour is its points' alone
  material.onBeforeCompile = s => {
    s.uniforms.byItself = { value: Math.max(light, 0.004) }
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float byItself;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = vec3(mix(1., clamp(dot(diffuseColor.rgb, vec3(.3, .59, .11)) / byItself, .15, 1.7), .55));')
  }
  return material
}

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
const KEPT = 40 // finishes made of numbers held at once: a colour being picked makes a new one each time
const own = (table, name, other) => (Object.hasOwn(table, name) ? name : other)

/** The materials of one room. finish(), floor() and wall() make each once; dispose() lets them all go. `brand`: the group's colours, for what is made in them. */
export function makeMaterials(renderer, brand = null) {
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
    matte: () => laid(1.3, 1, { roughness: 0.85, map: texture(grain(45, 0.92, 3, 12)) }),
    satin: () => laid(0.45, 1, { roughness: 0.75, map: texture(grain(47, 0.95, 3, 7, 128)), roughnessMap: texture(grain(49, 0.42, 6, 30, 128), false) }),
    // Padded seats: soft creases, a dull shine.
    leather: () => { const creased = texture(grain(63, 0.5, 9, 26), false); return laid(0.5, 1, { roughness: 0.52, map: texture(grain(65, 0.95, 5, 6)), bumpMap: creased, bumpScale: 0.9 }) },
    gloss: () => std({ roughness: 0.14, metalness: 0.05 }),
    metal: () => laid(0.5, 1, { roughness: 0.72, metalness: 0.8, map: texture(grain(51, 0.88, 4, 10, 128)), roughnessMap: texture(grain(53, 0.34, 5, 24, 128), false) }),
    // Cast iron: pitted, and greasy in places.
    iron: () => { const pits = texture(grain(55, 0.55, 12, 90, 128), false); return laid(0.16, 1, { roughness: 0.9, metalness: 0.35, map: texture(grain(57, 0.75, 8, 40, 128)), roughnessMap: pits, bumpMap: pits, bumpScale: 0.8 }) },
    card: () => laid(0.42, 1, { roughness: 0.92, map: texture(cardboard()) }),
    // Fried, baked and cut: darker in places, and rough.
    food: () => { const lumps = texture(grain(59, 0.45, 7, 40, 128), false); return laid(0.06, 1, { roughness: 0.62, map: texture(grain(61, 0.74, 5, 26, 128)), bumpMap: lumps, bumpScale: 1.4 }) },
    rubber: () => laid(0.34, 1, { roughness: 0.9, map: texture(holes(false)) }),
    grate: () => laid(0.3, 1, { roughness: 0.4, metalness: 0.75, map: texture(holes(true)) }),
    steel: () => laid(0.7, 1, { roughness: 1, metalness: 0.82, map: texture(brushed(false)), roughnessMap: texture(brushed(true), false) }),
    marble: () => laid(1.7, 1, { roughness: 0.22, map: texture(veined()) }),
    wood: () => laid(1.5, 2, { roughness: 0.46, map: texture(planks(31, [168, 114, 72], 3)), bumpMap: texture(planks(31, [0, 0, 0], 3, true), false), bumpScale: 0.6 }),
    darkWood: () => laid(1.5, 2, { roughness: 0.5, map: texture(planks(33, [98, 62, 40], 4)) }),
    // Painted boards: the grain with little colour of its own, so a tint shows as itself.
    painted: () => laid(1.6, 2, { roughness: 0.4, map: texture(planks(35, [172, 158, 150], 1)) }),
    // Wire with nothing between: a frying basket.
    wire: () => laid(0.1, 1, { roughness: 0.35, metalness: 0.8, map: texture(wires()), alphaTest: 0.4, side: THREE.DoubleSide }),
    leaf: () => laid(0.5, 1, { roughness: 0.55, map: texture(veins()), side: THREE.DoubleSide }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
    glass: () => Object.assign(std({ roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false }), { userData: { glass: true } }),
    // Jars and wine glasses: small, so they would be lost as clear as a pane.
    jar: () => std({ color: 0xdfeaf0, roughness: 0.08, transparent: true, opacity: 0.42, depthWrite: false }),
  }
  // A finish made of numbers (looks.js), the ones used last kept.
  const looks = new Map()
  function look(l, on) {
    const from = l.sort === 'stuff' ? surfaceOf(l.of) : l.sort === 'picture' ? l.image && picture(l.image) : l.of ? want('stuff:' + l.of) : null
    if ((l.sort === 'stuff' || l.sort === 'picture') && !from) return look({ sort: 'paint', colour: l.colour ?? STUFFS[l.of]?.colour ?? 0xd9d5cc }, on)
    const now = { ...lookIn(l, brand), ...(l.sort === 'picture' ? { shape: from.shape } : {}) }
    const key = on + (from ? '+' : '') + JSON.stringify(now)
    const old = looks.get(key)
    looks.delete(key)
    const made = old || (() => {
      if (l.sort === 'stuff' || l.sort === 'picture') {
        const r = repeatOf(now)
        const m = std(l.sort === 'stuff' ? { ...from, color: STUFFS[l.of].dye ? now.colour ?? STUFFS[l.of].colour : 0xffffff } : { map: from.map, roughness: SHINE[l.shine] ?? 0.8, ...(l.relief ? { bumpMap: from.bump, bumpScale: 1.1 } : {}) })
        m.userData = { look: true, shared: true, wide: r.wide / 1000, tall: r.tall / 1000, stands: false, turn: on === 'floor' ? (now.turn || 0) * Math.PI / 180 : 0 }
        return m
      }
      const p = paintLook(now, undefined, from?.colour)
      const put = (canvas, colour) => { const t = texture(canvas, colour); textures.pop(); return t }
      const m = std({ map: put(p.colour(), true), roughness: p.rough ? 1 : p.dull ?? 0.6, metalness: p.metal || 0, ...(p.rough ? { roughnessMap: put(p.rough(), false) } : {}), ...(p.bump ? { bumpMap: put(p.bump(), false), bumpScale: 1.4 } : {}) })
      // Lying boards stand up on a wall. A floor's turn is by hand.
      m.userData = { look: true, wide: p.r.wide / 1000, tall: p.r.tall / 1000, stands: on === 'wall' && !!p.lies, turn: on === 'floor' ? (now.turn || 0) * Math.PI / 180 : 0 }
      return on === 'floor' ? worn(m, wear(), new THREE.Vector2(p.r.wide / 1000 / WORN, p.r.tall / 1000 / WORN)) : m
    })()
    looks.set(key, made)
    // One let go that is still seen is only sent to the graphics card again.
    if (looks.size > KEPT) { const [first, m] = looks.entries().next().value; looks.delete(first); letGo(m) }
    return made
  }
  // A thing from a file (models.js): its pictures, and each part in its own colours or dyed.
  /** The parts of a thing from a file: [{ part, geometry, plain, dyed }] with its `size`; null until it is here, when `missing` names it. */
  function model(name) {
    const m = want(name)
    if (!m) return null
    return once('model:' + name, () => {
      const looks = m.looks.map(l => {
        const put = (image, colour) => { const t = texture(image, colour); t.flipY = false; return t }
        const rough = l.rough && put(l.rough, false)
        return {
          ...(l.colour ? { map: put(l.colour, true) } : {}), ...(l.normal ? { normalMap: put(l.normal, false) } : {}),
          ...(rough ? { roughnessMap: rough, roughness: l.roughness ?? 1, ...(l.metal ? { metalnessMap: rough, metalness: l.metalness ?? 1 } : {}) } : { roughness: l.roughness ?? 0.7, metalness: l.metalness ?? 0 }),
          ...(l.cut ? { alphaTest: 0.4, side: THREE.DoubleSide } : l.both ? { side: THREE.DoubleSide } : {}),
          ...(l.lit ? { emissive: l.lit, ...(l.glow ? { emissiveMap: put(l.glow, true) } : {}) } : {}),
          ...(l.clear < 1 ? { transparent: true, opacity: l.clear, depthWrite: false } : {}),
        }
      })
      return { size: m.size, sets: m.sets.map(s => ({ ...s, plain: once('model:' + name + s.look, () => std(looks[s.look])), get dyed() { return once('dyed:' + name + s.part + s.look, () => dyed(std(looks[s.look]), s.light)) }, get lit() { return once('lit:' + name, () => std({ ...looks[s.look], emissive: 0xffd9a0, emissiveIntensity: 0.6 })) } })), dispose() {} }
    })
  }
  // A surface from a picture (stuffs.js): its three pictures, shared by all that is made of it.
  const surfaceOf = name => { const m = want('stuff:' + name); return m && once('surface:' + name, () => ({ map: texture(m.colour), normalMap: texture(m.normal, false), roughnessMap: texture(m.rough, false), roughness: 1 })) }
  /** A thing's part in it, at its true size; plain until it is here. */
  function stuffed(name) {
    const maps = surfaceOf(name)
    const [wide, tall] = STUFFS[name].across
    return maps ? once('stuffed:' + name, () => laid(wide / 1000, wide / tall, maps)) : once('satin', FINISHES.satin)
  }
  /** A group's own picture ('brand:logo' is its logo): { shape (wide by high), plain, lit }, or null while there is none. */
  function picture(of) {
    const url = of === LOGO ? brand?.logo : of
    const m = url && want('picture:' + url)
    if (!m) return null
    return once('picture:' + url, () => {
      const map = texture(m.canvas)
      const clear = m.clear ? { transparent: true, alphaTest: 0.02 } : {}
      return { shape: m.shape, map, get bump() { return once('bump:' + url, () => texture(m.canvas, false)) }, plain: std({ map, roughness: 0.62, ...clear }), lit: std({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.75, ...clear }), dispose() { this.plain.dispose(); this.lit.dispose() } }
    })
  }
  /**
   * Tubes from a picture of them on nothing: { tubes, halo, round, colour }, or null until it is here. `halo` is their light
   * on what is behind them, `round` further out than they are by that share of their longer side; `colour` what they come
   * to. In one `colour`, their middles still white, or as they are; `off` pale glass and no halo.
   */
  function neon(url, colour, off) {
    const m = url && want('picture:' + url)
    if (!m) return null
    return once(`neon:${colour}:${off}:${url}`, () => {
      const { width: w, height: h } = m.canvas
      const blank = (cw, ch) => { const c = document.createElement('canvas'); Object.assign(c, { width: Math.max(1, Math.round(cw)), height: Math.max(1, Math.round(ch)) }); return c }
      const c = blank(w, h)
      const g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(m.canvas, 0, 0)
      const bits = g.getImageData(0, 0, w, h)
      const { data } = bits
      // Light has no dark colours: one picked is as bright as it goes, black a warm white.
      const asked = colour == null ? null : new THREE.Color(colour).getHexString().match(/../g).map(v => parseInt(v, 16))
      const one = asked && (Math.max(...asked) < 60 ? [255, 244, 232] : asked.map(v => v * 255 / Math.max(...asked)))
      // Its edges aren't each other's neighbours, as those of a surface that goes on are.
      const drawn = from => Object.assign(texture(from), { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping })
      const sum = [0, 0, 0, 0]
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue
        const [top, low] = [Math.max(data[i], data[i + 1], data[i + 2]), Math.min(data[i], data[i + 1], data[i + 2])]
        const white = top ? (low / top) ** 2 : 0
        if (off) { data[i] = 206; data[i + 1] = 205; data[i + 2] = 200 } else if (one) for (let k = 0; k < 3; k += 1) data[i + k] = one[k] + (255 - one[k]) * Math.min(0.75, white)
        const a = data[i + 3]
        for (let k = 0; k < 3; k += 1) sum[k] += data[i + k] * a
        sum[3] += a
      }
      g.putImageData(bits, 0, 0)
      const mean = sum.slice(0, 3).map(v => v / Math.max(1, sum[3]))
      const top = Math.max(1, ...mean)
      const tubes = new THREE.MeshBasicMaterial({ map: drawn(c), transparent: true, depthWrite: false, vertexColors: true, side: THREE.DoubleSide, toneMapped: !!off })
      if (off) return { tubes, halo: null, round: 0, colour: 0, dispose: () => { tubes.map.dispose(); tubes.dispose() } }
      // Made small and large again, twice over: a blur every browser can draw.
      const round = 0.35
      const pad = round * Math.max(w, h)
      const wide = blank((w + pad * 2) / 4, (h + pad * 2) / 4)
      const k = wide.width / (w + pad * 2)
      const wg = wide.getContext('2d')
      wg.drawImage(c, pad * k, pad * k, w * k, h * k)
      const halo = blank(256, 256 * (h + pad * 2) / (w + pad * 2))
      const hg = halo.getContext('2d')
      hg.fillStyle = '#000'
      hg.fillRect(0, 0, halo.width, halo.height)
      hg.globalCompositeOperation = 'lighter'
      for (const [across, power] of [[64, 0.32], [26, 0.36], [11, 0.42]]) {
        let from = wide
        while (from.width / 2 > across) { const next = blank(from.width / 2, from.height / 2); next.getContext('2d').drawImage(from, 0, 0, next.width, next.height); from = next }
        const small = blank(across, across * halo.height / halo.width)
        Object.assign(small.getContext('2d'), { imageSmoothingQuality: 'high' }).drawImage(from, 0, 0, small.width, small.height)
        hg.globalAlpha = power
        hg.imageSmoothingQuality = 'high'
        hg.drawImage(small, 0, 0, halo.width, halo.height)
      }
      const glow = new THREE.MeshBasicMaterial({ map: drawn(halo), transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, depthWrite: false, vertexColors: true }) // light on light: a pale wall is tinted, never washed out
      return { tubes, halo: glow, round, colour: new THREE.Color(...mean.map(v => v / top)).getHex(), dispose: () => { for (const x of [tubes, glow]) { x.map.dispose(); x.dispose() } } }
    })
  }
  /** Words painted, in chalk, lit or in lit tubes: { shape (wide by high), plain }. */
  function words(text, colour, how = 'plain') {
    return once(`words:${how}:${colour}:${text}`, () => {
      const high = 128
      const c = document.createElement('canvas')
      const g = c.getContext('2d')
      const font = `${how === 'neon' ? 'italic 500' : how === 'chalk' ? '600' : '700'} 84px ${how === 'chalk' ? '"Segoe Print", "Bradley Hand", "Comic Sans MS", ' : ''}system-ui, sans-serif`
      g.font = font
      Object.assign(c, { width: Math.min(2048, Math.ceil(g.measureText(text).width) + 48), height: high })
      const hex = '#' + new THREE.Color(colour).getHexString()
      Object.assign(g, { font, textBaseline: 'middle', textAlign: 'center', fillStyle: hex, lineJoin: 'round', lineCap: 'round' })
      const at = [text, c.width / 2, high / 2 + 4, c.width - 24]
      if (how === 'neon') {
        Object.assign(g, { strokeStyle: hex, shadowColor: hex, shadowBlur: 18, lineWidth: 7 })
        g.strokeText(...at)
        Object.assign(g, { strokeStyle: '#ffffff', shadowBlur: 5, lineWidth: 2.6 })
        g.strokeText(...at)
      } else g.fillText(...at)
      const map = texture(c)
      const m = std({ map, roughness: 0.8, transparent: true, depthWrite: false, ...(how === 'neon' || how === 'lit' ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.1 } : { alphaTest: 0.02 }) })
      return { shape: c.width / high, plain: m, dispose: () => m.dispose() }
    })
  }
  const missing = new Set()
  const asked = new Set()
  /** What a file holds, or null; what isn't here yet is remembered for wanted(). */
  function want(name) { asked.add(name); const m = modelOf(name); if (m === undefined) missing.add(name); return m || null }
  const letGo = m => { if (!m.userData.shared) for (const k of ['map', 'bumpMap', 'roughnessMap']) m[k]?.dispose(); m.dispose() }
  const wear = () => once('wear', () => texture(layers(256, clouds(256, 63, 4), clouds(256, 65, 6)), false))
  function surface(table, prefix, name, other) {
    if (name && typeof name === 'object') return look(name, prefix.slice(0, -1))
    const key = own(table, name, other)
    return once(prefix + key, () => {
      const f = table[key]
      if (f.glass) return Object.assign(std({ color: 0xa9c4cf, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false, map: once('sheen', () => texture(sheen())), side: THREE.DoubleSide }), { userData: { metres: 1, glass: true } })
      const { colour, bump, rough } = f.make()
      const m = std({ map: texture(colour), roughness: rough ? 1 : f.rough, ...(rough ? { roughnessMap: texture(rough, false) } : {}), ...(bump ? { bumpMap: texture(bump, false), bumpScale: 1.2 } : {}) })
      Object.assign(m.userData, { metres: f.metres, tall: f.tall || 1 })
      // Its own picture says how far a repeat goes: the wear's is WORN metres along both ways.
      return table === FLOORS ? worn(m, wear(), new THREE.Vector2(f.metres / WORN, f.metres / (f.tall || 1) / WORN)) : m
    })
  }
  return {
    finish: name => (name.startsWith('stuff:') ? stuffed(name.slice(6)) : once(name, FINISHES[name])),
    floor: name => surface(FLOORS, 'floor:', name, 'stone'),
    wall: name => surface(WALLS, 'wall:', name, 'cream'),
    /** What people wear and are made of (person.js). */
    /** What people are drawn with; `pictures` are folk()'s. */
    folk: pictures => once('folk', () => folkCloth(pictures, texture(layers(256, weave(), clouds(256, 67, 3, 4), clouds(256, 69, 5)), false))),
    folkShadow: () => once('folkShadow', () => bald(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }))),
    /** The things they hold. */
    held: () => once('held', () => std({ vertexColors: true, roughness: 0.6 })),
    model,
    picture,
    neon,
    words,
    /** What was asked for since this was last called: a room keeps the names it needs (house.js). */
    asked() { const names = new Set(asked); asked.clear(); return names },
    /** Which things from files were asked for and weren't here yet; asking empties it. */
    wanted() { const names = [...missing]; missing.clear(); return names },
    /** A colour as a number: the group's own where it names one. */
    colour: v => colourIn(v, brand),
    dispose() { for (const m of looks.values()) letGo(m); for (const m of made.values()) m.dispose?.(); for (const t of textures) t.dispose() },
  }
}
