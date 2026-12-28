// What hangs in the air of the live restaurant's picture (docs/RESTAURANT_SCENE.md,
// How it is drawn): steam, flames, sparks, bubbles in the oil, dust in the
// light, and the glow round lamps and screens that are on.
//
// All of it is two things to draw, whatever a kitchen has in it: `bits`, one
// small square repeated, each turned to the camera and moved by the graphics
// chip from the time alone, and `spill`, soft light on flat shapes that stay
// where they are. Nothing is worked out here from one frame to the next, so a
// picture that stands still shows them standing still.

import * as THREE from 'three'
import { luck } from './palette.js'

const SORTS = { steam: 0, flame: 1, spark: 2, bubble: 3, dust: 4, glow: 5 }
const [SCREEN, CONE, POOL] = [0, 1, 2]
const MOTES = 90 // specks of dust in the whole room
const LONGEST = 3600 // seconds before the time starts again: the chip counts it in few digits

/** Two puffs of steam side by side: soft lumps, thin at the edges. */
function puffs() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')
  for (const n of [0, 1]) for (let i = 0; i < 26; i += 1) {
    const [a, out] = [luck(i, n + 1) * 6.283, Math.sqrt(luck(i, n + 5)) * 34]
    const r = 12 + luck(i, n + 9) * 22
    const [x, y] = [64 + n * 128 + Math.cos(a) * out, 64 + Math.sin(a) * out]
    const fade = g.createRadialGradient(x, y, 0, x, y, Math.min(r, 62 - out))
    fade.addColorStop(0, `rgba(255,255,255,${0.16 + luck(i, n + 13) * 0.2})`)
    fade.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = fade
    g.fillRect(n * 128, 0, 128, 128)
  }
  return new THREE.CanvasTexture(c)
}

