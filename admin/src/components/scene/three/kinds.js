// The things on a floor plan in 3D, one builder a kind; a kind without one is a
// plain steel box (docs/RESTAURANT_SCENE.md, How it is drawn). Each is built in
// its own frame, in metres: its front looks along +z, x runs to the right as
// someone in front of it sees it, y is up. Real screens are not drawn
// here, only the frames round them: slotsOf() in shared/scene/frame.js says
// where they are.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { kioskOf, SCREEN_THICK, screenFront, tillOf } from '@shared/scene/frame.js'
import { chairLook, chairOf, seatsOf, thingFor } from '@shared/scene/seats.js'
import { BACK } from './back.js'
import { BAR } from './bar.js'
import { STUFFS } from '@shared/scene/stuffs.js'
import { CLIMBING } from './climbing.js'
import { COOKING } from './cooking.js'
import { DECOR } from './decor.js'
import { DOORS } from './doors.js'
import { FURNITURE } from './furniture.js'
import { HOT } from './hot.js'
import { LAMPS } from './lamps.js'
import { made } from './made.js'
import { SIGNS } from './signs.js'
import { isModel } from './models.js'
import { WASHROOM } from './washroom.js'
import { BLACK, BOTTLES, C, DARK, FOOD, GREY, METAL, PLATINUM, STEEL, WHITE, glow, luck } from './palette.js'

