// Матеріали: вовна, глина, метал і «намальоване» шейдером обличчя.
import {
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, DataTexture, RGBAFormat, RepeatWrapping,
  LinearFilter, LinearMipmapLinearFilter, Color, Vector2, Vector4,
} from 'three';

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Плитка з коротких вигнутих волокон. RG = нахил поверхні, B = світліше/темніше.
function fibreTexture(size = 512) {
  const rnd = random(7), h = new Float32Array(size * size);
  for (let s = 0; s < 11000; s++) {
    let x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI * 2;
    const bend = (rnd() - 0.5) * 0.35, level = 0.35 + rnd() * 0.65, len = 9 + rnd() * 12;
    for (let k = 0; k < len; k++) {
      const v = level * Math.sin((Math.PI * (k + 0.5)) / len);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const w = v * Math.exp(-(dx * dx + dy * dy) * 0.55);
        const id = ((x + dx + size) & (size - 1)) + ((y + dy + size) & (size - 1)) * size;
        h[id] = Math.max(h[id] * 0.985, w);
      }
      x = (x + Math.cos(a) + size) % size; y = (y + Math.sin(a) + size) % size; a += bend;
    }
  }
  const at = (x, y) => h[(x & (size - 1)) + (y & (size - 1)) * size];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (x + y * size) * 4;
    data[i] = 128 + 120 * Math.max(-1, Math.min(1, at(x + 1, y) - at(x - 1, y)));
    data[i + 1] = 128 + 120 * Math.max(-1, Math.min(1, at(x, y + 1) - at(x, y - 1)));
    data[i + 2] = 255 * Math.min(1, at(x, y));
    data[i + 3] = 255;
  }
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const FACE_PARS = /* glsl */`
uniform vec4 uLidA, uLidB;   // висота, нахил, вигин, нижня повіка
uniform vec2 uGaze;
uniform vec4 uMouth;         // центр, ширина, усмішка, нахил
uniform float uMouthOpen;
float fStroke(float d){ float w = fwidth(d) + 1e-5; return 1. - smoothstep(-w, w, d); }
// x = заглиблення, y = темне, z = відблиск, w = лінія повіки
vec4 fEye(vec2 p, vec4 lid, float side, float size){
  vec2 r = vec2(.56, .6) * size;
  float x = p.x * side;
  float up = lid.x + lid.y * x - lid.z * p.x * p.x;
  float lo = lid.w - lid.z * p.x * p.x;
  float d = (length(p / r) - 1.) * r.x;
  float region = max(max(d, p.y - up), lo - p.y);
  float closed = 1. - smoothstep(.03, .22, lid.x - lid.w);
  vec2 g = vec2(uGaze.x * .2, uGaze.y * .1);
  float pupil = (length((p - g) / (vec2(.31, .52) * size)) - 1.) * .31;
  vec2 q = p - g - vec2(-.1, .25) * size;
  q = mat2(.95, .3, -.3, .95) * q;
  float spark = (length(q / vec2(.075, .12)) - 1.) * .075;
  float line = max(abs(p.y - up) - .046, mix((length((p - vec2(0., .02)) / r) - 1.07) * r.x, abs(p.x) - r.x * .92, closed));
  float shown = 1. - smoothstep(.56, .64, lid.x - abs(lid.y) * .3);
  return vec4(region, max(max(pupil, region), -spark), max(spark, region), mix(9., line, max(shown, closed)));
}
float fSquare(vec2 p, vec2 b){ p = abs(p) - b; return max(p.x, p.y); }
float fSeg(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, e = b - a; return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.)); }
`;
const FACE_COLOR = /* glsl */`
float faceDent = 0.;
if (vRest.z > 0.) {
  float th = atan(vRest.x / 1.83, vRest.z / 1.6);
  vec2 p = vec2(th * 1.7, vRest.y);
  vec4 A = fEye(p - vec2(-.86, -.13), uLidA, -1., 1.), B = fEye(p - vec2(.84, -.13), uLidB, 1., .86);
  float hole = min(A.x, B.x);
  faceDent = -.035 * (1. - smoothstep(-.07, .05, hole));
  vec3 ink = vec3(.022, .014, .016);
  float inside = fStroke(hole);
  diffuseColor.rgb *= mix(1., .94, inside);
  diffuseColor.rgb *= 1. - .22 * inside * smoothstep(-.13, .0, hole);
  diffuseColor.rgb *= 1. - .16 * (1. - inside) * (1. - smoothstep(0., .1, hole));
  vec2 c = vec2(abs(p.x), p.y);
  float px = min(fSquare(c - vec2(1.83, -.08), vec2(.125, .1)), fSquare(c - vec2(2.08, -.29), vec2(.125, .1)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.27, .15, .32), fStroke(px) * .92);
  diffuseColor.rgb = mix(diffuseColor.rgb, ink, fStroke(min(A.y, B.y)));
  diffuseColor.rgb = mix(diffuseColor.rgb, ink * .8, fStroke(min(A.w, B.w)));
  vec2 n = vec2(abs(p.x - .02), p.y + .41);
  float nose = max(fSeg(n, vec2(0., .06), vec2(.052, -.055)) - .042, -(length(n - vec2(0., -.115)) - .04));
  diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.6, fStroke(nose));
  vec2 m = p - vec2(uMouth.x, -.86);
  float mx = m.x / uMouth.y, arc = uMouth.z * (mx * mx - .5) + uMouth.w * mx;
  float slope = (2. * uMouth.z * mx + uMouth.w) / uMouth.y;
  float dy = (m.y - arc) / sqrt(1. + slope * slope);
  float mouth = length(vec2(max(abs(m.x) - uMouth.y, 0.), dy)) - .023;
  float drop = uMouthOpen * (1. - mx * mx);
  mouth = min(mouth, max(abs(m.x) - uMouth.y, max(m.y - arc, arc - drop - m.y)));
  diffuseColor.rgb = mix(diffuseColor.rgb, ink, fStroke(mouth));
  float tongue = max(length((m - vec2(0., arc - uMouthOpen * 1.02)) / vec2(uMouth.y * .55, uMouthOpen * .42 + 1e-4)) - 1., arc - drop + .03 - m.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.3, .14, .33), fStroke(tongue) * step(.05, uMouthOpen));
  faceDent -= .02 * fStroke(min(mouth, nose));
}`;
const FACE_NORMAL = /* glsl */`{
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(faceDent) * r1 + dFdy(faceDent) * r2);
  normal = normalize(abs(det) * normal - g);
}`;