const BITS = `
  attribute vec4 at, how, tone; // where and what sort; how high, how large, its own number, its pace; colour and strength
  uniform float now, thin; uniform vec2 full, ends; uniform highp sampler2D deep;
  varying vec2 spot; varying vec4 ink; varying float sort, cell, z;
  void main() {
    sort = at.w;
    float high = how.x, size = how.y, own = how.z;
    float t = fract(now * how.w + own), round = floor(now * how.w + own);
    vec3 p = (modelMatrix * vec4(at.xyz, 1.)).xyz;
    float a = tone.a, turn = 0.;
    vec2 q = position.xy;
    cell = step(.5, fract(own * 7.3));
    if (sort < .5) {
      p += vec3(sin(now * .43 + own * 41. + t * 2.6), 0., cos(now * .37 + own * 23. + t * 2.1)) * t * high * .13;
      p.y += high * (1. - pow(1. - t, 1.5));
      size *= mix(.4, 1.3, t);
      a *= smoothstep(0., .16, t) * pow(1. - t, 1.3);
      turn = own * 6.283 + t * (cell - .5) * 2.6;
    } else if (sort < 1.5) {
      // It leaps, leans and gets narrower as it goes out.
      p.y += high * t * .75;
      p.xz += vec2(sin(now * 9. + own * 50.), cos(now * 7.7 + own * 31.)) * high * .1 * t;
      q *= vec2(mix(1.1, .5, t), mix(2.1, 1.5, t));
      q.y += .3;
      cell = own * 9. + now * 1.3;
      size *= .75 + .4 * fract(sin(round * 12.9 + own * 78.) * 437.5);
      a *= smoothstep(0., .1, t) * (1. - t * t);
    } else if (sort < 2.5) {
      float w = fract(sin(round * 3.7 + own * 91.) * 517.3) * 6.283;
      p += vec3(cos(w) * .22, 1.25 * t - .75 * t * t, sin(w) * .22) * high * vec3(t, 1., t);
      a *= step(.55, fract(sin(round * 7.1 + own * 17.) * 913.1)) * (1. - t);
    } else if (sort < 3.5) {
      p.xz += (fract(sin(vec2(round * 5.3, round * 8.1) + own * 60.) * 311.7) - .5) * high;
      size *= smoothstep(0., .5, t);
      a *= step(t, .86);
    } else if (sort < 4.5) {
      p += vec3(sin(now * .11 + own * 61.), sin(now * .083 + own * 17.), cos(now * .097 + own * 37.)) * high;
      a *= .35 + .65 * pow(.5 + .5 * sin(now * .7 + own * 97.), 2.);
    } else if (how.w > 0.) a *= .82 + .1 * sin(now * 11. + own * 9.) + .08 * sin(now * 17.3 + own * 5.);
    vec4 eye = viewMatrix * vec4(p, 1.);
    float c = cos(turn), s = sin(turn);
    q = vec2(q.x * c - q.y * s, q.x * s + q.y * c) * size;
    if (sort > 2.5 && sort < 3.5) eye = viewMatrix * vec4(p + vec3(q.x, 0., -q.y), 1.);
    else if (sort > .5 && sort < 1.5) eye += viewMatrix * vec4(0., q.y, 0., 0.) + vec4(q.x, 0., 0., 0.);
    else {
      // A speck is never less than a spot of the picture, only fainter.
      float least = sort > 1.5 && sort < 4.5 ? 1.6 * -eye.z / (projectionMatrix[1][1] * full.y) : 0.;
      a *= min(1., size / max(least, .0001));
      eye.xy += q / size * max(size, least);
      if (sort > 4.5 && thin > .5) {
        // Round before its lamp, or the lamp would cut it in half; gone while something hides the lamp.
        vec4 mid = projectionMatrix * viewMatrix * vec4(p, 1.);
        vec2 on = mid.xy / mid.w * .5 + .5;
        float o = ends.x * ends.y / (ends.y - textureLod(deep, on, 0.).x * (ends.y - ends.x));
        a *= smoothstep(-.09, -.03, o + (viewMatrix * vec4(p, 1.)).z);
        eye.xyz *= 1. - min(.5, size * .5 / length(eye.xyz));
      }
    }
    if (sort > 3.5 && sort < 4.5) a *= smoothstep(15., 3., -eye.z) * smoothstep(.5, 1.6, -eye.z);
    if (sort < .5) a *= smoothstep(.2, 1.2, -eye.z); // no wall of white right before the camera
    vec3 hue = sort > .5 && sort < 1.5 ? mix(tone.rgb, vec3(1., .36, .08), smoothstep(.15, .85, t) * step(tone.b, tone.r)) : tone.rgb;
    ink = vec4(hue, a);
    spot = position.xy * 2.;
    z = -eye.z;
    gl_Position = a < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * eye;
  }`
const BITS_INK = `
  uniform sampler2D sheet; uniform highp sampler2D deep; uniform vec2 full, ends; uniform float thin;
  varying vec2 spot; varying vec4 ink; varying float sort, cell, z;
  void main() {
    float r = dot(spot, spot), d, light = 1.;
    if (sort < .5) {
      d = texture2D(sheet, vec2((spot.x * .5 + .5 + cell) * .5, spot.y * .5 + .5)).a;
      light = 0.;
      // It thins out where it meets something, or its square would show.
      if (thin > .5) {
        float o = ends.x * ends.y / (ends.y - texture2D(deep, gl_FragCoord.xy / full).x * (ends.y - ends.x));
        d *= clamp((o - z) / .22, 0., 1.);
      }
    } else if (sort < 1.5) {
      // A tongue: full near its foot, drawn out to a point that sways.
      float up = spot.y * .5 + .5, wide = .04 + .95 * sqrt(up) * pow(1. - up, 1.25);
      float off = (spot.x + sin(up * 5. - z * 3. + cell * 9.) * .16 * up) / wide;
      d = exp(-off * off * 1.7) * smoothstep(0., .22, up) * smoothstep(1., .6, up);
    } else if (sort > 2.5 && sort < 3.5) {
      d = smoothstep(1., .8, r) * (.35 + .65 * smoothstep(.35, .95, r) + smoothstep(.12, .0, dot(spot - vec2(-.35, .4), spot - vec2(-.35, .4))));
      light = .35;
    } else if (sort > 4.5) d = pow(max(0., 1. - sqrt(r)), 2.4) + .5 * smoothstep(.05, 0., r);
    else d = smoothstep(1., .1, r);
    if (d <= 0.) discard;
    gl_FragColor = vec4(ink.rgb * d * ink.a, d * ink.a * (1. - light));
  }`

