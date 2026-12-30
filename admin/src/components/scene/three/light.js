// The light of the live restaurant's picture beside the sun and its three lamps
// (docs/RESTAURANT_SCENE.md, How it is drawn): what bounces about in the room
// (bounce.js works it out), looked up by everything that is drawn.

import * as THREE from 'three'
import { bounce, makeGrid } from './bounce.js'
import { GLOW } from './shine.js'

const SIDE = 0.14 // metres: the cubes the room is counted in
const LAMP = 5 // how much more light a lamp gives than its drawn colour says
const SCREEN = 1.1
const TALLEST = 3.6 // metres over a floor that are lit

/** The light on a spot by what bounces, for every material that takes light. */
const LOOK = `
  uniform sampler2D mirror; uniform mat4 mirrorMatrix; uniform float mirrorOn, mirrorY, roomOn; uniform vec3 roomAt, roomLow, roomHigh;
  uniform highp sampler3D bounceR, bounceG, bounceB; uniform vec3 bounceLow, bounceSize; uniform float bounceOn, bounceGap;
  vec3 bounced(vec3 at, vec3 n) {
    vec3 p = (at + n * bounceGap - bounceLow) / bounceSize;
    vec4 r = texture(bounceR, p), g = texture(bounceG, p), b = texture(bounceB, p);
    vec3 flat3 = vec3(r.x, g.x, b.x);
    return max(flat3 + vec3(dot(r.yzw, n), dot(g.yzw, n), dot(b.yzw, n)), flat3 * .12);
  }`
const USE = `
  if (bounceOn > .5) {
    vec3 bounceAt = cameraPosition + (vec4(-vViewPosition, 0.) * viewMatrix).xyz;
    vec3 bounceN = inverseTransformDirection(geometryNormal, viewMatrix);
    vec3 came = bounced(bounceAt, bounceN);
    irradiance = vec3(0.);
    iblIrradiance = came;
    // What shines gives back less where less light comes.
    float open = clamp(dot(came, vec3(.3, .59, .11)) / 1.1, .1, 1.);
    // The room itself, as seen from its middle, where a line from here meets its sides.
    if (roomOn > .5) {
      vec3 r = inverseTransformDirection(normalize(mix(reflect(-geometryViewDir, geometryNormal), geometryNormal, material.roughness * material.roughness)), viewMatrix);
      vec3 to = max((roomHigh - bounceAt) / r, (roomLow - bounceAt) / r);
      r = bounceAt + r * max(.05, min(to.x, min(to.y, to.z))) - roomAt;
      radiance = textureCubeUV(envMap, r, material.roughness).rgb;
    }
    radiance *= open;
    // The floor is a mirror as good as it is polished.
    if (mirrorOn > .5 && bounceN.y > .8 && abs(bounceAt.y - mirrorY) < .03) {
      vec4 m = mirrorMatrix * vec4(bounceAt, 1.);
      vec2 on = m.xy / m.w + bounceN.xz * .06;
      float blur = 1. + material.roughness * 3.5;
      vec2 off = exp2(blur) * .5 / vec2(textureSize(mirror, 0));
      vec4 seen = (textureLod(mirror, on + off, blur) + textureLod(mirror, on - off, blur) + textureLod(mirror, on + vec2(off.x, -off.y), blur) + textureLod(mirror, on - vec2(off.x, -off.y), blur)) * .25;
      radiance = radiance * max(0., 1. - seen.a) + // people leave more than whole behind them (materials.js, folkCloth)
        mix(vec3(dot(seen.rgb, vec3(.3, .59, .11))), seen.rgb, .6) / (1. + .55 * max(seen.r, max(seen.g, seen.b)));
    }
  }`

