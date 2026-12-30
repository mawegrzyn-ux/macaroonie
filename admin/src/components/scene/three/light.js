// The light of the live restaurant's picture beside the sun and its three lamps
// (docs/RESTAURANT_SCENE.md, How it is drawn): what bounces about in the room,
// which a worker works out from the room as it is built (shared/scene/bounce.js),
// and the room as steel, glass and its floor give it back. Every material that
// takes light looks both up.

import * as THREE from 'three'
import { GLOW } from './shine.js'

const SIDE = 0.14 // metres: the cubes the room is counted in
const TALLEST = 3.6 // metres over a floor that are lit
const [LAMP, SCREEN] = [5, 1.2] // how much light a lamp and a screen give, for the colour they are drawn in
const BRIGHT = 2.4 // a lamp is drawn this much lighter than its colour: brighter than anything it lights
// From above, the lamps of a ceiling that isn't drawn; level, a dim street; from below, nothing to speak of.
const SKY = { level: [0.8, 0.77, 0.73], up: [1.45, 1.36, 1.25], under: [0.05, 0.05, 0.055] }
const KEPT = 6 // the light of so many rooms as they were is kept: another floor, a kiosk switched off and on
const COMES = 0.7 // seconds it takes to come up the first time

const LOOK = `
  uniform sampler2D mirror; uniform mat4 mirrorMatrix; uniform float mirrorOn, mirrorY; uniform vec3 roomAt, roomLow, roomHigh;
  uniform highp sampler3D bounceR, bounceG, bounceB; uniform vec3 bounceLow, bounceSize; uniform float bounceOn;
  vec3 bounced(vec3 at, vec3 n) {
    vec3 p = (at + n * .2 - bounceLow) / bounceSize;
    vec4 r = texture(bounceR, p), g = texture(bounceG, p), b = texture(bounceB, p);
    vec3 even = vec3(r.x, g.x, b.x);
    vec3 came = max(even + vec3(dot(r.yzw, n), dot(g.yzw, n), dot(b.yzw, n)), even * .12) * 1.1;
    // Dark corners are lifted, bright places stay as they are: a dining room is for looking at too.
    return came + vec3(1., .96, .91) * exp(-dot(came, vec3(.3, .59, .11)) / 1.6);
  }`
const USE = `
  if (bounceOn > 0.) {
    vec3 here = cameraPosition + (vec4(-vViewPosition, 0.) * viewMatrix).xyz;
    vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
    vec3 came = bounced(here, n);
    irradiance *= 1. - bounceOn;
    iblIrradiance = mix(iblIrradiance, came, bounceOn);
    // The room itself, as seen from its middle, where a line from here meets its sides; less of it where less light comes.
    float rough = material.roughness;
    vec3 way = inverseTransformDirection(normalize(mix(reflect(-geometryViewDir, geometryNormal), geometryNormal, rough * rough)), viewMatrix);
    way += vec3(lessThan(abs(way), vec3(1e-4))) * 2e-4; // nothing is divided by nothing
    vec3 to = max((roomHigh - here) / way, (roomLow - here) / way);
    vec3 round = textureCubeUV(envMap, here + way * max(.05, min(to.x, min(to.y, to.z))) - roomAt, rough).rgb * clamp(dot(came, vec3(.3, .59, .11)) / 1.1, .1, 1.);
    // The floor is a mirror as good as it is polished.
    if (mirrorOn > 0. && n.y > .8 && abs(here.y - mirrorY) < .008) {
      vec4 m = mirrorMatrix * vec4(here, 1.);
      vec2 on = m.xy / m.w + n.xz * .06;
      float blur = 1. + rough * 3.5;
      vec2 off = exp2(blur) * .5 / vec2(textureSize(mirror, 0));
      vec4 seen = (textureLod(mirror, on + off, blur) + textureLod(mirror, on - off, blur) + textureLod(mirror, on + vec2(off.x, -off.y), blur) + textureLod(mirror, on - vec2(off.x, -off.y), blur)) * .25;
      // Lamps are softened, or they would lie on the floor as stains. A person's edge counts for more than whole (materials.js, folkCloth).
      vec3 soft = mix(vec3(dot(seen.rgb, vec3(.3, .59, .11))), seen.rgb, .6) / (1. + .55 * max(seen.r, max(seen.g, seen.b)));
      round = mix(round, round * max(0., 1. - seen.a) + soft, mirrorOn);
    }
    radiance = mix(radiance, round, bounceOn);
  }`