const SPILL = `
  attribute vec4 tone; attribute vec4 half_; attribute vec2 spot; attribute float sort, power;
  varying vec4 ink; varying vec4 box; varying vec2 at; varying float what;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.);
    // Seen from its side or from behind, a screen throws no light at you; a cone fades at its edges.
    float facing = dot(normalize((viewMatrix * vec4(normal, 0.)).xyz), normalize(-eye.xyz));
    ink = vec4(tone.rgb, tone.a * power * (sort < .5 ? smoothstep(0., .45, facing) : sort < 1.5 ? facing * facing : 1.));
    box = half_; at = spot; what = sort;
    gl_Position = projectionMatrix * eye;
  }`
const SPILL_INK = `
  varying vec4 ink; varying vec4 box; varying vec2 at; varying float what;
  void main() {
    float d;
    if (what < .5) d = pow(max(0., 1. - length(max(abs(at) - box.xy, 0.)) / box.z), 2.);
    else if (what < 1.5) d = pow(1. - at.y, 1.6) * smoothstep(0., .06, at.y);
    else d = pow(max(0., 1. - dot(at, at)), 2.);
    gl_FragColor = vec4(ink.rgb * d * ink.a, 0.);
  }`

const over = { transparent: true, premultipliedAlpha: true, depthWrite: false }
const rgb = hex => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace).toArray()

/** What each thing in the room asks for (`t.air()`, kinds.js) as single bits: [at, how, tone]. */
function bitsOf(airs, [x1, y1, x2, y2], within) {
  const out = []
  const put = (sort, [x, y, z], [high, size, own, pace], colour, power) => out.push([[x, y, z, SORTS[sort]], [high, size, own, pace], [...rgb(colour), power]])
  airs.forEach((e, k) => {
    const n = e.n || 1
    for (let i = 0; i < n; i += 1) {
      const [own, a, far] = [luck(i, k), luck(i, k + 7) * 6.283, Math.sqrt(luck(i, k + 13))]
      const [x, y, z] = e.at.toArray()
      const to = e.across ? [(luck(i, k + 3) - 0.5), (luck(i, k + 5) - 0.5)] : null
      // In a ring, over an oblong (`across` and `along` are its sides), or anywhere in a round.
      const at = to ? [x + e.across.x * to[0] + e.along.x * to[1], y + e.along.y * to[1], z + e.across.z * to[0] + e.along.z * to[1]]
        : e.ring ? [x + Math.cos(i / n * 6.283) * e.ring, y, z + Math.sin(i / n * 6.283) * e.ring]
          : [x + Math.cos(a) * far * (e.wide || 0), y, z + Math.sin(a) * far * (e.wide || 0)]
      put(e.sort, at, [e.high || 0, e.size * (0.75 + luck(i, k + 17) * 0.5), e.sort === 'steam' ? (i + own * 0.6) / n : own, (e.pace || 0) * (0.85 + own * 0.3)], e.colour, e.power)
    }
  })
  for (let i = 0; i < MOTES; i += 1) {
    const [x, y] = [x1 + luck(i, 71) * (x2 - x1), y1 + luck(i, 73) * (y2 - y1)]
    if (within([x, y])) put('dust', [x, 0.6 + luck(i, 72) * 1.8, y], [0.4, 0.005 + luck(i, 75) * 0.005, luck(i, 74), 0], 0xffe6bd, 0.4)
  }
  return out
}

