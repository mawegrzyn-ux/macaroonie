// Shade where things meet in the live restaurant's picture (docs/RESTAURANT_SCENE.md,
// How it is drawn): what stands close together keeps light from itself, so a
// shelf's corner, the floor under a table and the gap behind a fryer are darker.
//
// Everything solid is drawn once more, small, for how far off it is and which
// way it faces; from that the shade is worked out and smoothed. It is laid over
// the picture as a mesh of the scene, after what is solid and before steam and
// light: it only makes colours darker and leaves how see-through a spot is, so
// a real screen's hole stays a hole.

import * as THREE from 'three'
import { bald } from './materials.js'

export const SOLID = 1 // the layer of what throws shade: room.js and world.js put things in it
const MOST = 8e5 // spots at most: a large screen gets it a little softer, and no slower
const REACH = 0.5 // metres round a spot that keep light from it

const ALL = 'void main() { gl_Position = vec4(position.xy, 0., 1.); }'
const SEEN = `
  uniform highp sampler2D deep; uniform vec2 size, tangent, ends;
  float off(vec2 at) { return ends.x * ends.y / (ends.y - texture2D(deep, at).x * (ends.y - ends.x)); }`

// Spots round this one, out in a spiral that is turned differently at each: how much of what it faces they fill.
const SHADE = `${SEEN}
  uniform sampler2D way;
  vec3 place(vec2 at) { float z = off(at); return vec3((at * 2. - 1.) * tangent * z, -z); }
  void main() {
    vec2 at = gl_FragCoord.xy / size;
    gl_FragColor = vec4(1.);
    if (texture2D(deep, at).x > .99999) return;
    vec3 here = place(at);
    vec3 n = normalize(texture2D(way, at).xyz * 2. - 1.);
    float far = min(${REACH.toFixed(2)} * size.y * .5 / (tangent.y * -here.z), size.y * .16);
    if (far < 2.) return;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832;
    float sum = 0.;
    for (int i = 0; i < 10; i++) {
      float k = (float(i) + .5) / 10.;
      float a = float(i) * 2.39996 + turn;
      vec3 v = place(at + vec2(cos(a), sin(a)) * max(1.2, k * k * far) / size) - here;
      float vv = dot(v, v);
      sum += max(0., dot(v, n) / sqrt(vv + 1e-5) - .1) * max(0., 1. - vv / ${(REACH * REACH).toFixed(3)});
    }
    gl_FragColor = vec4(vec3(max(0., 1. - sum / 10. * 1.75)), 1.);
  }`
// Smoothed along one way, never across an edge.
const SMOOTH = `${SEEN}
  uniform sampler2D from; uniform vec2 along;
  void main() {
    vec2 at = gl_FragCoord.xy / size;
    float z = off(at), sum = 0., all = 0.;
    for (int i = -4; i <= 4; i++) {
      vec2 to = at + along * float(i) / size;
      float w = exp(float(-i * i) * .09) * max(0., 1. - abs(off(to) - z) / (.024 * z));
      sum += texture2D(from, to).x * w;
      all += w;
    }
    gl_FragColor = vec4(vec3(all > 0. ? sum / all : 1.), 1.);
  }`
// The shade is warm, never black, and the picture's corners are a little darker.
const LAY = `
  uniform sampler2D from; uniform vec2 size; uniform float shaded;
  void main() {
    vec2 at = gl_FragCoord.xy / size;
    float k = mix(1., texture2D(from, at).x, shaded);
    vec2 out2 = (at - .5) * 1.25;
    gl_FragColor = vec4(mix(vec3(.2, .15, .15), vec3(1.), k) * (1. - .34 * smoothstep(.2, .8, dot(out2, out2))), 1.);
  }`
