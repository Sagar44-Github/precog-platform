// The one material behind every host, device, room and prop in the console. It is a normal lit three.js material
// (PBR, or Phong from the Graphics tab) whose shader is extended to read what world/kit.js wrote into the vertices:
// the surface (painted body, dark plastic, metal, paper, floor, glow, LED, screen, light wave) and the motion (spin,
// bob, sway, slide...). Blinking, screen contents and movement are computed on the GPU from one clock, so an animated
// model costs the same as a still one. Colours arrive as uniforms read from the CSS tokens.
//
// Per host (instanced attribute aState): x = tint toward the state colour, y = alarm (compromised), z = powered down
// (contained), w = selected or hovered. The instance colour is the accent: zone colour, or the state colour. Rooms
// (world/rooms.js) are one mesh for the whole city: their accent is a vertex colour, and aZone + uShift let Arrange mode
// drag one room without rebuilding the rest.
import * as THREE from 'three'

const HASH = /* glsl */ `
  float mHash(float n) { return fract(sin(n * 127.1 + 0.7) * 43758.5453); }
`

// A wall sinks to its low height as uWall goes from 1 to 0 (see WALLS in world/rooms.js).
const SINK = /* glsl */ `float wSide = floor(aWall); float wLow = fract(aWall) * 10.0; if (wSide > 0.5 && transformed.y > wLow) transformed.y = wLow + (transformed.y - wLow) * uWall[int(wSide + 0.5)];`

const VERTEX_HEAD = /* glsl */ `
  attribute vec4 aPart; attribute vec4 aMove; attribute vec3 aPivot;
  #ifdef MODEL_INSTANCED
    attribute vec4 aState;
  #else
    uniform vec4 uState; uniform float uSeed;
  #endif
  #ifdef MODEL_ROOM
    attribute float aZone; attribute float aWall; uniform vec2 uShift[MODEL_ZONES]; uniform float uWall[5];
  #endif
  uniform float uTime;
  varying vec4 vPart; varying vec4 vState; varying vec2 vFace; varying vec3 vLocal; varying float vSeed;
  ${HASH}
  mat2 mTurn(float a) { float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }
  // Angle of the part's rotation, by motion type: 1 spin, 3 spin + bob, 4 sway, 7 fan (around the axis facing us).
  float mAngle(float mode, float t) { return mode > 3.5 && mode < 4.5 ? sin(t * aMove.y + aMove.w) * aMove.z : t * aMove.y + aMove.w; }
  void mMoveNormal(inout vec3 n, float t) {
    float m = aMove.x;
    if (m > 0.5 && m < 1.5 || m > 2.5 && m < 4.5) n.xz = mTurn(mAngle(m, t)) * n.xz;
    else if (m > 6.5 && m < 7.5) n.xy = mTurn(mAngle(m, t)) * n.xy;
  }
  void mMovePoint(inout vec3 p, float t) {
    float m = aMove.x;
    if (m < 0.5) return;
    vec3 q = p - aPivot;
    if (m < 1.5 || m > 2.5 && m < 4.5) q.xz = mTurn(mAngle(m, t)) * q.xz;
    if (m > 1.5 && m < 3.5) q.y += sin(t * (m < 2.5 ? aMove.y : 1.3) + aMove.w) * aMove.z;
    if (m > 4.5 && m < 5.5) q.z += (0.5 - 0.5 * cos(t * aMove.y + aMove.w)) * aMove.z;
    if (m > 5.5 && m < 6.5) q.y += (0.5 - 0.5 * cos(t * aMove.y + aMove.w)) * aMove.z;
    if (m > 6.5 && m < 7.5) q.xy = mTurn(mAngle(m, t)) * q.xy;
    if (m > 7.5 && m < 8.5) q.z += fract(t * aMove.y + aMove.w) * aMove.z;
    if (m > 8.5) { float k = fract(t * aMove.y + aMove.w); q *= smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.82, 1.0, k)); q.y += (1.0 - k) * aMove.z; }
    p = aPivot + q;
  }
`