/** Flat shapes that light falls on or shines from: round the screens (`lit`: slotsOf()'s, each with how far its light goes, `margin`), and from the lamps. */
function spillOf(lit, lamps) {
  const [position, normal, tone, half, spot, sort, power, index, spans] = [[], [], [], [], [], [], [], [], new Map()]
  const point = (p, n, colour, strength, box, at, what, on) => { position.push(...p); normal.push(...n); tone.push(...rgb(colour), strength); half.push(...box); spot.push(...at); sort.push(what); power.push(on) }
  const flip = ([x, y, z]) => new THREE.Vector3(x, z, y)
  for (const { key, margin, ...slot } of lit) {
    const [o, u, v, n] = [slot.o, slot.u, slot.v, slot.n].map(flip)
    const [w, h] = [slot.wide, slot.tall]
    // A little behind the glass, so the frame stands before its own light.
    const mid = o.addScaledVector(u, 0.5).addScaledVector(v, 0.5).addScaledVector(n, -0.012)
    u.normalize()
    v.normalize()
    const first = sort.length
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const at = [i * (w / 2 + margin), j * (h / 2 + margin)]
      point(mid.clone().addScaledVector(u, at[0]).addScaledVector(v, at[1]).toArray(), n.toArray(), 0xd6e0f2, 0.2, [w / 2, h / 2, margin, 0], at, SCREEN, 0)
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3)
    if (!spans.has(key)) spans.set(key, [])
    spans.get(key).push(first)
  }
  for (const { at: { x, y, z }, r, wide, down, colour, strength, floor } of lamps) {
    const first = sort.length
    const ROUND = 20
    if (floor) {
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) point([x + i * wide, 0.02, z + j * wide], [0, 1, 0], colour, strength, [0, 0, 0, 0], [i, j], POOL, 1)
      index.push(first, first + 1, first + 2, first, first + 2, first + 3)
      continue
    }
    for (let i = 0; i <= ROUND; i += 1) {
      const [c, s] = [Math.cos(i / ROUND * 6.2832), Math.sin(i / ROUND * 6.2832)]
      point([x + c * r, y, z + s * r], [c, 0, s], colour, strength, [0, 0, 0, 0], [0, 0], CONE, 1)
      point([x + c * wide, y - down, z + s * wide], [c, 0, s], colour, strength, [0, 0, 0, 0], [0, 1], CONE, 1)
      if (i < ROUND) index.push(first + i * 2, first + i * 2 + 1, first + i * 2 + 2, first + i * 2 + 1, first + i * 2 + 3, first + i * 2 + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  for (const [name, list, by] of [['position', position, 3], ['normal', normal, 3], ['tone', tone, 4], ['half_', half, 4], ['spot', spot, 2], ['sort', sort, 1], ['power', power, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, by))
  g.setIndex(index)
  return { g, spans }
}

/**
 * The air of one room. `airs` and `lamps` are what its things asked for, in the
 * room's own place; `lit` its screens; `within` says whether a spot is in a room.
 */
export function makeAir({ airs, lamps, lit, box, within }) {
  const list = bitsOf(airs, box, within)
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  ;['at', 'how', 'tone'].forEach((name, k) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(b => b[k])), 4)))
  g.instanceCount = list.length
  const sheet = puffs()
  const uniforms = Object.fromEntries(Object.entries({ now: 0, full: new THREE.Vector2(1, 1), ends: new THREE.Vector2(0.1, 200), sheet, deep: null, thin: 0 }).map(([k, value]) => [k, { value }]))
  const bits = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: BITS, fragmentShader: BITS_INK, uniforms, ...over }))
  const flat = spillOf(lit, lamps)
  const spill = new THREE.Mesh(flat.g, new THREE.ShaderMaterial({ vertexShader: SPILL, fragmentShader: SPILL_INK, side: THREE.DoubleSide, ...over }))
  const group = new THREE.Group()
  group.add(spill, bits)
  for (const [i, m] of [spill, bits].entries()) { m.frustumCulled = false; m.renderOrder = 5 + i }
  return {
    group,
    /** Which screens are on: only those shine. */
    show(on) {
      const p = flat.g.attributes.power
      for (const [key, firsts] of flat.spans) for (const first of firsts) for (let i = 0; i < 4; i += 1) p.setX(first + i, on.has(key) ? 1 : 0)
      p.needsUpdate = true
    },
    /** `clock` in seconds; `lens` for how far off things are (lens.js). */
    at(clock, full, lens) {
      uniforms.now.value = clock % LONGEST
      uniforms.full.value.copy(full)
      uniforms.ends.value.copy(lens.ends)
      uniforms.deep.value = lens.deep
      uniforms.thin.value = lens.deep ? 1 : 0
    },
    dispose() { for (const m of [bits, spill]) { m.geometry.dispose(); m.material.dispose() } sheet.dispose() },
  }
}
