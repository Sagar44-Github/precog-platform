// Custom GLSL materials for the cyber range. Every colour arrives as a uniform read from CSS tokens.
import * as THREE from 'three'

const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`

export const NOISE = /* glsl */ `
  float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vnoise(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i), n100 = hash13(i + vec3(1,0,0)), n010 = hash13(i + vec3(0,1,0)), n110 = hash13(i + vec3(1,1,0));
    float n001 = hash13(i + vec3(0,0,1)), n101 = hash13(i + vec3(1,0,1)), n011 = hash13(i + vec3(0,1,1)), n111 = hash13(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`

/**
 * Energy-flow conduits. All links are merged into ONE geometry; each vertex knows its link index (aLink)
 * and how far along the link it sits (aU, aLen). Per-link state lives in a float DataTexture:
 * R = load 0..1, G = state (0 normal, 1 cut, 2 encrypted, 3 tampered), B = attack highlight 0..1, A = inspected.
 */
export function conduitMaterial(colors, stateTexture, linkCount) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uState: { value: stateTexture },
      uCount: { value: linkCount },
      uBase: { value: colors.conduit.clone() },
      uHappened: { value: colors.happened.clone() },
      uDefended: { value: colors.defended.clone() },
      uEncrypted: { value: colors.encrypted.clone() },
      uDim: { value: colors.muted.clone() },
      uIntensity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aLink; attribute float aU; attribute float aLen;
      uniform sampler2D uState; uniform float uCount;
      varying float vU; varying float vLen; varying vec4 vState; varying vec3 vNormal; varying vec3 vView;
      void main() {
        vU = aU; vLen = aLen;
        vState = texture2D(uState, vec2((aLink + 0.5) / uCount, 0.5));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uBase; uniform vec3 uHappened; uniform vec3 uDefended; uniform vec3 uEncrypted; uniform vec3 uDim; uniform float uIntensity;
      varying float vU; varying float vLen; varying vec4 vState; varying vec3 vNormal; varying vec3 vView;
      void main() {
        float load = vState.r; float state = floor(vState.g + 0.5); float hot = vState.b; float inspected = vState.a;
        float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.0);
        float speed = 0.6 + load * 2.6;
        float dashes = smoothstep(0.55, 0.95, fract(vU * vLen * 0.55 - uTime * speed));
        vec3 col = uBase; float glow = 0.25 + 0.75 * dashes * (0.35 + load);
        if (state > 2.5) { col = uHappened; glow *= 0.6 + 0.4 * step(0.5, fract(uTime * 7.0)); }
        else if (state > 1.5) { col = mix(uBase, uEncrypted, 0.85); }
        else if (state > 0.5) {
          col = uDim; glow = 0.18;
          if (abs(vU - 0.5) < 0.06) discard;
        }
        col = mix(col, uHappened, hot);
        col = mix(col, uDefended, inspected * 0.5 * (0.5 + 0.5 * sin(uTime * 4.0 + vU * 20.0)));
        gl_FragColor = vec4(col * (glow + rim * 0.9) * uIntensity * 1.6, 0.45 + 0.55 * (glow + rim));
        ${OUTPUT}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** Hexagon-patterned fresnel shield with a ripple from the last hit. */
export function shieldMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color.clone() }, uHit: { value: -10 }, uHitDir: { value: new THREE.Vector3(0, 1, 0) }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal; varying vec2 vUv;
      void main() { vUv = uv; vLocal = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uHit; uniform vec3 uHitDir; uniform float uAlpha;
      varying vec3 vNormal; varying vec3 vView; varying vec3 vLocal; varying vec2 vUv;
      float hexEdge(vec2 p) {
        p *= vec2(14.0, 8.0); vec2 r = vec2(1.0, 1.732); vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h; vec2 b = mod(p - h, r) - h; vec2 g = dot(a, a) < dot(b, b) ? a : b;
        vec2 q = abs(g); return smoothstep(0.42, 0.5, max(q.x * 0.866 + q.y * 0.5, q.y));
      }
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.4);
        float hex = hexEdge(vUv);
        float age = uTime - uHit; float d = acos(clamp(dot(vLocal, normalize(uHitDir)), -1.0, 1.0));
        float ripple = age > 0.0 && age < 1.6 ? smoothstep(0.25, 0.0, abs(d - age * 2.2)) * (1.0 - age / 1.6) : 0.0;
        float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + vLocal.y * 6.0);
        float a = (fres * 0.85 + hex * 0.22 * pulse + ripple * 1.4) * uAlpha;
        gl_FragColor = vec4(uColor * (0.6 + fres + ripple * 2.0), a);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

/** Expanding ground ring. uProgress runs 0..1 over the effect's life. */
export function shockwaveMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uProgress: { value: 0 }, uColor: { value: color.clone() } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uProgress; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0; float ring = uProgress;
        float band = smoothstep(0.09, 0.0, abs(r - ring)) + 0.35 * smoothstep(0.25, 0.0, abs(r - ring * 0.8));
        float a = band * (1.0 - uProgress) * (r < 1.0 ? 1.0 : 0.0);
        gl_FragColor = vec4(uColor * 2.2, a);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

/** Volumetric-looking forecast beam: an open cone with flowing noise bands; opacity follows Precog's confidence. */
export function forecastConeMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color.clone() }, uConfidence: { value: 0.5 }, uReveal: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      void main() { vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; vec4 mv = viewMatrix * world; vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uConfidence; uniform float uReveal;
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld;
      ${NOISE}
      void main() {
        float along = vUv.y;
        if (along > uReveal) discard;
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 1.5);
        float n = fbm(vec3(vWorld.xz * 0.6, along * 4.0 - uTime * 1.4));
        float bands = 0.55 + 0.45 * sin((along * 18.0 - uTime * 5.0));
        float a = body * (0.25 + 0.75 * n) * bands * (0.12 + 0.88 * uConfidence) * smoothstep(0.0, 0.08, along) * smoothstep(uReveal, uReveal - 0.05, along);
        gl_FragColor = vec4(uColor * (1.2 + n), a * 0.85);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

/** Holographic twin / decoy: scan lines, fresnel edge, glitch slices and flicker. */
export function hologramMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color.clone() }, uAlpha: { value: 1 }, uGlitch: { value: 0.3 } },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uGlitch; varying vec3 vNormal; varying vec3 vView; varying float vY;
      float h(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        float slice = floor(world.y * 9.0 + floor(uTime * 12.0));
        float glitch = step(0.93, h(slice + floor(uTime * 6.0))) * (h(slice) - 0.5) * 0.35 * uGlitch;
        world.x += glitch;
        vY = world.y; vec4 mv = viewMatrix * world; vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uAlpha; varying vec3 vNormal; varying vec3 vView; varying float vY;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.8);
        float scan = 0.55 + 0.45 * smoothstep(0.3, 0.7, fract(vY * 14.0 - uTime * 1.5));
        float flicker = 0.85 + 0.15 * sin(uTime * 37.0) * sin(uTime * 13.0);
        float a = (0.18 + fres * 0.9) * scan * flicker * uAlpha;
        gl_FragColor = vec4(uColor * (1.1 + fres * 1.5), a);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
}

/**
 * Dissolve: patches any MeshStandard/Phong material so it burns away along a noise field with a glowing edge.
 * uniforms.uDissolve: 0 = solid, 1 = gone.
 */
export function applyDissolve(material, edgeColor) {
  const uniforms = { uDissolve: { value: 0 }, uEdge: { value: edgeColor.clone() } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDissolvePos;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vDissolvePos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vDissolvePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uDissolve; uniform vec3 uEdge; varying vec3 vDissolvePos;\n${NOISE}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float dn = fbm(vDissolvePos * 2.2);
        if (uDissolve > 0.001 && dn < uDissolve) discard;
        float edge = uDissolve > 0.001 ? smoothstep(uDissolve + 0.08, uDissolve, dn) : 0.0;
        totalEmissiveRadiance += uEdge * edge * 3.0;`)
  }
  material.customProgramCacheKey = () => 'dissolve'
  material.userData.dissolve = uniforms
  return uniforms
}