const FRAGMENT_HEAD = /* glsl */ `
  uniform vec3 uBody; uniform vec3 uDark; uniform vec3 uMetal; uniform vec3 uPaper; uniform vec3 uFloor; uniform vec3 uInk; uniform vec3 uBrick; uniform vec3 uHazard;
  uniform float uGlow; uniform float uFill; uniform float uSolid; uniform float uTime;
  #if !defined(MODEL_INSTANCED) && !defined(MODEL_ROOM)
    uniform vec3 uAccent;
  #endif
  varying vec4 vPart; varying vec4 vState; varying vec2 vFace; varying vec3 vLocal; varying float vSeed;
  ${HASH}
  vec3 mAccent() {
    #if defined(MODEL_INSTANCED) || defined(MODEL_ROOM)
      return vColor.rgb;
    #else
      return uAccent;
    #endif
  }
  float mClock() { return uTime * (1.0 - step(0.5, vState.z)) + vSeed * 40.0; }
  float mBox(vec2 p, vec2 c, vec2 h) { vec2 w = fwidth(p) * 0.8 + 1e-5; vec2 m = 1.0 - smoothstep(-w, w, abs(p - c) - h); return m.x * m.y; }
  float mLines(vec2 p, float s, float w) { vec2 g = abs(fract(p / s - 0.5) - 0.5) * s; vec2 f = fwidth(p) + 1e-5; vec2 m = 1.0 - smoothstep(vec2(w), vec2(w) + f, g); return max(m.x, m.y) * clamp(1.6 - max(f.x, f.y) * 9.0 / s, 0.0, 1.0); }

  // A small working display: text rows that scroll and a live bar chart. An alarm shows a warning triangle, a
  // contained host a padlock, so the state reads without colour.
  float mScreen(vec2 uv, float t) {
    float far = clamp(fwidth(uv.y) * 14.0, 0.0, 1.0);
    if (vState.y > 0.5) {
      vec2 p = (uv - vec2(0.5, 0.46)) * vec2(1.6, 1.0);
      float tri = max(abs(p.x) * 0.87 + p.y * 0.5, -p.y) - 0.2;
      float w = fwidth(tri) + 1e-5;
      float sign = 1.0 - smoothstep(-w, w, tri);
      float bang = max(mBox(p, vec2(0.0, 0.03), vec2(0.022, 0.09)), mBox(p, vec2(0.0, -0.115), vec2(0.022, 0.022)));
      float flash = 0.65 + 0.35 * step(0.5, fract(uTime * 1.6));
      return max(0.16 + 0.1 * step(0.5, fract(uv.y * 16.0 + uTime)), sign * (1.0 - bang)) * flash;
    }
    if (vState.z > 0.5) {
      vec2 p = (uv - 0.5) * vec2(1.6, 1.0);
      float body = mBox(p, vec2(0.0, -0.1), vec2(0.17, 0.13));
      float r = abs(length(p - vec2(0.0, 0.05)) - 0.11) - 0.025;
      float shackle = (1.0 - smoothstep(-0.008, 0.008, r)) * step(0.03, p.y);
      return 0.08 + 0.8 * max(body, shackle);
    }
    float ink = mBox(uv, vec2(0.5, 0.925), vec2(0.45, 0.02)) * 0.4;
    float y = (uv.y - 0.08) / 0.76;
    float row = floor(y * 8.0);
    float id = row - floor(t * 0.9);
    float fy = fract(y * 8.0);
    float indent = floor(mHash(id * 1.7 + vPart.z) * 3.0) * 0.045;
    float len = 0.12 + 0.27 * mHash(id * 3.1 + vPart.z * 7.0);
    float text = step(0.0, y) * step(y, 1.0) * step(0.26, fy) * step(fy, 0.7) * step(0.06 + indent, uv.x) * step(uv.x, 0.06 + indent + len);
    ink += text * (0.5 + 0.5 * mHash(id * 5.3));
    float bx = (uv.x - 0.57) / 0.37;
    float b = floor(bx * 6.0);
    float h = 0.18 + 0.62 * (0.5 + 0.5 * sin(t * (0.5 + mHash(b + vPart.z)) + b * 1.9 + vPart.z * 20.0));
    ink += step(0.0, bx) * step(bx, 1.0) * step(0.22, fract(bx * 6.0)) * step(0.1, uv.y) * step(uv.y, 0.1 + h * 0.72) * 0.85;
    return 0.1 + mix(ink, 0.32, far);
  }
  // Floors: 1 carpet tiles, 2 raised data-centre floor, 3 concrete, 4 polished stone, 5 steel plate.
  vec3 mFloorColor(vec3 base, vec3 accent) {
    vec2 p = vLocal.xz;
    float k = vPart.z;
    if (k < 0.5) return base;
    if (k < 1.5) { vec2 c = floor(p / 1.1); return base * (0.93 + 0.14 * mod(c.x + c.y, 2.0)) * (1.0 - 0.22 * mLines(p, 1.1, 0.012)); }
    if (k < 2.5) {
      vec2 c = floor(p / 0.8 + 0.5); float vent = step(0.72, mHash(c.x * 3.1 + c.y * 7.7));
      vec2 d = fract(p / 0.1) - 0.5; float hole = (1.0 - smoothstep(0.14, 0.2, length(d))) * vent * clamp(1.4 - fwidth(p.x) * 26.0, 0.0, 1.0);
      return base * (1.0 - 0.45 * hole) * (1.0 - 0.5 * mLines(p + 0.4, 0.8, 0.014));
    }
    if (k < 3.5) return base * (0.94 + 0.08 * mHash(floor(p.x * 2.1) + floor(p.y * 2.1) * 31.0)) * (1.0 - 0.3 * mLines(p, 2.4, 0.016));
    if (k < 4.5) return mix(base * (1.0 - 0.25 * mLines(p, 1.6, 0.012)), accent, 0.0);
    vec2 h = abs(fract(vec2(p.x + p.y, p.x - p.y) * 2.2) - 0.5);
    return base * (0.9 + 0.2 * step(0.36, max(h.x, h.y)) * clamp(1.3 - fwidth(p.x) * 12.0, 0.0, 1.0));
  }
  // Brickwork in the model's own space: courses of 0.17, half-brick offset, pale joints.
  vec3 mBrick(float tone) {
    vec3 n = abs(cross(dFdx(vLocal), dFdy(vLocal)));
    vec2 p = n.y > max(n.x, n.z) ? vLocal.xz : n.x > n.z ? vLocal.zy : vLocal.xy;
    float row = floor(p.y / 0.17); vec2 b = vec2(p.x / 0.42 + mod(row, 2.0) * 0.5, p.y / 0.17); vec2 id = floor(b); vec2 f = fract(b);
    vec2 w = fwidth(b) + 1e-5; vec2 e = smoothstep(vec2(0.03, 0.07) - w * 0.5, vec2(0.03, 0.07) + w, min(f, 1.0 - f));
    float far = clamp(max(w.x, w.y) * 2.2, 0.0, 1.0);
    vec3 c = uBrick * tone * (0.82 + 0.36 * mHash(id.x * 3.7 + id.y * 11.3));
    return mix(mix(uBrick * 0.42, c, e.x * e.y), uBrick * tone * 0.88, far);
  }
`