/** What a builder draws with: shapes in the thing's own frame, added to `group`. */
export function toolsFor(group, mats, item, f, [z1, z2], accent) {
  const add = (geometry, finish, tint, x, y, z) => {
    const m = new THREE.Mesh(geometry, mats.finish(finish))
    m.userData.tint = tint
    m.position.set(x, y, z)
    group.add(m)
    return m
  }
  const t = {
    W: f.size[0], D: f.size[1], z1, z2, H: z2 - z1, o: item.options || {}, item, accent, faces: [], lights: [], lamps: [], airs: [], moves: [], parts: [], tools: [], level: null, plan: null, worked: false,
    box(w, h, d, [finish, tint], x = 0, y = 0, z = 0, r = 0.012) {
      // Too thin to see: nothing is drawn, and what turns it afterwards still has something to turn.
      if (!(w > 0.001 && h > 0.001 && d > 0.001)) return new THREE.Object3D()
      return add(r && Math.min(w, h, d) > r * 2.2 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), finish, tint, x, y, z)
    },
    can: (r1, r2, h, [finish, tint], x, y, z, n = 20) => add(new THREE.CylinderGeometry(r1, r2, h, n), finish, tint, x, y, z),
    ball: (r, [finish, tint], x, y, z) => add(new THREE.SphereGeometry(r, 12, 9), finish, tint, x, y, z),
    crumb: (r, [finish, tint], x, y, z) => add(new THREE.IcosahedronGeometry(r, 0), finish, tint, x, y, z),
    /** Turned on a lathe: `side` is its outline from the bottom round to the top, each [out, up]. */
    turned: (side, [finish, tint], x, y, z, n = 32) => add(new THREE.LatheGeometry(side.map(p => new THREE.Vector2(...p)), n), finish, tint, x, y, z),
    /** A bent pipe or handle through some points. */
    pipe: (points, r, [finish, tint], n = 14) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal'), n, r, 7), finish, tint, 0, 0, 0),
    mesh: add,
  }
  // For what moves or is not always seen (climbing.js): made in a group of its own, joined by room.js.
  /** Shapes that move together: gives the group to move. */
  t.apart = make => { const was = group; const own = new THREE.Group(); group = own; make(); group = was; const holder = new THREE.Group(); was.add(holder); t.parts.push({ own, holder }); return holder }
  /** A part of it a cook takes in hand, where they hold it: one with the rest of it where nobody cooks. `more`: { middle, r, moves } for what is stirred or tossed in. */
  t.tool = (name, grip, make, more) => {
    if (!t.worked) { make(); return }
    t.tools.push({ id: name + t.tools.length, name, grip, ...more, holder: t.apart(make) })
  }
  /** Shapes shown only at times: `peek`, from above, while this level is shown alone; `roof`, while someone is inside. */
  let inside = null
  t.within = (name, make) => { inside = name; const was = group; const own = new THREE.Group(); const holder = new THREE.Group(); group = own; make(); group = was; inside = null; was.add(holder); t.parts.push({ own, holder, name }) }
  /** One shape `n` times over, each put in its place by its matrix. */
  t.repeat = (geometry, finish, tint, n) => {
    const count = geometry.attributes.position.count
    const c = new THREE.Color(tint)
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(), 3))
    const m = new THREE.InstancedMesh(geometry, mats.finish(finish), n)
    m.frustumCulled = false
    m.castShadow = true
    m.receiveShadow = true
    m.userData.moves = true
    const holder = new THREE.Group()
    holder.add(m)
    group.add(holder)
    t.parts.push({ holder, name: inside })
    return m
  }
  /** A knob to turn on the front, `at` how far round it is. */
  t.knob = (r, x, y, z, at = 0) => {
    t.can(r * 1.25, r * 1.25, 0.006, METAL, x, y, z + 0.003, 20).rotation.x = Math.PI / 2
    t.can(r * 0.9, r, 0.024, BLACK, x, y, z + 0.018, 20).rotation.x = Math.PI / 2
    t.box(r * 0.22, r * 0.9, 0.004, WHITE, x + Math.sin(at) * r * 0.45, y + Math.cos(at) * r * 0.45, z + 0.031, 0).rotation.z = -at
  }
  /** Doors or drawers across the front, a handle on each. */
  t.fronts = (w, y0, h, z, n, rows, look) => {
    const [cw, ch] = [w / n, h / rows]
    for (let r = 0; r < rows; r += 1) {
      for (let i = 0; i < n; i += 1) {
        const [x, y] = [-w / 2 + (i + 0.5) * cw, y0 + (r + 0.5) * ch]
        t.box(cw - 0.025, ch - 0.025, 0.02, look, x, y, z + 0.01, 0.006)
        if (rows > 1) t.box(cw * 0.5, 0.018, 0.03, METAL, x, y + ch * 0.28, z + 0.035, 0)
        else t.box(0.018, Math.min(0.24, ch * 0.4), 0.03, METAL, x + cw * 0.36, y + ch * 0.08, z + 0.035, 0)
      }
    }
  }
  /** A body on a plinth with a top, and doors or drawers in it. */
  t.bench = (n, rows, body = STEEL, top = STEEL) => {
    const base = z1 + Math.min(0.09, t.H * 0.2)
    t.box(t.W - 0.08, base - z1, t.D - 0.1, DARK, 0, (z1 + base) / 2, -0.02, 0)
    t.box(t.W - 0.01, z2 - 0.045 - base, t.D - 0.05, body, 0, (base + z2 - 0.045) / 2, -0.015)
    t.box(t.W, 0.045, t.D, top, 0, z2 - 0.022, 0)
    if (t.H > 0.3) t.fronts(t.W - 0.04, base + 0.02, z2 - 0.08 - base, t.D / 2 - 0.04, n, rows, body)
  }
  t.pans = (w, y, z, n) => {
    for (let i = 0; i < n; i += 1) {
      const x = -w / 2 + (i + 0.5) * w / n
      t.box(w / n - 0.03, 0.025, 0.26, METAL, x, y, z, 0)
      for (let k = 0; k < 9; k += 1) t.crumb(0.028 + luck(k, i) * 0.014, ['food', FOOD[i % FOOD.length]], x + (luck(k, i + 9) - 0.5) * (w / n - 0.1), y + 0.02, z + (luck(k, i + 19) - 0.5) * 0.18)
    }
  }
  t.fries = (w, d, y, n) => {
    for (let k = 0; k < n; k += 1) {
      const m = t.box(0.012, 0.012, 0.05 + luck(k, 1) * 0.04, ['food', C.fries], (luck(k, 2) - 0.5) * w, y + luck(k, 3) * 0.04, (luck(k, 4) - 0.5) * d, 0)
      m.rotation.set(luck(k, 5) - 0.5, luck(k, 6) * 3, luck(k, 7) - 0.5)
    }
  }
  t.bottles = (w, y, z, n) => {
    for (let i = 0; i < n; i += 1) {
      const x = -w / 2 + (i + 0.5) * w / n
      t.can(0.03, 0.033, 0.17, ['gloss', BOTTLES[i % 5]], x, y + 0.085, z, 8)
      t.can(0.011, 0.028, 0.07, ['gloss', BOTTLES[i % 5]], x, y + 0.2, z, 8)
    }
  }
  /** A frame round a real screen: its face is just behind the screen's. */
  t.frame = (w, h, x, y) => {
    const front = screenFront(t.D)
    const thick = Math.min(SCREEN_THICK, Math.max(0.03, t.D))
    t.box(w, h, thick, ['satin', C.black], x, y, front - thick / 2, 0.008)
    // The arm it hangs on, back to where its place on the plan ends.
    const arm = t.D / 2 + front - thick
    if (arm > 0.03) t.box(0.05, 0.05, arm, METAL, x, y, -t.D / 2 + arm / 2, 0)
  }
  /** What a part is drawn in: the colour picked for it (`dyed` is the finish that shows one as itself), or as it comes. */
  t.look = (part, as, dyed = as[0]) => { const v = t.o.look?.[part]
    if (v == null) return as
    if (typeof v !== 'object') return [dyed, mats.colour(v)]
    return ['stuff:' + v.of, STUFFS[v.of].dye ? mats.colour(v.colour ?? STUFFS[v.of].colour) : undefined]
  }
  /** One of the group's own pictures: mats.picture()'s, or null. */
  t.picture = of => (of ? mats.picture(of) : null)
  /** One of its pictures as neon: mats.neon()'s, or null. */
  t.neon = (of, colour, off) => mats.neon(of, colour == null ? null : mats.colour(colour), off)
  t.plane = (material, w, h, x, y, z, uv) => { const g = new THREE.PlaneGeometry(w, h); if (uv) g.attributes.uv.array.forEach((v, i, all) => { all[i] = 0.5 + (v - 0.5) * uv[i % 2] }); const m = new THREE.Mesh(g, material); m.position.set(x, y, z); group.add(m); return m }
  /** Words on a sign (mats.words()), or null with none. */
  t.words = (text, colour, how) => (text?.trim() ? mats.words(text.trim(), colour, how) : null)
  /** A thing from a file as large as its place, or `high` (and as wide as goes with that) with its foot at `y`. A box until it is here. */
  t.model = (name, { y = z1, high = t.H, lit } = {}) => {
    const m = mats.model(name)
    if (!m) { t.box(t.W, high, t.D, ['matte', 0xd8d1c4], 0, y + high / 2, 0); return }
    for (const s of m.sets) {
      const v = t.o.look?.[s.part]?.colour ?? t.o.look?.[s.part]
      const one = new THREE.Mesh(s.geometry.clone(), lit && s.part === lit ? s.lit : v == null ? s.plain : s.dyed)
      if (s.dyes) one.userData.dyed = true
      else one.userData.tint = v == null ? s.paint : mats.colour(v)
      one.position.set(0, y, 0)
      one.scale.set(t.W / m.size[0], high / m.size[1], t.D / m.size[2])
      group.add(one)
    }
  }
  /** Another thing as part of this one, turned and put where it goes: [w, d] and [bottom, top] in metres. */
  t.put = (kind, size, z, { x = 0, back = 0, turn = 0, look } = {}) => {
    const own = new THREE.Group()
    own.position.set(x, 0, back)
    own.rotation.y = turn
    group.add(own)
    builderOf(kind)(toolsFor(own, mats, { kind, options: { look } }, { size }, z, accent), {})
  }
  /** The seats that come with a table (seats.js). */
  t.seats = () => {
    const kind = t.o.seats ? chairOf(item) : null
    const chair = kind && thingFor(kind)
    for (const s of seatsOf(item, f.size)) t.put(kind, chair.size.map(v => v / 1000), chair.z.map(v => z1 + v / 1000), { x: s.x, back: s.z, turn: s.turn, look: chairLook(item) })
  }
  t.light = (x, y, z, colour, power, reach) => { t.lights.push({ x, y, z, colour, power, reach }) }
  /** Something in the air above a spot (air.js): `high` how far it goes, `size` one bit's, from a round (`wide`), a `ring` or an oblong (`over`). */
  t.air = (sort, x, y, z, more) => { t.airs.push({ sort, x, y, z, ...more }) }
  t.steam = (x, y, z, wide, high = 0.6, power = 0.3, n = 9) => t.air('steam', x, y, z, { n, wide, high, size: high * 0.5, pace: 0.2, colour: 0xf3eee6, power: power * 1.9 })
  t.glow = (x, y, z, size, colour, power = 0.5, pace = 0) => t.air('glow', x, y, z, { size, colour, power, pace })
  /** Light falling from a lamp `r` wide, seen in the air, and where it lands. */
  t.beam = (x, y, z, r, wide, down, colour, strength) => { t.lamps.push({ x, y, z, r, wide, down, colour, strength }) }
  t.pool = (x, z, wide, colour, strength) => { t.lamps.push({ x, y: 0, z, wide, colour, strength, floor: true }) }
  return t
}

