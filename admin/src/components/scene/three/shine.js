// What shines in the live restaurant's picture (docs/RESTAURANT_SCENE.md, How it is
// drawn): the room mirrored in its floor, as much as the floor is polished, and
// the soft light round lamps and screens that are on, over all that is near them.
// Both are drawn small, from what is in the scene, for each picture.

import * as THREE from 'three'

export const GLOW = 2 // the layer of what gives light
const FULL = 'void main() { gl_Position = vec4(position.xy, 0., 1.); }'
const BLUR = `
  uniform sampler2D from; uniform vec2 size, along;
  void main() {
    vec2 at = gl_FragCoord.xy / size;
    vec4 sum = vec4(0.); float all = 0.;
    for (int i = -7; i <= 7; i++) { float w = exp(-float(i * i) / 22.); sum += min(texture2D(from, at + along * float(i)), vec4(8.)) * w; all += w; }
    gl_FragColor = sum / all;
  }`
// Not over the lamp or the screen itself: what it shows stays as clear as it was.
const LAY = `
  uniform sampler2D own, near, far; uniform vec2 size; uniform float much;
  void main() {
    vec2 at = gl_FragCoord.xy / size;
    vec3 light = texture2D(near, at).rgb * .4 + texture2D(far, at).rgb * .5;
    light = mix(vec3(dot(light, vec3(.3, .59, .11))), light, .7);
    light /= 1. + light;
    gl_FragColor = vec4(light * much * (1. - texture2D(own, at).a), 0.);
  }`

const shader = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, ...more })
const HALF = { type: THREE.HalfFloatType }

/** `mirror`: the uniforms of the mirror every material looks in (light.js). */
export function makeShine(renderer, scene, camera, lens, mirror) {
  const whole = new THREE.BufferGeometry()
  whole.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const floor = new THREE.WebGLRenderTarget(1, 1, { ...HALF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 0 })
  const own = new THREE.WebGLRenderTarget(1, 1, { ...HALF, depthTexture: lens.depth })
  const [n1, n2, f1, f2] = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(1, 1, { ...HALF, depthBuffer: false }))
  const full = new THREE.Vector2(1, 1)
  const blur = shader(BLUR, { from: null, size: new THREE.Vector2(), along: new THREE.Vector2() })
  const over = new THREE.Mesh(whole, shader(LAY, { own: own.texture, near: n1.texture, far: f1.texture, size: full, much: 0.27 }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }))
  over.frustumCulled = false
  over.renderOrder = 20
  scene.add(over)
  const pass = new THREE.Scene()
  const sheet = new THREE.Mesh(whole, blur)
  sheet.frustumCulled = false
  pass.add(sheet)
  const flat = new THREE.Camera()
  const below = new THREE.PerspectiveCamera()
  const [plane, clip, q] = [new THREE.Plane(), new THREE.Vector4(), new THREE.Vector4()]
  let on = true

  function smooth(from, one, two, wide) {
    for (const [a, b, x, y] of [[from, two, wide, 0], [two, one, 0, wide]]) {
      blur.uniforms.from.value = a.texture
      blur.uniforms.size.value.set(b.width, b.height)
      blur.uniforms.along.value.set(x / b.width, y / b.height)
      renderer.setRenderTarget(b)
      renderer.render(pass, flat)
    }
  }
  /** The camera as if it stood under the floor, looking up through it: nothing below the floor is drawn. */
  function underneath(y) {
    camera.matrixWorld.decompose(below.position, below.quaternion, below.scale)
    const flip = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1)
    const e = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).applyMatrix4(flip)
    const ahead = camera.getWorldDirection(new THREE.Vector3())
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    ahead.y *= -1
    up.y *= -1
    below.position.copy(e)
    below.up.copy(up)
    below.lookAt(e.clone().add(ahead))
    below.far = camera.far
    below.updateMatrixWorld(true)
    below.projectionMatrix.copy(camera.projectionMatrix)
    mirror.mirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse)
    plane.set(new THREE.Vector3(0, 1, 0), -y).applyMatrix4(below.matrixWorldInverse)
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const p = below.projectionMatrix.elements
    q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
    clip.multiplyScalar(2 / clip.dot(q))
    p[2] = clip.x
    p[6] = clip.y
    p[10] = clip.z + 1 - 0.003
    p[14] = clip.w
    below.projectionMatrixInverse.copy(below.projectionMatrix).invert()
  }

  return {
    over,
    fit(w, h, ratio, want) {
      on = want
      over.visible = on
      mirror.mirrorOn.value = 0
      full.set(Math.floor(w * ratio), Math.floor(h * ratio))
      floor.setSize(...(on ? [Math.round(w * 0.5), Math.round(h * 0.5)] : [1, 1]))
      own.setSize(lens.size.x, lens.size.y)
      for (const [t, by] of [[n1, 4], [n2, 4], [f1, 10], [f2, 10]]) t.setSize(...(on ? [Math.ceil(w / by), Math.ceil(h / by)] : [1, 1]))
    },
    /** Before the picture is drawn, after the lens has looked. `y`: how high the floor is; `mirrored`: how much of a mirror, 0 to 1; `hide`: what isn't of the room; `screens(true)` puts a picture on the real pages' places for as long. */
    look(y, mirrored, hide, screens) {
      if (!on) return
      const was = [scene.background, renderer.autoClear, renderer.getClearAlpha(), hide.map(o => o.visible)]
      scene.background = null
      renderer.setClearAlpha(0)
      for (const o of hide) o.visible = false
      screens(true)
      // The room in its floor.
      mirror.mirror.value = null
      mirror.mirrorOn.value = 0
      if (mirrored > 0) {
        underneath(y)
        renderer.setRenderTarget(floor)
        renderer.render(scene, below)
      }
      // What gives light, where nothing stands before it.
      camera.layers.set(GLOW)
      renderer.setRenderTarget(own)
      renderer.autoClear = false
      renderer.clear(true, false, false)
      renderer.render(scene, camera)
      camera.layers.set(0)
      renderer.autoClear = was[1]
      smooth(own, n1, n2, 1)
      smooth(n1, f1, f2, 1)
      renderer.setRenderTarget(null)
      screens(false)
      hide.forEach((o, i) => { o.visible = was[3][i] })
      renderer.setClearAlpha(was[2])
      scene.background = was[0]
      mirror.mirror.value = floor.texture
      mirror.mirrorOn.value = mirrored
      mirror.mirrorY.value = y
    },
    dispose() { for (const t of [floor, own, n1, n2, f1, f2]) t.dispose(); whole.dispose(); blur.dispose(); over.material.dispose() },
  }
}