/**
 * Camera-facing light-trail ribbon. The geometry stores the centre line (position), tangent and side (+/-1);
 * the vertex shader widens it toward the camera. uHead moves 0..1 by arc length; the tail fades behind it.
 */
export function trailMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uHead: { value: 0 }, uTail: { value: 0.35 }, uWidth: { value: 0.22 }, uColor: { value: color.clone() }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 aTangent; attribute float aSide; attribute float aU; uniform float uWidth; varying float vU; varying float vSide;
      void main() {
        vU = aU; vSide = aSide;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 toCam = normalize(cameraPosition - world.xyz);
        vec3 side = normalize(cross(aTangent, toCam));
        world.xyz += side * aSide * uWidth;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uHead; uniform float uTail; uniform vec3 uColor; uniform float uFade; varying float vU; varying float vSide;
      void main() {
        if (vU > uHead) discard;
        float t = clamp((vU - (uHead - uTail)) / max(uTail, 0.0001), 0.0, 1.0);
        float core = 1.0 - abs(vSide);
        float a = pow(t, 1.6) * (0.35 + 0.65 * core) * uFade;
        float headGlow = smoothstep(0.96, 1.0, t) * 2.5;
        gl_FragColor = vec4(uColor * (1.4 + headGlow + core), a);
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

export function skyMaterial(top, horizon, starsOn = true) {
  return new THREE.ShaderMaterial({
    uniforms: { uTop: { value: top.clone() }, uHorizon: { value: horizon.clone() }, uTime: { value: 0 }, uStars: { value: starsOn ? 1 : 0 } },
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform float uTime; uniform float uStars; varying vec3 vDir;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        float y = clamp(vDir.y, -0.2, 1.0);
        vec3 col = mix(uHorizon, uTop, smoothstep(-0.05, 0.6, y));
        vec3 cell = floor(vDir * 260.0);
        float star = step(0.9975, h(cell)) * smoothstep(0.02, 0.3, y) * uStars;
        col += star * (0.6 + 0.4 * sin(uTime * 2.0 + h(cell + 1.0) * 30.0)) * vec3(0.9);
        gl_FragColor = vec4(col, 1.0);
        ${OUTPUT}
      }`,
    side: THREE.BackSide, depthWrite: false,
  })
}

/** Grid ground. With a reflection texture (Reflector) it mixes in a blurred mirror image. */
export const GROUND_SHADER = {
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    uGround: { value: new THREE.Color() }, uGrid: { value: new THREE.Color() }, uTime: { value: 0 }, uReflect: { value: 0.35 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vWorld;
    void main() { vUvR = textureMatrix * vec4(position, 1.0); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 uGround; uniform vec3 uGrid; uniform float uTime; uniform float uReflect;
    varying vec4 vUvR; varying vec3 vWorld;
    float gridLine(vec2 p, float scale) { vec2 g = abs(fract(p / scale - 0.5) - 0.5) / fwidth(p / scale); return 1.0 - min(min(g.x, g.y), 1.0); }
    void main() {
      vec2 uv = vUvR.xy / vUvR.w; vec3 refl = vec3(0.0);
      vec2 px = vec2(0.0025, 0.0025);
      refl += texture2D(tDiffuse, uv).rgb * 0.4;
      refl += texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb * 0.15; refl += texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb * 0.15;
      refl += texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb * 0.15; refl += texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb * 0.15;
      float d = length(vWorld.xz);
      float fade = exp(-d * 0.012);
      float minor = gridLine(vWorld.xz, 1.7) * 0.1; float major = gridLine(vWorld.xz, 8.5) * 0.32;
      vec3 col = uGround + uGrid * (minor + major) * fade * 0.55 + refl * uReflect * fade;
      gl_FragColor = vec4(col, 1.0);
      ${OUTPUT}
    }`,
}

export function groundMaterial(colors) {
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(GROUND_SHADER.uniforms),
    vertexShader: GROUND_SHADER.vertexShader,
    fragmentShader: GROUND_SHADER.fragmentShader,
  })
  material.uniforms.uGround.value.copy(colors.ground)
  material.uniforms.uGrid.value.copy(colors.grid)
  material.uniforms.uReflect.value = 0
  material.uniforms.textureMatrix.value = new THREE.Matrix4()
  material.uniforms.tDiffuse.value = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  material.uniforms.tDiffuse.value.needsUpdate = true
  return material
}

/**
 * GPU particles: positions are computed in the vertex shader from (start, velocity, birth, life),
 * so the CPU only writes a few attributes when a burst is emitted. Kinds: 0 spark, 1 lock (encrypted),
 * 2 shard (tampered), 3 exfil stream, 4 shield burst, 5 ambient mote.
 */
export function particleMaterial(colors, pixelRatio = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPixelRatio: { value: pixelRatio }, uScale: { value: 380 },
      uColors: { value: [colors.happened, colors.encrypted, colors.happened, colors.happened, colors.defended, colors.conduit].map((c) => c.clone()) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aVel; attribute float aBirth; attribute float aLife; attribute float aSize; attribute float aKind;
      uniform float uTime; uniform float uPixelRatio; uniform float uScale;
      varying float vKind; varying float vAge;
      void main() {
        float age = uTime - aBirth;
        vKind = aKind; vAge = aLife > 0.0 ? age / aLife : 2.0;
        if (age < 0.0 || age > aLife) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        vec3 p = position + aVel * age;
        if (aKind < 0.5 || (aKind > 1.5 && aKind < 2.5)) p.y -= 2.4 * age * age;
        if (aKind > 4.5) { p.x += sin(uTime * 0.4 + position.z) * 0.6; p.y += sin(uTime * 0.7 + position.x) * 0.4; }
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * uPixelRatio * uScale / max(-mv.z, 0.1);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColors[6]; varying float vKind; varying float vAge;
      float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0; p.y = -p.y;
        int k = int(vKind + 0.5);
        float a;
        if (k == 1) {
          float body = sdBox(p - vec2(0.0, -0.28), vec2(0.5, 0.38));
          float shackle = abs(length(p - vec2(0.0, 0.18)) - 0.32) - 0.08;
          shackle = max(shackle, -(p.y - 0.12));
          a = 1.0 - smoothstep(0.0, 0.06, min(body, shackle));
        } else if (k == 2) {
          a = 1.0 - smoothstep(0.0, 0.05, abs(p.x) + abs(p.y) * 0.6 - 0.55);
        } else {
          a = smoothstep(1.0, 0.0, length(p));
          a *= a;
        }
        float fade = 1.0 - smoothstep(0.65, 1.0, vAge);
        vec3 c = uColors[k];
        gl_FragColor = vec4(c * (k == 5 ? 0.6 : 2.0), a * fade * (k == 5 ? 0.5 : 1.0));
        ${OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
}

/** Final grade: vignette, chromatic aberration (pulses on impacts) and fine grain. */
export const FINISH_SHADER = {
  uniforms: { tDiffuse: { value: null }, uVignette: { value: 0.9 }, uAberration: { value: 0 }, uTime: { value: 0 }, uGrain: { value: 0.014 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uAberration; uniform float uTime; uniform float uGrain; varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5; float d = length(c);
      vec2 off = c * uAberration * 0.012;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.85, 0.25, d), uVignette * 0.55);
      float g = fract(sin(dot(vUv * (uTime + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
}

/** Heat distortion around up to 8 burning (compromised) hosts, projected to screen space each frame. */
export const HEAT_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSources: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }, uCount: { value: 0 }, uAspect: { value: 1 }, uStrength: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec3 uSources[8]; uniform int uCount; uniform float uAspect; uniform float uStrength; varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      for (int i = 0; i < 8; i++) {
        if (i >= uCount) break;
        vec2 s = uSources[i].xy; float r = uSources[i].z;
        vec2 dv = (vUv - s) * vec2(uAspect, 1.0);
        float d = length(dv);
        float w = smoothstep(r, 0.0, d) * step(s.y, vUv.y + r * 0.4);
        uv += vec2(sin(vUv.y * 90.0 + uTime * 9.0), cos(vUv.x * 70.0 + uTime * 7.0)) * 0.0028 * w * uStrength;
      }
      gl_FragColor = texture2D(tDiffuse, uv);
    }`,
}