const KINDS = {
  till(t) {
    // A slim platinum slab: on a folded plate with a small screen for the guest,
    // or, with options.stand 'tall', on an upright plate and a base.
    const y = t.z1
    const { tall, scale: s, ridge, front, back } = tillOf(t.item)
    /** A plate as wide as `w` between two points of the side view, each [forward, up]. */
    const plate = (w, [z1, y1], [z2, y2], thick, look, x = 0, lift = 0) => {
      const [dz, dy] = [z2 - z1, y2 - y1]
      const long = Math.hypot(dz, dy)
      const m = t.box(w * s, thick * s, long * s, look, x * s, y + ((y1 + y2) / 2 + lift * dz / long) * s, ((z1 + z2) / 2 - lift * dy / long) * s, 0.004)
      m.rotation.x = Math.atan2(-dy, dz)
      return m
    }
    /** What shows on a plate's upper side: lit while the till is on. */
    const face = (w, [z1, y1], [z2, y2], x, lift) => {
      const [dz, dy] = [z2 - z1, y2 - y1]
      const long = Math.hypot(dz, dy)
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w * s, (long - 0.016) * s))
      m.position.set(x * s, y + ((y1 + y2) / 2 + lift * dz / long) * s, ((z1 + z2) / 2 - lift * dy / long) * s)
      // Its top is the plate's first end; a plate that falls away to the back is read from behind.
      m.rotation.set(Math.atan2(-dz, -dy), 0, 0)
      if (dz < 0) m.rotation.set(-Math.atan2(-dz, -dy), Math.PI, 0, 'YXZ')
      t.faces.push(m)
    }
    if (tall) {
      t.box(0.24 * s, 0.014 * s, 0.26 * s, PLATINUM, 0, y + 0.007 * s, 0, 0.004)
      plate(0.16, [-0.03, 0.014], [-0.03, 0.27], 0.014, PLATINUM)
      plate(0.16, [-0.03, 0.27], [0.03, 0.29], 0.014, PLATINUM)
    } else {
      plate(0.33, ridge, front, 0.01, PLATINUM)
      plate(0.33, ridge, back, 0.01, PLATINUM)
      const [a, b] = [0.1, 0.88].map(k => ridge.map((v, i) => v + (back[i] - v) * k))
      plate(0.175, a, b, 0.012, PLATINUM, 0.06, -0.014)
      face(0.16, a, b, 0.06, -0.021)
    }
    plate(0.33, ridge, front, 0.014, PLATINUM, 0, 0.018)
    // Its own screen is a slot (slotsOf(), frame.js).
    // The card machine, by the guest.
    t.box(0.08, 0.05, 0.16, BLACK, Math.min(0.36, t.W / 2), y + 0.03, -0.1)
  },
  kiosk(t) {
    const { both, wide, high, deep, base, screen, top } = kioskOf(t.item)
    const low = top - screen.tall - screen.drop // where the screen's frame ends
    const box = high * 0.166
    const foot = low - box
    // A foot, a slim post, the box, and the screen in its black frame.
    t.box(0.3, 0.014, both ? 0.42 : 0.34, BLACK, 0, base + 0.007, 0, 0.004)
    t.box(0.135, foot - base, 0.07, BLACK, 0, (base + foot) / 2, 0, 0.004)
    t.box(wide, box, deep * 0.9, GREY, 0, low - box / 2, 0, 0.045)
    t.box(wide, top + screen.drop - low, deep, BLACK, 0, (top + screen.drop + low) / 2, 0, 0.006)
    for (const way of both ? [1, -1] : [1]) {
      const z = way * deep * 0.45
      t.box(wide - 0.03, box - 0.035, 0.012, BLACK, 0, low - box / 2, z, 0)
      // On the box the card machine, to the right, and the scanner's red light; in the post the receipt printer.
      t.box(0.085, 0.17, 0.035, ['satin', 0x3a3a42], way * wide * 0.29, low - box * 0.48, z + way * 0.022).rotation.x = way * -0.12
      t.box(0.06, 0.035, 0.01, ['gloss', 0x6f7680], way * wide * 0.29, low - box * 0.3, z + way * 0.044, 0)
      t.box(0.028, 0.012, 0.008, ['glow', 0xd8322a], 0, low - box * 0.84, z + way * 0.006, 0)
      t.glow(0, low - box * 0.84, z + way * 0.02, 0.16, 0xff3a2a, 0.5)
      t.box(0.125, 0.15, 0.03, ['satin', 0x2c2c33], 0, foot - 0.08, way * 0.045, 0.004)
      t.box(0.1, 0.008, 0.01, GREY, 0, foot - 0.045, way * 0.061, 0)
    }
  },
  menuScreens(t) {
    const n = Math.min(t.o.count || 3, 20)
    for (let i = 0; i < n; i += 1) t.frame(t.W / n - 0.01, t.H, -t.W / 2 + (i + 0.5) * t.W / n, (t.z1 + t.z2) / 2)
  },
  statusScreen(t) { t.frame(t.W, t.H, 0, (t.z1 + t.z2) / 2) },
  screen(t) {
    t.frame(t.W, t.H, 0, (t.z1 + t.z2) / 2)
    if (t.D <= 0.12) t.box(0.05, 0.24, 0.04, METAL, 0, t.z1 - 0.1, -t.D / 2, 0)
  },
  cabinet(t) { t.bench(Math.max(1, Math.round(t.W / 0.6)), 1, t.look('front', ['darkWood'], 'painted'), t.look('top', ['marble'], 'satin')) },
  drawerBench(t) { t.bench(Math.max(1, Math.round(t.W / 0.7)), 2) },
  sauceTable(t) {
    t.bench(Math.max(2, Math.round(t.W / 0.55)), 1)
    t.pans(t.W - 0.1, t.z2 + 0.01, -t.D / 2 + 0.2, Math.max(2, Math.floor(t.W / 0.3)))
    for (let x = -t.W / 2 + 0.4; x < t.W / 2 - 0.2; x += 0.7) if (!t.worked || Math.abs(x) > 0.68) t.can(0.13, 0.1, 0.07, STEEL, x, t.z2 + 0.035, 0.14)
  },
  fryer(t) {
    t.bench(Math.max(1, Math.round(t.W / 0.45)), 1)
    t.box(t.W, 0.36, 0.05, STEEL, 0, t.z2 + 0.18, -t.D / 2 + 0.03)
    const n = Math.max(1, Math.round(t.W / 0.45))
    const w = t.W / n
    for (let i = 0; i < n; i += 1) {
      const x = -t.W / 2 + (i + 0.5) * w
      t.box(w - 0.07, 0.012, t.D * 0.62, METAL, x, t.z2 + 0.004, 0.02, 0)
      t.box(w - 0.11, 0.008, t.D * 0.56, ['gloss', C.oil], x, t.z2 + 0.012, 0.02, 0)
      // One basket is down in the oil, the next hangs draining.
      const [bw, bd, up] = [w - 0.17, t.D * 0.36, i % 2 ? 0.075 : 0]
      const [y, z] = [t.z2 + 0.012 + up, i % 2 ? -t.D * 0.12 : 0]
      const wire = ['wire', 0xb4b8bd]
      t.tool('basket', [x, y + 0.132, z + bd / 2 + 0.2], () => {
        for (const s of [-1, 1]) {
          t.box(bw, 0.1, 0.002, wire, x, y + 0.05, z + s * bd / 2, 0)
          t.box(0.002, 0.1, bd, wire, x + s * bw / 2, y + 0.05, z, 0)
          t.pipe([[x - bw / 2, y + 0.1, z + s * bd / 2], [x + bw / 2, y + 0.1, z + s * bd / 2]], 0.004, METAL, 2)
          t.pipe([[x + s * bw / 2, y + 0.1, z - bd / 2], [x + s * bw / 2, y + 0.1, z + bd / 2]], 0.004, METAL, 2)
        }
        t.box(bw, 0.002, bd, wire, x, y + 0.004, z, 0)
        for (let k = 0; k < 34; k += 1) {
          const m = t.box(0.011, 0.011, 0.055 + luck(k, 9) * 0.025, ['food', k % 5 ? C.fries : 0xd1892c], x + (luck(k, i) - 0.5) * (bw - 0.05), y + 0.02 + luck(k, i + 3) * 0.045, z + (luck(k, i + 5) - 0.5) * (bd - 0.06), 0)
          m.rotation.set((luck(k, 12) - 0.5) * 0.8, luck(k, i + 7) * 3, 0)
        }
        t.pipe([[x, y + 0.095, z + bd / 2], [x, y + 0.115, z + bd / 2 + 0.05], [x, y + 0.13, z + bd / 2 + 0.23]], 0.008, METAL)
        t.pipe([[x, y + 0.125, z + bd / 2 + 0.15], [x, y + 0.132, z + bd / 2 + 0.25]], 0.013, BLACK, 4)
      })
      if (!up) for (let k = 0; k < 18; k += 1) t.ball(0.004 + luck(k, i) * 0.006, ['gloss', 0xf3cf7a], x + (luck(k, i + 21) - 0.5) * (w - 0.14), t.z2 + 0.017, (luck(k, i + 25) - 0.5) * t.D * 0.5)
      t.box(0.03, 0.03, 0.02, glow(0xff5a2a), x, t.z2 - 0.09, t.D / 2, 0)
      t.glow(x, t.z2 - 0.09, t.D / 2 + 0.03, 0.16, 0xff5a2a, 0.5)
      // The oil boils round what is in it.
      t.air('bubble', x, t.z2 + 0.021, 0.02, { n: up ? 10 : 44, over: [w - 0.13, t.D * 0.52], high: 0.05, size: 0.026, pace: 1.5, colour: 0xffe6a4, power: 0.75 })
      t.steam(x, t.z2 + 0.03, 0, w * 0.34, 0.75, up ? 0.14 : 0.36, 10)
    }
  },
  hood(t) {
    const [d, h] = [t.D / 2, t.H]
    const side = new THREE.Shape([[-d, 0], [d, 0], [d, h * 0.3], [-d * 0.1, h], [-d, h]].map(p => new THREE.Vector2(...p)))
    const g = new THREE.ExtrudeGeometry(side, { depth: t.W, bevelEnabled: false })
    g.translate(0, 0, -t.W / 2)
    g.rotateY(-Math.PI / 2)
    t.mesh(g, ...STEEL, 0, t.z1, 0)
    const n = Math.max(1, Math.round(t.W / 0.8))
    for (let i = 0; i < n; i += 1) {
      const x = -t.W / 2 + (i + 0.5) * t.W / n
      t.box(0.3, 0.015, 0.1, glow(0xffdca8), x, t.z1 - 0.004, 0.05, 0)
      t.glow(x, t.z1 - 0.03, 0.05, 0.6, 0xffc98a, 0.4)
      t.beam(x, t.z1 - 0.01, 0.05, 0.1, 0.42, 1.05, 0xffd29a, 0.16)
    }
    t.light(0, t.z1 - 0.2, 0.1, 0xffc98a, 5, 3.4)
  },
  fryBin(t) {
    t.bench(1, 1)
    t.box(t.W - 0.05, 0.03, t.D - 0.1, METAL, 0, t.z2 + 0.01, 0, 0)
    t.fries(t.W - 0.14, t.D - 0.22, t.z2 + 0.03, 120)
    t.box(0.04, 0.55, 0.04, METAL, 0, t.z2 + 0.27, -t.D / 2 + 0.04, 0)
    t.box(t.W * 0.9, 0.04, 0.12, STEEL, 0, t.z2 + 0.55, -t.D / 2 + 0.1)
    t.box(t.W * 0.8, 0.01, 0.08, glow(0xffa95a), 0, t.z2 + 0.527, -t.D / 2 + 0.1, 0)
    for (const x of [-0.25, 0.25]) t.glow(x * t.W, t.z2 + 0.51, -t.D / 2 + 0.12, 0.5, 0xffa04a, 0.36)
    t.beam(0, t.z2 + 0.52, -t.D / 2 + 0.1, 0.12, t.W * 0.36, 0.5, 0xffa95a, 0.3)
    t.steam(0, t.z2 + 0.06, 0, t.W * 0.26, 0.4, 0.13, 8)
  },
  heatedShelf(t) {
    for (const y of [t.z1 + t.H * 0.5, t.z2]) t.box(t.W, 0.035, t.D, STEEL, 0, y, 0)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.025, t.H, 0.025, METAL, x * (t.W / 2 - 0.03), (t.z1 + t.z2) / 2, z * (t.D / 2 - 0.03), 0)
    t.box(t.W - 0.12, 0.018, 0.05, glow(0xff8a3a), 0, t.z2 - 0.026, 0, 0)
    const lit = Math.max(1, Math.round(t.W / 0.35))
    for (let i = 0; i < lit; i += 1) t.glow(-t.W / 2 + (i + 0.5) * t.W / lit, t.z2 - 0.05, 0, 0.55, 0xff8a3a, 0.3)
    for (let x = -t.W / 2 + 0.25; x < t.W / 2 - 0.15; x += 0.38) {
      t.box(0.17, 0.2, 0.12, ['card', C.card], x, t.z1 + t.H * 0.5 + 0.118, 0, 0.004)
      if (luck(x, 3) > 0.4) t.box(0.2, 0.07, 0.16, WHITE, x, t.z1 + 0.036, 0.01)
    }
    t.light(0, t.z1 + t.H * 0.75, 0.2, 0xff9a4a, 1.4, 2.4)
  },
  fridge(t) {
    t.box(t.W, t.H, t.D, STEEL, 0, (t.z1 + t.z2) / 2, 0, 0.02)
    const n = t.W > 1 ? 2 : 1
    t.fronts(t.W - 0.02, t.z1 + 0.1, t.H - 0.3, t.D / 2, n, 1, STEEL)
    t.box(0.18, 0.06, 0.01, glow(0x6ad08f), 0, t.z2 - 0.1, t.D / 2 + 0.004, 0)
    t.glow(0, t.z2 - 0.1, t.D / 2 + 0.02, 0.3, 0x6ad08f, 0.26)
  },
  bottleFridge(t) {
    const mid = (t.z1 + t.z2) / 2
    t.box(t.W, t.H, 0.04, BLACK, 0, mid, -t.D / 2 + 0.02, 0)
    for (const x of [-1, 1]) t.box(0.04, t.H, t.D, BLACK, x * (t.W / 2 - 0.02), mid, 0, 0)
    t.box(t.W, 0.22, t.D, ['painted', t.accent], 0, t.z2 - 0.11, 0)
    t.box(t.W, 0.18, t.D, BLACK, 0, t.z1 + 0.09, 0, 0)
    const shelves = Math.max(1, Math.floor((t.H - 0.5) / 0.34))
    for (let i = 0; i < shelves; i += 1) {
      const y = t.z1 + 0.2 + i * 0.34
      t.box(t.W - 0.08, 0.015, t.D - 0.1, STEEL, 0, y, 0, 0)
      for (const z of [t.D / 2 - 0.12, 0]) t.bottles(t.W - 0.1, y + 0.008, z, Math.max(2, Math.round((t.W - 0.1) / 0.09)))
    }
    t.box(t.W - 0.1, 0.025, 0.025, glow(0xe4f1ff), 0, t.z2 - 0.24, t.D / 2 - 0.05, 0)
    const lit = Math.max(1, Math.round(t.W / 0.4))
    for (let i = 0; i < lit; i += 1) t.glow(-t.W / 2 + (i + 0.5) * t.W / lit, t.z2 - 0.28, t.D / 2, 0.75, 0xbfe0ff, 0.3)
    t.box(t.W - 0.08, t.H - 0.42, 0.012, ['glass', 0xffffff], 0, mid - 0.02, t.D / 2, 0)
  },
  drinksMachine(t) {
    const mid = (t.z1 + t.z2) / 2
    t.box(t.W, t.H, t.D * 0.6, BLACK, 0, mid, -t.D * 0.18, 0.03)
    t.box(t.W, 0.03, t.D, STEEL, 0, t.z1 + 0.015, 0)
    t.box(t.W - 0.08, t.H * 0.34, 0.01, ['painted', t.accent], 0, t.z2 - t.H * 0.24, t.D * 0.125, 0)
    for (let i = 0; i < 4; i += 1) t.can(0.012, 0.012, 0.07, STEEL, (i - 1.5) * t.W / 5, t.z1 + t.H * 0.45, t.D * 0.15, 8)
  },
  shakeMachine(t) {
    const mid = (t.z1 + t.z2) / 2
    t.box(t.W, t.H, t.D * 0.8, WHITE, 0, mid, -t.D * 0.1, 0.03)
    t.box(t.W * 0.7, t.H * 0.35, 0.01, ['satin', 0xe889a6], 0, t.z2 - t.H * 0.28, t.D * 0.305, 0)
    t.box(t.W, 0.03, t.D, STEEL, 0, t.z1 + 0.05, 0)
    t.can(0.03, 0.02, 0.12, STEEL, 0, mid, t.D * 0.34, 10)
  },
  drinksTower(t) {
    t.box(t.W, t.H * 0.3, t.D * 0.6, STEEL, 0, t.z2 - t.H * 0.15, 0)
    for (const x of [-1, 1]) t.box(0.05, t.H, 0.05, STEEL, x * (t.W / 2 - 0.05), (t.z1 + t.z2) / 2, 0)
    for (let i = 0; i < 4; i += 1) t.box(0.02, 0.09, 0.03, ['satin', BOTTLES[i]], (i - 1.5) * t.W / 5, t.z2 - t.H * 0.2, t.D * 0.33, 0)
  },
  cashMachine(t) {
    t.box(t.W, t.H, t.D, METAL, 0, (t.z1 + t.z2) / 2, 0, 0.02)
    t.box(t.W * 0.6, t.H * 0.14, 0.01, glow(0x5fb883), 0, t.z2 - t.H * 0.2, t.D / 2 + 0.004, 0)
  },
  doubleShelf(t) {
    for (const y of [t.z1 + 0.02, t.z2 - 0.02]) t.box(t.W, 0.035, t.D, STEEL, 0, y, 0)
    for (const x of [-1, 1]) t.box(0.025, t.H, 0.025, METAL, x * (t.W / 2 - 0.03), (t.z1 + t.z2) / 2, -t.D / 2 + 0.03, 0)
    if (t.H > 0.2) for (let x = -t.W / 2 + 0.2; x < t.W / 2 - 0.1; x += 0.34) t.box(0.24, Math.min(0.18, t.H - 0.1), t.D * 0.6, luck(x, 1) > 0.5 ? ['card', C.card] : WHITE, x, t.z1 + 0.04 + Math.min(0.18, t.H - 0.1) / 2, 0)
  },
  wallShelf(t) { t.box(t.W, t.H, t.D, STEEL, 0, (t.z1 + t.z2) / 2, 0) },
  rack(t) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.03, t.H, 0.03, METAL, x * (t.W / 2 - 0.02), (t.z1 + t.z2) / 2, z * (t.D / 2 - 0.02), 0)
    const n = Math.max(2, Math.round(t.H / 0.5))
    for (let i = 0; i < n; i += 1) {
      const y = t.z1 + 0.15 + i * (t.H - 0.2) / (n - 1)
      t.box(t.W, 0.025, t.D, METAL, 0, y, 0, 0)
      if (i < n - 1) for (let x = -t.W / 2 + 0.22; x < t.W / 2 - 0.12; x += 0.38) t.box(0.3, 0.24, t.D - 0.12, luck(x, i) > 0.4 ? ['card', C.card] : ['satin', 0xa8c6d1], x, y + 0.135, 0)
    }
  },
  drawerWarmer(t) { t.bench(1, Math.max(2, Math.round(t.H / 0.2)), ['steel', 0xaab4bc]) },
  roundWarmer(t) {
    t.can(t.W / 2, t.W / 2, t.H, STEEL, 0, (t.z1 + t.z2) / 2, 0, 28)
    t.can(t.W / 2 - 0.03, t.W / 2 - 0.03, 0.01, ['gloss', C.brown], 0, t.z2 + 0.004, 0, 28)
    t.steam(0, t.z2 + 0.02, 0, t.W * 0.3, 0.45, 0.2, 8)
  },
  sinkTable(t) {
    t.bench(Math.max(1, Math.round(t.W / 0.55)), 1)
    const n = t.o.bowls?.length || Math.max(1, Math.round(t.W / 1.2))
    for (let i = 0; i < n; i += 1) {
      const x = -t.W / 2 + (i + 0.5) * t.W / n
      const w = Math.min(0.55, t.W / n - 0.1)
      t.box(w, 0.01, t.D * 0.6, METAL, x, t.z2 + 0.004, 0.03, 0)
      t.box(w - 0.06, 0.008, t.D * 0.6 - 0.06, ['steel', 0x50565c], x, t.z2 + 0.008, 0.03, 0)
      t.can(0.03, 0.03, 0.003, DARK, x, t.z2 + 0.013, 0.03, 16)
      t.can(0.014, 0.014, 0.32, STEEL, x, t.z2 + 0.16, -t.D / 2 + 0.07, 8)
      t.box(0.025, 0.025, 0.2, STEEL, x, t.z2 + 0.32, -t.D / 2 + 0.16, 0)
    }
  },
  handBasin(t) {
    t.box(t.W, t.H, t.D, WHITE, 0, (t.z1 + t.z2) / 2, 0, 0.03)
    t.box(t.W - 0.1, 0.008, t.D - 0.12, METAL, 0, t.z2 + 0.003, 0.02, 0)
    t.can(0.012, 0.012, 0.16, STEEL, 0, t.z2 + 0.08, -t.D / 2 + 0.05, 8)
  },
  dishwasher(t) {
    t.box(t.W, t.H, t.D, STEEL, 0, (t.z1 + t.z2) / 2, 0, 0.02)
    t.box(t.W - 0.1, t.H * 0.6, 0.02, METAL, 0, t.z1 + t.H * 0.42, t.D / 2 + 0.005)
    t.box(0.16, 0.05, 0.01, glow(0x6ad08f), 0, t.z2 - 0.08, t.D / 2 + 0.004, 0)
  },
  roundBin(t) {
    const r = Math.min(t.W, t.D) / 2
    t.can(r, r * 0.86, t.H - 0.05, METAL, 0, (t.z1 + t.z2) / 2 - 0.025, 0, 24)
    t.can(r, r, 0.05, BLACK, 0, t.z2 - 0.025, 0, 24)
  },
  pedalBin(t) {
    t.box(t.W, t.H - 0.06, t.D, METAL, 0, t.z1 + (t.H - 0.06) / 2, 0, 0.03)
    t.box(t.W + 0.01, 0.06, t.D + 0.01, BLACK, 0, t.z2 - 0.03, 0, 0.02)
  },
  roundTable(t) {
    const base = t.look('base', BLACK)
    t.can(t.W * 0.3, t.W * 0.32, 0.03, base, 0, t.z1 + 0.015, 0, 24)
    t.can(0.035, 0.035, t.H - 0.04, base, 0, (t.z1 + t.z2) / 2 - 0.02, 0, 12)
    t.can(t.W / 2, t.W / 2 - 0.01, 0.04, t.look('top', ['wood'], 'painted'), 0, t.z2 - 0.02, 0, 40)
    t.can(0.032, 0.032, 0.08, glow(0xffb766), 0, t.z2 + 0.04, 0, 12)
    t.glow(0, t.z2 + 0.06, 0, 0.62, 0xffa552, 0.42, 1)
    t.seats()
  },
  slatStool(t) {
    t.can(t.W / 2, t.W / 2 - 0.02, 0.06, t.look('seat', ['wood'], 'painted'), 0, t.z2 - 0.03, 0, 24)
    for (let i = 0; i < 4; i += 1) t.can(0.015, 0.015, t.H - 0.05, t.look('frame', ['darkWood'], 'satin'), Math.cos(i * 1.571 + 0.8) * t.W * 0.34, (t.z1 + t.z2) / 2 - 0.025, Math.sin(i * 1.571 + 0.8) * t.W * 0.34, 8)
  },
  ringBench(t) {
    t.can(t.W / 2, t.W / 2, t.H - 0.08, t.look('base', ['painted', t.accent]), 0, (t.z1 + t.z2) / 2 - 0.04, 0, 40)
    t.can(t.W / 2 + 0.01, t.W / 2 + 0.01, 0.08, t.look('seat', ['satin', t.accent]), 0, t.z2 - 0.04, 0, 40)
    if (t.W > 1.3) t.can(t.W / 2 - 0.5, t.W / 2 - 0.5, 0.06, ['matte', 0x3a2a20], 0, t.z2 + 0.01, 0, 32)
  },
  paintedColumn(t) {
    t.box(t.W, t.H, t.D, ['matte', 0xd9c7a6], 0, (t.z1 + t.z2) / 2, 0)
    t.box(t.W + 0.03, Math.min(1.1, t.H / 2), t.D + 0.03, ['painted', t.accent], 0, t.z1 + Math.min(1.1, t.H / 2) / 2, 0)
  },
  plainColumn(t) { t.box(t.W, t.H, t.D, t.look('all', ['matte', 0xd9c7a6]), 0, (t.z1 + t.z2) / 2, 0) },
  liftWall(t) {
    t.box(t.W, t.H, t.D, METAL, 0, (t.z1 + t.z2) / 2, 0)
    for (const x of [-1, 1]) t.box(t.W / 2 - 0.2, Math.min(1.1, t.H * 0.6), 0.02, STEEL, x * t.W / 4, t.z1 + t.H * 0.45, t.D / 2 + 0.005)
  },
  plainDoor(t) {
    t.box(t.W, t.H, t.D, ['satin', 0x9fabb4], 0, (t.z1 + t.z2) / 2, 0)
    t.box(0.03, 0.14, 0.05, BLACK, t.W / 2 - 0.1, t.z1 + 1.02, t.D / 2 + 0.02, 0)
  },
  wallSign(t) { t.box(t.W, t.H, t.D, t.look('all', ['satin', 0xf0e4c8]), 0, (t.z1 + t.z2) / 2, 0) },
  accentPanel(t) { t.box(t.W, t.H, t.D, t.look('all', ['painted', t.accent]), 0, (t.z1 + t.z2) / 2, 0) },
  plant(t) {
    const r = Math.min(t.W, t.D) / 2
    const pot = Math.min(0.4, t.H * 0.38)
    t.can(r, r * 0.74, pot, t.look('pot', ['matte', C.terracotta]), 0, t.z1 + pot / 2, 0, 20)
    t.can(r * 0.9, r * 0.9, 0.01, ['matte', 0x2e2018], 0, t.z1 + pot - 0.01, 0, 20)
    const blade = new THREE.Shape()
    const long = t.H - pot
    blade.moveTo(0, 0)
    blade.quadraticCurveTo(long * 0.13, long * 0.4, 0, long)
    blade.quadraticCurveTo(-long * 0.13, long * 0.4, 0, 0)
    for (let i = 0; i < 26; i += 1) {
      const g = new THREE.ShapeGeometry(blade, 5)
      g.rotateX(0.12 + luck(i, 1) * 0.95)
      g.rotateY(luck(i, 2) * Math.PI * 2)
      t.mesh(g, 'leaf', [C.leaf, 0x568a45, 0x3a6634][i % 3], 0, t.z1 + pot - 0.02 + luck(i, 3) * 0.08, 0)
    }
  },
}
Object.assign(KINDS, COOKING, CLIMBING)
KINDS.sinkBench = KINDS.sinkTable
/** A few steps up to a door, with a rail along one side: `run` is how far they come forward (mm), the rest is the landing. */
KINDS.backSteps = t => {
  const [n, run, front] = [t.o.steps || 6, (t.o.run || 1050) / 1000, t.D / 2]
  const deep = run / (n - 1)
  for (let i = 0; i < n; i += 1) {
    const [h, near] = [t.H * (i + 1) / n, front - i * deep]
    const far = i === n - 1 ? -t.D / 2 : near - deep
    t.box(t.W, h, near - far, ['matte', 0x8b8f8e], 0, t.z1 + h / 2, (near + far) / 2, 0)
    t.box(t.W, 0.006, 0.04, BLACK, 0, t.z1 + h, near - 0.02, 0)
  }
  const rail = [[0.95, front - 0.05], [t.H + 0.95, front - run], [t.H + 0.95, front - run - 0.5]].map(([y, z]) => [t.W / 2 - 0.06, t.z1 + y, z])
  t.pipe(rail, 0.02, METAL)
  for (const [x, y, z] of rail) t.pipe([[x, y - 0.95, z], [x, y, z]], 0.012, METAL)
}
KINDS.slidingDoors = t => {
  const mid = (t.z1 + t.z2) / 2
  const n = Math.max(2, Math.round(t.W / 1))
  t.box(t.W, 0.14, t.D, METAL, 0, t.z2 - 0.07, 0, 0)
  for (let i = 0; i < n; i += 1) {
    const [w, x, z] = [t.W / n, -t.W / 2 + (i + 0.5) * t.W / n, (i % 2 ? 1 : -1) * t.D * 0.2]
    t.box(w - 0.05, t.H - 0.16, 0.012, ['glass', 0xc4dbe4], x, mid - 0.06, z, 0)
    for (const s of [-1, 1]) t.box(0.035, t.H - 0.14, 0.03, METAL, x + s * (w / 2 - 0.018), mid - 0.07, z, 0)
  }
}
KINDS.videoWall = t => {
  for (const x of [-1, 1]) for (const y of [-1, 1]) t.box(t.W / 2 - 0.012, t.H / 2 - 0.012, t.D, ['gloss', 0x15161c], x * t.W / 4, (t.z1 + t.z2) / 2 + y * t.H / 4, 0, 0.004)
}
KINDS.insectKiller = t => {
  t.box(t.W, t.H, t.D, WHITE, 0, (t.z1 + t.z2) / 2, 0)
  t.box(t.W - 0.06, t.H * 0.4, 0.01, glow(0x8f9cf0), 0, (t.z1 + t.z2) / 2, t.D / 2, 0)
  t.glow(0, (t.z1 + t.z2) / 2, t.D / 2 + 0.03, 0.8, 0x7f8cff, 0.4)
}
KINDS.electricCupboard = t => {
  t.box(t.W, t.H, Math.max(t.D, 0.03), ['satin', 0xc2c5c6], 0, (t.z1 + t.z2) / 2, 0, 0)
  for (const x of [-1, 1]) t.box(0.02, 0.14, 0.03, BLACK, x * 0.06, (t.z1 + t.z2) / 2, t.D / 2 + 0.02, 0)
}
// Open stairs, as far up as the room is drawn (options.flights, checkPlan()).
KINDS.staircase = t => {
  const at = mm => mm / 1000 - t.W / 2
  const flights = t.o.flights || [{ from: 0, to: t.W * 1000, steps: 14, up: [t.z1 * 1000, t.z2 * 1000] }]
  let last = null
  for (const f of flights) {
    const [x1, x2, y1, y2] = [at(f.from), at(f.to), f.up[0] / 1000, f.up[1] / 1000]
    if (last && x1 - last[0] > 0.05 && last[1] < t.z2) t.box(x1 - last[0] + 0.1, 0.06, t.D, ['darkWood'], (x1 + last[0]) / 2, last[1] - 0.03, 0, 0)
    const [run, rise] = [(x2 - x1) / f.steps, (y2 - y1) / f.steps]
    const n = Math.min(f.steps, Math.floor((t.z2 - y1) / rise))
    for (let i = 0; i < n; i += 1) t.box(run + 0.03, 0.05, t.D - 0.08, ['darkWood'], x1 + (i + 0.5) * run, y1 + (i + 1) * rise - 0.025, 0, 0)
    if (n > 0) {
      const [w, h] = [n * run, n * rise]
      for (const z of [-1, 1]) {
        for (const [thick, up, look] of [[0.2, 0, METAL], [0.04, 0.95, BLACK]]) {
          const b = t.box(Math.hypot(w, h), thick, 0.035, look, x1 + w / 2, y1 + h / 2 + up, z * (t.D / 2 - 0.02), 0)
          b.rotation.z = Math.atan2(h, w)
        }
        for (let i = 0; i <= n; i += 3) t.box(0.025, 0.95, 0.025, BLACK, x1 + i * run, y1 + i * rise + 0.475, z * (t.D / 2 - 0.02), 0)
      }
    }
    last = [x2, y2]
  }
}
KINDS.lightRing = t => {
  const ring = (r, thick, look) => { const g = new THREE.TorusGeometry(r, thick, 8, 72); g.rotateX(Math.PI / 2); t.mesh(g, ...look, 0, t.z1 + 0.06, 0) }
  ring(t.W / 2, 0.04, glow(0xffe2b0))
  t.air('glow', 0, t.z1 + 0.05, 0, { n: Math.round(t.W * 9), ring: t.W / 2, size: 0.6, colour: 0xffc987, power: 0.16 })
  t.beam(0, t.z1 + 0.04, 0, t.W / 2, t.W * 0.72, Math.min(1.9, t.z1), 0xffd9a0, 0.1)
  t.pool(0, 0, t.W * 1.1, 0xffcf92, 0.07)
  for (let i = 0; i < 6; i += 1) t.can(0.006, 0.006, t.H, BLACK, Math.cos(i * 1.047) * t.W / 2, (t.z1 + t.z2) / 2 + 0.05, Math.sin(i * 1.047) * t.W / 2, 6)
}
KINDS.mat = (t, { flat }) => flat('rubber', 0x4a4b55, Math.max(0.012, t.z2))
KINDS.drain = (t, { flat }) => { flat('grate', 0x8d969d, Math.max(0.012, t.z2)) }
KINDS.windowBench = (t, { flat }) => { flat(...t.look('base', ['darkWood', undefined], 'painted'), t.z2 - 0.09, t.z1); flat(...t.look('seat', ['wood', undefined], 'painted'), t.z2, t.z2 - 0.09, 0.012) }
KINDS.counter = (t, { flat, panels }) => {
  const front = t.look('front', ['painted', t.accent])
  flat(...front, t.z2 - 0.05, t.z1)
  panels(front)
  flat(...t.look('top', ['marble', undefined], 'satin'), t.z2, t.z2 - 0.05, 0.03)
}
Object.assign(KINDS, FURNITURE, LAMPS, BAR, SIGNS, HOT, BACK, DOORS, WASHROOM, DECOR, { made, model(t) { t.model('own:' + t.o.model.id) } })
const box = t => t.box(t.W, t.H, t.D, STEEL, 0, (t.z1 + t.z2) / 2, 0)

export const builderOf = kind => (Object.hasOwn(KINDS, kind) ? KINDS[kind] : isModel(kind) ? t => t.model(kind) : box)