const FRAGMENT_COLOR = /* glsl */ `
  float mKind = floor(vPart.x + 0.5);
  vec3 mAcc = mAccent();
  {
    vec3 c;
    if (mKind < 0.5) c = mix(uBody, mAcc, vState.x * 0.55) * vPart.y * (1.0 + 0.3 * vState.w);
    else if (mKind < 1.5) c = mix(uDark, mAcc, vState.x * 0.18) * vPart.y;
    else if (mKind > 5.5 && mKind < 6.5) c = uMetal * vPart.y;
    else if (mKind > 6.5 && mKind < 7.5) c = uPaper * vPart.y;
    else if (mKind > 10.5) c = mix(uDark, uHazard, step(0.5, fract((vLocal.x + vLocal.y + vLocal.z) * 1.5))) * vPart.y;
    else if (mKind > 9.5) c = mAcc * vPart.y;
    else if (mKind > 8.5) c = mBrick(vPart.y);
    else if (mKind > 7.5) c = mFloorColor(mix(uFloor, mAcc, 0.06) * vPart.y, mAcc);
    else if (mKind > 3.5 && mKind < 4.5) c = mix(uDark * 0.6, uInk, uSolid);
    else c = mix(uDark, mAcc, 0.35 + 0.6 * uSolid);
    diffuseColor.rgb *= c;
  }
`

const FRAGMENT_EMISSIVE = /* glsl */ `
  {
    float t = mClock();
    float e = 0.0;
    if (mKind > 1.5 && mKind < 2.5) e = vPart.w;
    else if (mKind > 2.5 && mKind < 3.5) {
      float slow = step(0.3, fract(t * (0.3 + mHash(vPart.z * 13.0) * 0.9) + vPart.z * 5.3));
      e = vPart.w * mix(0.12 + 1.1 * slow, 1.6 * step(0.5, fract(uTime * 2.0)), step(0.5, vState.y));
    } else if (mKind > 3.5 && mKind < 4.5) e = vPart.w * mScreen(vFace, t);
    else if (mKind > 4.5 && mKind < 5.5) e = vPart.w * (0.3 + 1.0 * pow(max(0.0, sin((t * 0.55 - vPart.z) * 6.2831)), 3.0));
    if (vState.z > 0.5 && !(mKind > 3.5 && mKind < 4.5)) e *= 0.45;
    e *= 1.0 + 0.35 * vState.w;
    // diffuse is white except in the specular-only debug view.
    totalEmissiveRadiance = mAcc * e * uGlow * diffuse + diffuseColor.rgb * uFill;
    // Selected or hovered: a light rim along the outline.
    if (vState.w > 0.01) totalEmissiveRadiance += mix(mAcc, vec3(1.0), 0.4) * pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 3.0) * 0.55 * vState.w;
  }
`