// Behind the room: a little light round it, as from a lamp above a table. The dust keeps so dark a fade from showing rings.
const BEHIND = `
  uniform vec2 size; uniform vec3 inner, outer;
  void main() { vec2 at = (gl_FragCoord.xy / size - vec2(.5, .54)) * vec2(1.5, 1.9); float dust = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) / 255.; gl_FragColor = vec4(mix(inner, outer, smoothstep(0., 1., dot(at, at))) + dust - .002, 1.); }`

const shader = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({
  vertexShader: ALL, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, ...more,
})

export function makeLens(renderer, scene, camera) {
  const whole = new THREE.BufferGeometry()
  whole.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const size = new THREE.Vector2(1, 1)
  const full = new THREE.Vector2(1, 1)
  const [tangent, ends] = [new THREE.Vector2(1, 1), new THREE.Vector2(camera.near, camera.far)]
  const plain = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }
  const deep = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
  const solid = new THREE.WebGLRenderTarget(1, 1, { ...plain, depthTexture: deep })
  const [one, two] = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false }))
  const facing = bald(new THREE.MeshNormalMaterial({ side: THREE.DoubleSide }))
  const seen = { deep, size, tangent, ends }
  const shade = shader(SHADE, { ...seen, way: solid.texture })
  const smooth = shader(SMOOTH, { ...seen, from: null, along: new THREE.Vector2() })

  const mesh = (material, order) => {
    const m = new THREE.Mesh(whole, material)
    m.frustumCulled = false
    m.renderOrder = order
    return m
  }
  const [inner, outer] = [0x2b2732, 0x0f0d13].map(c => new THREE.Color().setHex(c, THREE.LinearSRGBColorSpace))
  const behind = mesh(shader(BEHIND, { size: full, inner, outer }), -10)
  const { ZeroFactor, OneFactor, SrcColorFactor } = THREE
  const over = mesh(shader(LAY, { from: one.texture, size: full, shaded: 1 }, {
    transparent: true, blending: THREE.CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  }), -5)
  scene.add(behind, over)
  // Its own scene and camera: one pass over a small picture.
  const pass = new THREE.Scene()
  const sheet = mesh(shade, 0)
  pass.add(sheet)
  const flat = new THREE.Camera()
  let on = true

  const run = (material, to) => { sheet.material = material; renderer.setRenderTarget(to); renderer.render(pass, flat) }
  return {
    /** How far off everything solid is, for steam to thin out against; null while there is no shade. */
    get deep() { return on ? deep : null },
    ends, size, depth: deep, own: [behind, over],
    /** `w` by `h` spots of the page, drawn at `ratio` times as many; `want` shade or not. */
    fit(w, h, ratio, want) {
      on = want
      full.set(Math.floor(w * ratio), Math.floor(h * ratio))
      over.material.uniforms.shaded.value = on ? 1 : 0
      const by = on ? Math.min(1, Math.sqrt(MOST / (w * h))) : 0
      size.set(Math.max(1, Math.round(w * by)), Math.max(1, Math.round(h * by)))
      for (const t of [solid, one, two]) t.setSize(size.x, size.y)
    },
    /** Works the shade out for the picture about to be drawn. */
    look() {
      if (!on) return
      const p = camera.projectionMatrix.elements
      tangent.set(1 / p[0], 1 / p[5])
      camera.layers.set(SOLID)
      scene.overrideMaterial = facing
      renderer.setRenderTarget(solid)
      renderer.render(scene, camera)
      scene.overrideMaterial = null
      camera.layers.set(0)
      run(shade, one)
      for (const [from, to, x, y] of [[one, two, 1, 0], [two, one, 0, 1]]) {
        smooth.uniforms.from.value = from.texture
        smooth.uniforms.along.value.set(x, y)
        run(smooth, to)
      }
      renderer.setRenderTarget(null)
    },
    dispose() {
      for (const t of [solid, one, two]) t.dispose()
      deep.dispose()
      whole.dispose()
      for (const m of [facing, shade, smooth, behind.material, over.material]) m.dispose()
    },
  }
}
