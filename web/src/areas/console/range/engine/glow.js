// A soft glow for the bright parts of the scene, made cheap: it starts at a quarter of the resolution, halves it a few
// times and adds the levels back up (a downsample and tent-upsample chain). three.js' UnrealBloomPass does the same job
// with ten wide blurs from half resolution and one more blend into the multisampled scene buffer; on an integrated GPU
// at full HD that took about 12 ms of a 16 ms frame. Here the last blend happens in the final pass (FINISH_SHADER).
import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'

const LEVELS = 6 // 1/4, 1/8 ... 1/128 of the resolution
const GAIN = 0.6 // keeps the sum of all levels at the brightness the old pass had for the same strength

const VERTEX = /* glsl */ 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const DOWN = /* glsl */ `
  uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
  vec3 tap(vec2 at) {
    vec3 c = texture2D(tMap, vUv + at * uTexel).rgb;
    #ifdef BRIGHT
      c = min(c, vec3(4.0));
      c *= smoothstep(uThreshold - 0.04, uThreshold + 0.12, dot(c, vec3(0.2126, 0.7152, 0.0722)));
    #endif
    return c;
  }
  void main() { gl_FragColor = vec4((tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.25, 1.0); }`
const UP = /* glsl */ `
  uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
  vec3 tap(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
  void main() {
    vec3 c = tap(0.0, 0.0) * 4.0 + (tap(1.0, 0.0) + tap(-1.0, 0.0) + tap(0.0, 1.0) + tap(0.0, -1.0)) * 2.0;
    c += tap(1.0, 1.0) + tap(-1.0, 1.0) + tap(1.0, -1.0) + tap(-1.0, -1.0);
    gl_FragColor = vec4(c / 16.0, 1.0);
  }`

const material = (fragmentShader, extra = {}) => new THREE.ShaderMaterial({
  uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } },
  vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
})

export class GlowPass extends Pass {
  constructor(width, height, { strength, threshold }, buffer = { type: THREE.HalfFloatType }) {
    super()
    this.needsSwap = false
    this.strength = strength
    this.threshold = threshold
    this.levels = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { ...buffer, depthBuffer: false }))
    this.bright = material(DOWN, { defines: { BRIGHT: '' } })
    this.down = material(DOWN)
    this.up = material(UP, { blending: THREE.AdditiveBlending, transparent: true })
    this.quad = new FullScreenQuad(null)
    this.setSize(width, height)
  }

  /** The finished glow, for the final pass to add. */
  get texture() { return this.levels[0].texture }
  get gain() { return this.strength * GAIN }

  setSize(width, height) {
    this.source = new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height))
    this.levels.forEach((rt, i) => rt.setSize(Math.max(1, Math.round(width / (4 << i))), Math.max(1, Math.round(height / (4 << i)))))
  }

  _draw(renderer, mat, texture, texel, target) {
    mat.uniforms.tMap.value = texture
    mat.uniforms.uTexel.value.copy(texel)
    this.quad.material = mat
    renderer.setRenderTarget(target)
    this.quad.render(renderer)
  }

  render(renderer, writeBuffer, readBuffer) {
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    const texel = new THREE.Vector2()
    const of = (rt) => texel.set(1 / rt.width, 1 / rt.height)
    this.bright.uniforms.uThreshold.value = this.threshold
    this._draw(renderer, this.bright, readBuffer.texture, this.source, this.levels[0])
    for (let i = 1; i < LEVELS; i += 1) this._draw(renderer, this.down, this.levels[i - 1].texture, of(this.levels[i - 1]), this.levels[i])
    for (let i = LEVELS - 1; i > 0; i -= 1) this._draw(renderer, this.up, this.levels[i].texture, of(this.levels[i]), this.levels[i - 1])
    renderer.autoClear = autoClear
  }

  dispose() {
    this.levels.forEach((rt) => rt.dispose())
    for (const m of [this.bright, this.down, this.up]) m.dispose()
    this.quad.dispose()
  }
}
