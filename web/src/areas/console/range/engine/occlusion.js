// Ambient occlusion: a soft shade in corners and where things stand on the floor. It works from the depth buffer the
// scene was just drawn with, at half resolution, and the final pass (FINISH_SHADER) multiplies it in. three.js'
// SSAOPass draws the whole scene again to get its normals, and the mirror floor with it: about 13 ms per frame on an
// integrated GPU. This needs no extra scene drawing, and it also sees animated parts and lowered walls as they are.
import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'

const VERTEX = /* glsl */ 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const DEPTH = /* glsl */ `
  uniform sampler2D tDepth; uniform mat4 uInverse; varying vec2 vUv;
  vec3 viewAt(vec2 uv, float depth) { vec4 p = uInverse * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  vec3 viewAt(vec2 uv) { return viewAt(uv, texture2D(tDepth, uv).r); }`
const SHADE = /* glsl */ `
  ${DEPTH}
  uniform vec2 uTexel; uniform float uRadius; uniform float uScale; uniform float uAspect; uniform float uStrength;
  const int SAMPLES = 10;
  void main() {
    float depth = texture2D(tDepth, vUv).r;
    if (depth >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewAt(vUv, depth);
    // The surface direction from the neighbours; of two neighbours the nearer one, so edges stay clean.
    vec3 r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p; vec3 l = p - viewAt(vUv - vec2(uTexel.x, 0.0));
    vec3 u = viewAt(vUv + vec2(0.0, uTexel.y)) - p; vec3 d = p - viewAt(vUv - vec2(0.0, uTexel.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float reach = min(0.12, uRadius * uScale / -p.z);
    float sum = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float f = (float(i) + 0.5) / float(SAMPLES);
      float a = f * 18.849556 + spin;
      vec3 v = viewAt(vUv + vec2(cos(a) / uAspect, sin(a)) * reach * f) - p;
      float vv = dot(v, v);
      float near = max(0.0, 1.0 - vv / (uRadius * uRadius));
      sum += near * near * max(0.0, dot(v, n) / sqrt(vv + 1e-4) - 0.14);
    }
    gl_FragColor = vec4(clamp(1.0 - uStrength * sum / float(SAMPLES), 0.0, 1.0));
  }`
// A 4 x 4 average that skips neighbours at another depth, so the shade does not leak around an object's outline.
const BLUR = /* glsl */ `
  ${DEPTH}
  uniform sampler2D tMap; uniform vec2 uTexel;
  float far(vec2 uv) { return -viewAt(uv).z; }
  void main() {
    float z = far(vUv); float sum = 0.0; float w = 0.0;
    for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) {
      vec2 at = vUv + (vec2(float(x), float(y)) - 1.5) * uTexel;
      float k = step(abs(far(at) - z), 0.03 * z);
      sum += texture2D(tMap, at).r * k; w += k;
    }
    gl_FragColor = vec4(w > 0.0 ? sum / w : 1.0);
  }`

const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  uniforms: { tDepth: { value: null }, uInverse: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, ...uniforms },
  vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false,
})

export class OcclusionPass extends Pass {
  /** The pass must follow the render pass, and the buffer the scene is drawn into needs a depthTexture. */
  constructor(camera, width, height, { radius = 0.9, strength = 2.6 } = {}) {
    super()
    this.needsSwap = false
    this.camera = camera
    const target = () => new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false })
    this.rough = target()
    this.smooth = target()
    this.shade = material(SHADE, { uRadius: { value: radius }, uScale: { value: 1 }, uAspect: { value: 1 }, uStrength: { value: strength } })
    this.blur = material(BLUR, { tMap: { value: this.rough.texture } })
    this.quad = new FullScreenQuad(null)
    this.setSize(width, height)
  }

  /** The finished shade (1 = none), for the final pass to multiply in. */
  get texture() { return this.smooth.texture }

  setSize(width, height) {
    const w = Math.max(1, Math.round(width / 2))
    const h = Math.max(1, Math.round(height / 2))
    this.rough.setSize(w, h)
    this.smooth.setSize(w, h)
    this.shade.uniforms.uTexel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height))
    this.blur.uniforms.uTexel.value.set(1 / w, 1 / h)
  }

  render(renderer, writeBuffer, readBuffer) {
    const { camera, shade, blur } = this
    shade.uniforms.uScale.value = camera.projectionMatrix.elements[5] * 0.5
    shade.uniforms.uAspect.value = camera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[0]
    for (const m of [shade, blur]) {
      m.uniforms.tDepth.value = readBuffer.depthTexture
      m.uniforms.uInverse.value.copy(camera.projectionMatrixInverse)
    }
    for (const [m, target] of [[shade, this.rough], [blur, this.smooth]]) {
      this.quad.material = m
      renderer.setRenderTarget(target)
      this.quad.render(renderer)
    }
  }

  dispose() {
    for (const it of [this.rough, this.smooth, this.shade, this.blur, this.quad]) it.dispose()
  }
}