// Накладає волокна з трьох боків за «спокійними» координатами: без швів і без UV.
function textured(mat, tex, { scale = 0.42, bump = 0.5, speckle = 0.35, fuzz = 0, face = null, stitch = false }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uFib: { value: tex }, uFibK: { value: [scale, bump, speckle, fuzz] } }, face || {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRest; varying vec3 vRestN; varying vec3 vAx; varying vec3 vAy; varying vec3 vAz;
        ${stitch ? 'attribute vec2 aSew; varying vec2 vSew;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position; vRestN = normal;
        ${stitch ? 'vSew = aSew;' : ''}
        mat3 fibM = normalMatrix;
        #ifdef USE_SKINNING
          fibM = fibM * mat3(bindMatrixInverse * (skinWeight.x * getBoneMatrix(skinIndex.x) + skinWeight.y * getBoneMatrix(skinIndex.y)
            + skinWeight.z * getBoneMatrix(skinIndex.z) + skinWeight.w * getBoneMatrix(skinIndex.w)) * bindMatrix);
        #endif
        vAx = fibM[0]; vAy = fibM[1]; vAz = fibM[2];`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFib; uniform float uFibK[4];
        varying vec3 vRest; varying vec3 vRestN; varying vec3 vAx; varying vec3 vAy; varying vec3 vAz;
        ${stitch ? 'varying vec2 vSew;' : ''}
        vec3 fibG;
        ${face ? FACE_PARS : ''}`)
      .replace('#include <map_fragment>', `
        vec3 fw = pow(abs(normalize(vRestN)), vec3(4.)); fw /= fw.x + fw.y + fw.z;
        vec3 fp = vRest * uFibK[0];
        vec3 fx = texture2D(uFib, fp.zy).xyz, fy = texture2D(uFib, fp.xz + .37).xyz, fz = texture2D(uFib, fp.xy + .71).xyz;
        float fh = fx.z * fw.x + fy.z * fw.y + fz.z * fw.z;
        fx.xy -= .502; fy.xy -= .502; fz.xy -= .502;
        fibG = vec3(fy.x * fw.y + fz.x * fw.z, fx.y * fw.x + fz.y * fw.z, fx.x * fw.x + fy.y * fw.y) * uFibK[1];
        diffuseColor.rgb *= 1. + (fh - .55) * uFibK[2];
        ${stitch ? `if (vSew.x > -5.) {
          float dash = max(abs(vSew.x) - .034, abs(fract(vSew.y * 3.2) - .5) / 3.2 - .118);
          float on = (1. - smoothstep(-.008, .008, dash)) * step(.06, vSew.y) * step(vSew.y, 1.72);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .25, .5) * (.75 + fh * .4), on);
          fibG *= 1. - on * .6;
        }` : ''}
        ${face ? FACE_COLOR : ''}`)
      .replace('#include <normal_fragment_maps>', `
        ${face ? FACE_NORMAL : ''}
        { vec3 fg = vAx * fibG.x + vAy * fibG.y + vAz * fibG.z;
          normal = normalize(normal - (fg - normal * dot(fg, normal))); }`)
      .replace('#include <opaque_fragment>', `
        { float rim = 1. - saturate(dot(normal, normalize(vViewPosition)));
          outgoingLight += diffuseColor.rgb * uFibK[3] * rim * rim * rim * (.5 + fh); }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `fib${face ? 'F' : ''}${stitch ? 'S' : ''}`;
  return mat;
}

export function createMaterials() {
  const tex = fibreTexture();
  const std = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.9, vertexColors: true, ...o });
  const wool = (color, sheen) => new MeshPhysicalMaterial({
    color, roughness: 1, vertexColors: true, sheen: 0.55, sheenRoughness: 0.55, sheenColor: new Color(sheen), specularIntensity: 0.25,
  });
  const face = {
    uLidA: { value: new Vector4(0.57, 0.22, 0.5, -1) }, uLidB: { value: new Vector4(0.2, 0.34, 0, -1) },
    uGaze: { value: new Vector2(-1, 0) }, uMouth: { value: new Vector4(0.32, 0.2, 0.08, 0.1) }, uMouthOpen: { value: 0 },
  };
  return {
    face,
    hood: textured(wool('#54404d', '#a88a98'), tex, { bump: 1.2, speckle: 0.65, fuzz: 0.55 }),
    cloak: textured(wool('#5f5658', '#9a9090'), tex, { scale: 0.5, bump: 1.2, speckle: 0.7, fuzz: 0.45, stitch: true }),
    skull: textured(std('#e8d3c4', { roughness: 0.82 }), tex, { bump: 0.13, speckle: 0.07, face }),
    bone: textured(std('#e8d3c4', { roughness: 0.82 }), tex, { bump: 0.13, speckle: 0.07 }),
    boot: textured(std('#463a3e', { roughness: 0.68 }), tex, { bump: 0.14, speckle: 0.1 }),
    stone: textured(std('#a8958e', { roughness: 0.8 }), tex, { bump: 0.17, speckle: 0.12 }),
    pole: textured(std('#b093b4', { roughness: 0.75, vertexColors: false }), tex, { bump: 0.17, speckle: 0.12 }),
    blade: textured(std('#a59ea2', { roughness: 0.5, metalness: 0.75 }), tex, { scale: 0.7, bump: 0.2, speckle: 0.2 }),
    dark: new MeshStandardMaterial({ color: '#33292d', roughness: 0.9 }),
    glow: new MeshBasicMaterial({ color: '#efdcff', toneMapped: false }),
    lens: new MeshStandardMaterial({ color: '#8a55c0', emissive: '#9a55e0', emissiveIntensity: 0.9, roughness: 0.3 }),
    dispose() { tex.dispose(); for (const m of Object.values(this)) if (m && m.isMaterial) m.dispose(); },
  };
}