const ROUGHNESS = /* glsl */ `
  float roughnessFactor = roughness;
  if (mKind > 0.5 && mKind < 1.5) roughnessFactor = 0.42;
  else if (mKind > 1.5 && mKind < 5.5) roughnessFactor = 0.25;
  else if (mKind > 5.5 && mKind < 6.5) roughnessFactor = 0.3;
  else if (mKind > 6.5) roughnessFactor = mKind > 7.5 && mKind < 8.5 && vPart.z > 3.5 && vPart.z < 4.5 ? 0.35 : 0.85;
`

const METALNESS = /* glsl */ `
  float metalnessFactor = metalness;
  if (mKind > 5.5 && mKind < 6.5) metalnessFactor = max(metalness, 0.65);
  else if (mKind > 0.5) metalnessFactor = 0.0;
`

/** The uniforms every model material of one world shares: the clock and the token colours. */
export function modelUniforms(colors, theme) {
  const m = theme.model
  return {
    uTime: { value: 0 },
    uBody: { value: colors.hostBody.clone() },
    uDark: { value: colors.hostDark.clone() },
    uMetal: { value: colors.hostTrim.clone() },
    uPaper: { value: colors.hostPaper.clone() },
    uFloor: { value: colors.floor.clone() },
    uInk: { value: colors.screen.clone() },
    uBrick: { value: colors.brick.clone() },
    uHazard: { value: colors.hazard.clone() },
    uGlow: { value: m.glow },
    uFill: { value: m.fill },
    uSolid: { value: theme.glow ? 0 : 1 },
  }
}

/**
 * Builds the material. shared: modelUniforms(). kind 'instanced' is for an InstancedMesh (needs the aState attribute);
 * 'single' for one mesh, which takes accent, state and seed from its own uniforms (material.userData.own); 'room' for
 * the merged rooms (vertex colours as accent, aZone and shift: one vec2 per zone, walls: how high each side stands).
 */
export function modelMaterial(shared, theme, { model = 'pbr', kind = 'instanced', accent = null, seed = 0, shift = null, walls = null } = {}) {
  const instanced = kind === 'instanced'
  const room = kind === 'room'
  const host = theme.host
  const material = model === 'phong'
    ? new THREE.MeshPhongMaterial({ specular: new THREE.Color(0.35, 0.38, 0.42), shininess: 60 })
    : new THREE.MeshStandardMaterial({ metalness: host.metalness, roughness: host.roughness, envMapIntensity: host.envMapIntensity })
  material.defines = { ...(material.defines || {}), ...(instanced ? { MODEL_INSTANCED: '' } : {}), ...(room ? { MODEL_ROOM: '', MODEL_ZONES: shift.length } : {}) }
  if (room) material.vertexColors = true
  const own = instanced ? {} : { uAccent: { value: (accent || new THREE.Color(1, 1, 1)).clone() }, uState: { value: new THREE.Vector4(0, 0, 0, 0) }, uSeed: { value: seed }, ...(room ? { uShift: { value: shift }, uWall: { value: walls } } : {}) }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #ifdef MODEL_INSTANCED
          vState = aState; vSeed = mHash(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71);
        #else
          vState = uState; vSeed = uSeed;
        #endif
        vPart = aPart; vFace = uv; vLocal = position;
        float mTime = uTime * (1.0 - step(0.5, vState.z)) + vSeed * 40.0;
        mMoveNormal(objectNormal, mTime);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mMovePoint(transformed, mTime);
        #ifdef MODEL_ROOM
          ${SINK}
          transformed.xz += uShift[int(aZone + 0.5)];
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', `#include <color_pars_fragment>\n${FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <metalnessmap_fragment>', METALNESS)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_EMISSIVE}`)
  }
  material.customProgramCacheKey = () => `model-${model}-${kind}`
  material.userData.own = own
  material.userData.base = { color: material.color.clone(), specular: material.specular?.clone(), metalness: material.metalness, roughness: material.roughness, envMapIntensity: material.envMapIntensity }
  return material
}

/** Glass for the rooms' walls: clear in the middle, brighter toward grazing angles. Shifts with its zone like the rooms. */
export function glassMaterial(color, theme, shift, walls) {
  const material = new THREE.ShaderMaterial({
    defines: { MODEL_ZONES: shift.length },
    uniforms: { uColor: { value: color.clone() }, uAlpha: { value: theme.model.glass }, uShift: { value: shift }, uWall: { value: walls } },
    vertexShader: /* glsl */ `
      attribute float aZone; attribute float aWall; uniform vec2 uShift[MODEL_ZONES]; uniform float uWall[5]; varying vec3 vN; varying vec3 vV; varying float vH;
      void main() { vH = uv.y; vec3 transformed = position; ${SINK} transformed.xz += uShift[int(aZone + 0.5)]; vec4 mv = modelViewMatrix * vec4(transformed, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; varying float vH;
      void main() {
        float grazing = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
        gl_FragColor = vec4(uColor, uAlpha * (0.45 + 1.6 * grazing));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  })
  return material
}