// The grain of a material gives no number at all where it is met at one exact angle. One such dot in the
// room's own picture would, blurred, blacken everything that reflects it.
const SOUND = `
  if (!(dot(gl_FragColor.rgb, vec3(1.)) < 6e4)) gl_FragColor.rgb = vec3(0.);`

/** The numbers of a shape's points or colours as a plain list, three each. */
function floats(attribute) {
  if (attribute.array instanceof Float32Array && attribute.itemSize === 3 && !attribute.isInterleavedBufferAttribute) return attribute.array
  const out = new Float32Array(attribute.count * 3)
  for (let i = 0; i < attribute.count; i += 1) out.set([attribute.getX(i), attribute.getY(i), attribute.getZ(i)], i * 3)
  return out
}

/** `ready()` is called when there is new light to draw with. */
export function makeLight(renderer, house, ready) {
  const values = { bounceR: null, bounceG: null, bounceB: null, bounceLow: new THREE.Vector3(), bounceSize: new THREE.Vector3(1, 1, 1), bounceOn: 0, mirror: null, mirrorMatrix: new THREE.Matrix4(), mirrorOn: 0, mirrorY: 0, roomAt: new THREE.Vector3(), roomLow: new THREE.Vector3(), roomHigh: new THREE.Vector3() }
  const uniforms = Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }]))
  const taken = new WeakSet()
  const means = new WeakMap()
  const kept = new Map() // the light of a room by what it was worked out for, the last used last
  let [wanted, asked, next] = [null, null, null] // what is to be shown, what the worker is at, what it does after that
  let now = null // what is shown
  let gone = false

  let worker = null
  try {
    worker = new Worker(new URL('./lightWorker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      const textures = data.colours.map(c => Object.assign(new THREE.Data3DTexture(c, ...data.n), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true }))
      const key = asked
      asked = null
      kept.set(key, { textures, low: data.low, size: data.size, around: null })
      if (next) { const run = next; next = null; run() }
      if (key === wanted) use(key)
    }
    // Without it the room keeps the light it opened with.
    worker.onerror = e => { console.warn('The light that bounces could not be worked out', e.message); worker.terminate(); worker = null; asked = next = null }
  } catch (e) { console.warn('No worker for the light here', e) }

  function use(key) {
    const light = kept.get(key)
    kept.delete(key)
    kept.set(key, light)
    for (const [k, old] of kept) if (kept.size > KEPT && k !== key && old !== now) { letGo(old); kept.delete(k) }
    now = light
    ;['bounceR', 'bounceG', 'bounceB'].forEach((name, i) => { uniforms[name].value = light.textures[i] })
    uniforms.bounceLow.value.fromArray(light.low)
    uniforms.bounceSize.value.fromArray(light.size)
    ready()
  }
  const stands = () => { uniforms.roomAt.value.copy(now.at); uniforms.roomLow.value.fromArray(now.from); uniforms.roomHigh.value.fromArray(now.to) }
  const letGo = light => { for (const t of light.textures) t.dispose(); light.around?.dispose() }

  /** Has a material take its light from here too. */
  function take(m) {
    if (taken.has(m)) return
    taken.add(m)
    if (m.isMeshBasicMaterial && m.vertexColors && !m.transparent) m.color.setScalar(BRIGHT)
    if (!m.isMeshStandardMaterial) return
    const was = m.onBeforeCompile
    m.onBeforeCompile = (s, r) => {
      was.call(m, s, r)
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + LOOK).replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>' + USE).replace('#include <opaque_fragment>', '#include <opaque_fragment>' + SOUND)
    }
    m.customProgramCacheKey = () => 'light' + was.toString()
    m.needsUpdate = true
  }

  const small = document.createElement('canvas')
  small.width = small.height = 8
  const ink = small.getContext('2d', { willReadFrequently: true })
  const linear = v => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  /** The colour of a picture from far off. */
  function meanOf(texture) {
    if (!texture?.image) return [1, 1, 1]
    if (means.has(texture)) return means.get(texture)
    ink.clearRect(0, 0, 8, 8)
    ink.drawImage(texture.image, 0, 0, 8, 8)
    const { data } = ink.getImageData(0, 0, 8, 8)
    const sum = [0, 0, 0]
    let all = 0
    for (let i = 0; i < data.length; i += 4) { const a = data[i + 3] / 255; all += a; for (let v = 0; v < 3; v += 1) sum[v] += linear(data[i + v] / 255) * a }
    const mean = sum.map(v => (all ? v / all : 1))
    means.set(texture, mean)
    return mean
  }

  const one = new THREE.Matrix4()
  /** A mesh as the worker wants it: what light it gives back, and what it gives by itself. */
  function pieces(into, o, screens) {
    const { material: m, geometry: g } = o
    if (!g?.attributes.position || !m || m.transparent) return
    const shape = { position: floats(g.attributes.position), color: g.attributes.color && floats(g.attributes.color), index: g.index?.array }
    const put = (what, colour, lit) => {
      if (!o.isInstancedMesh) { into.push({ ...what, matrix: [...o.matrixWorld.elements], colour, lit }); return }
      for (let i = 0; i < o.count; i += 1) { o.getMatrixAt(i, one); into.push({ ...what, matrix: [...one.premultiply(o.matrixWorld).elements], colour, lit }) }
    }
    if (screens.has(o)) put(shape, m.isMeshStandardMaterial ? [0.01, 0.01, 0.012] : [0.75, 0.72, 0.62], m.isMeshStandardMaterial ? 0 : SCREEN)
    else if (m.isMeshBasicMaterial) put(shape, [1, 1, 1], LAMP)
    else if (m.isMeshStandardMaterial) {
      const [tint, mean, shine] = [m.color.toArray(), m.userData.plain ? [1, 1, 1] : meanOf(m.map), m.emissive.toArray()]
      put(shape, mean.map((v, i) => v * tint[i]), 0)
      if (m.emissiveIntensity && shine.some(v => v > 0)) put({ ...shape, color: undefined }, meanOf(m.emissiveMap).map((v, i) => v * shine[i]), m.emissiveIntensity * 1.5)
    }
  }

  return {
    uniforms,
    /** Everything in there takes its light from here, and what gives light is in the glow (shine.js). */
    takeAll(group) {
      group.traverse(o => {
        if (!o.material) return
        for (const m of [].concat(o.material)) take(m)
        if (o.material.isMeshBasicMaterial && !o.material.transparent) o.layers.enable(GLOW)
      })
    },
    /** Asks for the light of the room as it is, `key` naming how it is: its floors and how high they are, a |, and the rest. `sun` and `drawn` (its lamps) are the picture's own. */
    work(key, sun, drawn) {
      if (key === wanted) return
      const other = wanted?.split('|')[0] !== key.split('|')[0]
      wanted = key
      if (kept.has(key)) { next = null; use(key); return }
      // Another floor: that one's light would be wrong here.
      if (other) uniforms.bounceOn.value = 0
      if (!worker || key === asked) { next = null; return }
      const ask = () => {
        if (gone || !worker) return
        const { box: [x1, z1, x2, z2] } = house.frame
        const { shown } = house
        const [low, high] = [Math.min(...shown.map(f => f.y)), Math.max(...shown.map(f => f.y))]
        const walls = new Set(house.walls.map(w => w.group)) // those out of the camera's way keep light out all the same
        const screens = new Set(shown.flatMap(f => [...f.room.slots.map(s => s.face), ...[...f.room.devices.values()].flat()]))
        const list = []
        const visit = o => {
          if (!o.visible && !walls.has(o)) return
          if (o.isMesh) pieces(list, o, screens)
          for (const c of o.children) visit(c)
        }
        house.group.updateMatrixWorld()
        for (const f of shown) for (const c of f.room.group.children) if (c !== f.room.ceiling && c !== f.room.air.group) visit(c)
        const spot = new THREE.Vector3()
        asked = wanted
        worker.postMessage({
          pieces: list, side: SIDE, low: [x1 - 0.5, low - SIDE * 3, z1 - 0.5], high: [x2 + 0.5, high + TALLEST, z2 + 0.5], sky: SKY,
          sun: { to: sun.position.clone().sub(sun.target.position).normalize().toArray(), colour: sun.color.clone().multiplyScalar(sun.intensity).toArray() },
          lamps: shown.flatMap(f => f.room.lights.map(l => { spot.set(l.at.x, l.at.y + f.y, l.at.z); return { at: spot.toArray(), reach: l.reach, colour: new THREE.Color(l.colour).multiplyScalar(l.power).toArray(), drawn: drawn.some(d => d.position.distanceTo(spot) < 0.01) } })),
        })
      }
      if (asked) next = () => { if (!kept.has(wanted)) ask() }
      else ask()
    },
    /** Whether the room is still to be looked at with the light it has now. */
    get unseen() { return !!now && !now.around },
    /** What the room looks like all round from its middle, for steel and glass to give back. `base`: how high its floor is; `above`: what is over it. */
    surround(scene, hide, screens, base, above) {
      const { box: [x1, z1, x2, z2] } = house.frame
      const { room } = house.shown.find(f => Math.abs(f.y - base) < 0.1) || house.shown[0]
      const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
      const eye = new THREE.CubeCamera(0.05, 60, cube)
      eye.position.set((x1 + x2) / 2, base + 1.7, (z1 + z2) / 2)
      scene.add(eye)
      const walls = house.walls.map(w => w.group)
      const was = [scene.background, hide.map(o => o.visible), walls.map(o => o.visible)]
      scene.background = above
      for (const o of hide) o.visible = false
      for (const o of walls) o.visible = true
      Object.assign(now, { at: eye.position.clone(), from: [x1, base, z1], to: [x2, base + (room.high || 3), z2] })
      const on = uniforms.bounceOn.value
      uniforms.bounceOn.value = 1
      uniforms.mirrorOn.value = 0
      stands()
      screens(true)
      eye.update(renderer, scene)
      uniforms.bounceOn.value = on
      screens(false)
      hide.forEach((o, i) => { o.visible = was[1][i] })
      walls.forEach((o, i) => { o.visible = was[2][i] })
      scene.background = was[0]
      scene.remove(eye)
      const pmrem = new THREE.PMREMGenerator(renderer)
      now.around = pmrem.fromCubemap(cube.texture)
      pmrem.dispose()
      cube.dispose()
    },
    /** The room's own reflections, for the light that is shown now. */
    dress(scene) {
      if (!now?.around || scene.environment === now.around.texture) return
      scene.environment = now.around.texture
      stands()
    },
    /** Brings the light up once it is there; true while it is on its way. */
    move(dt) {
      if (!now?.around || now !== kept.get(wanted) || uniforms.bounceOn.value >= 1) return false
      uniforms.bounceOn.value = Math.min(1, uniforms.bounceOn.value + dt / COMES)
      return true
    },
    /** Whether the room is lit as it is now, all the way. */
    get done() { return !worker || (!!now?.around && now === kept.get(wanted) && uniforms.bounceOn.value >= 1) },
    dispose() { gone = true; worker?.terminate(); for (const l of kept.values()) letGo(l); kept.clear() },
  }
}