export function makeLight(renderer, house) {
  const uniforms = { bounceR: { value: null }, bounceG: { value: null }, bounceB: { value: null }, bounceLow: { value: new THREE.Vector3() }, bounceSize: { value: new THREE.Vector3(1, 1, 1) }, bounceOn: { value: 0 }, bounceGap: { value: 0.2 }, mirror: { value: null }, mirrorMatrix: { value: new THREE.Matrix4() }, mirrorOn: { value: 0 }, mirrorY: { value: 0 }, roomOn: { value: 0 }, roomAt: { value: new THREE.Vector3() }, roomLow: { value: new THREE.Vector3() }, roomHigh: { value: new THREE.Vector3() } }
  const taken = new WeakSet()
  const means = new WeakMap()
  let textures = []
  let around = null

  /** Has a material take its light from here too. */
  function take(m) {
    if (!m?.isMeshStandardMaterial || taken.has(m)) return
    taken.add(m)
    const was = m.onBeforeCompile
    const key = was.toString()
    m.onBeforeCompile = (s, r) => {
      was.call(m, s, r)
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + LOOK).replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>' + USE)
    }
    m.customProgramCacheKey = () => 'light' + key
    m.needsUpdate = true
  }
  const takeAll = group => group.traverse(o => { if (!o.material) return; for (const m of [].concat(o.material)) take(m); if (o.material.isMeshBasicMaterial && !o.material.transparent) o.layers.enable(GLOW) })

  const small = document.createElement('canvas')
  small.width = small.height = 8
  const ink = small.getContext('2d', { willReadFrequently: true })
  const linear = v => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  /** The colour of a picture from far off. */
  function meanOf(texture) {
    const image = texture?.image
    if (!image) return [1, 1, 1]
    if (means.has(texture)) return means.get(texture)
    ink.clearRect(0, 0, 8, 8)
    ink.drawImage(image, 0, 0, 8, 8)
    const { data } = ink.getImageData(0, 0, 8, 8)
    const sum = [0, 0, 0]
    let all = 0
    for (let i = 0; i < data.length; i += 4) { const a = data[i + 3] / 255; all += a; for (let v = 0; v < 3; v += 1) sum[v] += linear(data[i + v] / 255) * a }
    const mean = sum.map(v => (all ? v / all : 1))
    means.set(texture, mean)
    return mean
  }

  const [A, B, C, P] = [0, 1, 2, 3].map(() => new THREE.Vector3())
  const [U, V, N] = [0, 1, 2].map(() => new THREE.Vector3())
  /** Puts a shape's surface in the grid. */
  function fill(grid, geometry, matrix, colour, lit) {
    const { position, color } = geometry.attributes
    const index = geometry.index?.array
    const step = SIDE * 0.75
    const count = index ? index.length : position.count
    for (let i = 0; i < count; i += 3) {
      const [a, b, c] = index ? [index[i], index[i + 1], index[i + 2]] : [i, i + 1, i + 2]
      A.fromBufferAttribute(position, a).applyMatrix4(matrix)
      B.fromBufferAttribute(position, b).applyMatrix4(matrix)
      C.fromBufferAttribute(position, c).applyMatrix4(matrix)
      U.subVectors(B, A)
      V.subVectors(C, A)
      N.crossVectors(U, V)
      const area = N.length() / 2
      if (area < 1e-7) continue
      N.multiplyScalar(-SIDE * 0.25 / area / 2) // a little into what it is the surface of
      const n = Math.min(400, Math.max(1, Math.ceil(Math.max(U.length(), V.length(), P.subVectors(C, B).length()) / step)))
      const [r, g, l] = color ? [color.getX(a) * colour[0], color.getY(a) * colour[1], color.getZ(a) * colour[2]] : colour
      const each = area / n / n
      for (let u = 0; u < n; u += 1) for (let v = 0; v < 2 * (n - u) - 1; v += 1) {
        const [p, q] = v % 2 ? [(u + 2 / 3) / n, ((v - 1) / 2 + 2 / 3) / n] : [(u + 1 / 3) / n, (v / 2 + 1 / 3) / n]
        grid.put(A.x + U.x * p + V.x * q + N.x, A.y + U.y * p + V.y * q + N.y, A.z + U.z * p + V.z * q + N.z, each, r, g, l, lit)
      }
    }
  }
  const one = new THREE.Matrix4()
  function put(grid, o, screens) {
    const m = o.material
    const g = o.geometry
    if (!g?.attributes.position || !m) return
    let [colour, lit] = [null, 0]
    if (screens.has(o)) { colour = m.isMeshStandardMaterial ? [0.01, 0.01, 0.012] : [0.75, 0.72, 0.62]; lit = m.isMeshStandardMaterial ? 0 : SCREEN }
    else if (m.isMeshBasicMaterial) { if (m.transparent) return; colour = [1, 1, 1]; lit = LAMP }
    else if (!m.isMeshStandardMaterial || m.transparent) return
    else {
      const mean = m.userData.plain ? [1, 1, 1] : meanOf(m.map)
      colour = mean.map((v, i) => v * m.color.toArray()[i])
      if (m.emissive.getHex() && m.emissiveIntensity) { const shine = meanOf(m.emissiveMap); fill(grid, { attributes: { position: g.attributes.position }, index: g.index }, o.matrixWorld, shine.map((v, i) => v * m.emissive.toArray()[i]), m.emissiveIntensity * 1.5) }
    }
    if (o.isInstancedMesh) { for (let i = 0; i < o.count; i += 1) { o.getMatrixAt(i, one); fill(grid, g, one.premultiply(o.matrixWorld), colour, lit) } return }
    fill(grid, g, o.matrixWorld, colour, lit)
  }

  return {
    take, takeAll, uniforms,
    /** What the room looks like all round from its middle, for steel and glass to give back. */
    surround(scene, hide, screens, base, above) {
      const { box: [x1, z1, x2, z2] } = house.frame
      const shown = house.shown.find(f => Math.abs(f.y - base) < 0.1) || house.shown[0]
      const at = [(x1 + x2) / 2, base + 1.7, (z1 + z2) / 2]
      const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
      const eye = new THREE.CubeCamera(0.05, 60, cube)
      eye.position.set(...at)
      scene.add(eye)
      // Its walls all round, and lamps overhead where there is no ceiling to see.
      const all = [...house.walls.map(w => w.group)]
      const was = [scene.background, hide.map(o => o.visible), all.map(o => o.visible)]
      scene.background = above
      for (const o of hide) o.visible = false
      for (const o of all) o.visible = true
      screens(true)
      eye.update(renderer, scene)
      screens(false)
      hide.forEach((o, i) => { o.visible = was[1][i] })
      all.forEach((o, i) => { o.visible = was[2][i] })
      scene.background = was[0]
      scene.remove(eye)
      const pmrem = new THREE.PMREMGenerator(renderer)
      const next = pmrem.fromCubemap(cube.texture)
      pmrem.dispose()
      cube.dispose()
      around?.dispose()
      around = next
      scene.environment = next.texture
      uniforms.roomAt.value.set(...at)
      uniforms.roomLow.value.set(x1, base, z1)
      uniforms.roomHigh.value.set(x2, base + (shown.room.high || 3), z2)
      uniforms.roomOn.value = 1
    },
    /** Works out how the light bounces with the room as it is. `sun` and `drawn` (its lamps) are the picture's own. */
    work(sun, drawn) {
      const began = performance.now()
      const { box: [x1, z1, x2, z2] } = house.frame
      const { shown } = house
      const [low, high] = [Math.min(...shown.map(f => f.y)), Math.max(...shown.map(f => f.y))]
      const from = [x1 - 0.5, low - SIDE * 3, z1 - 0.5]
      const grid = makeGrid(from, [x2 + 0.5, high + TALLEST, z2 + 0.5], SIDE)
      const walls = new Set(house.walls.map(w => w.group))
      const screens = new Set(shown.flatMap(f => [...f.room.slots.map(s => s.face), ...[...f.room.devices.values()].flat()]))
      const visit = o => {
        if (!o.visible && !walls.has(o)) return
        if (o.isMesh) put(grid, o, screens)
        for (const c of o.children) visit(c)
      }
      for (const f of shown) for (const c of f.room.group.children) if (c !== f.room.ceiling && c !== f.room.air.group) visit(c)
      const filled = performance.now()
      const to = sun.position.clone().sub(sun.target.position).normalize().toArray()
      const lamps = shown.flatMap(f => f.room.lights.map(l => ({ at: [l.at.x, l.at.y + f.y, l.at.z], reach: l.reach, colour: new THREE.Color(l.colour).multiplyScalar(l.power).toArray(), drawn: drawn.some(d => d.position.distanceTo(new THREE.Vector3(l.at.x, l.at.y + f.y, l.at.z)) < 0.01) })))
      const got = bounce(grid, {
        sun: { to, colour: sun.color.clone().multiplyScalar(sun.intensity).toArray() }, lamps, apart: [0.4, 0.4], rays: 96, times: 3,
        // From above, the lamps of a ceiling that isn't drawn; level, a dim street; nothing from below.
        sky: y => (y > 0 ? [0.55 + 1.0 * y, 0.53 + 0.94 * y, 0.52 + 0.88 * y] : [0.05, 0.05, 0.055]),
      })
      for (const t of textures) t.dispose()
      const [nx, ny, nz] = got.n
      textures = [0, 1, 2].map(v => {
        const data = new Uint16Array(got.points * 4)
        for (let p = 0; p < got.points; p += 1) for (let a = 0; a < 4; a += 1) data[p * 4 + a] = THREE.DataUtils.toHalfFloat(got.light[p * 12 + v * 4 + a])
        const t = new THREE.Data3DTexture(data, nx, ny, nz)
        Object.assign(t, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true })
        return t
      })
      uniforms.bounceR.value = textures[0]
      uniforms.bounceG.value = textures[1]
      uniforms.bounceB.value = textures[2]
      uniforms.bounceLow.value.fromArray(got.low)
      uniforms.bounceSize.value.fromArray(got.size)
      uniforms.bounceOn.value = 1
      console.log(`light: ${got.points} points, ${got.faces} faces, ${lamps.length} lamps, filled in ${Math.round(filled - began)} ms, worked out in ${Math.round(performance.now() - filled)} ms`)
    },
    dispose() { for (const t of textures) t.dispose(); around?.dispose() },
  }
}
