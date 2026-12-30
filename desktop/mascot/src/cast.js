// The eight who can live in the island, in 3D. All of them are our own models built from simple bodies here, no files.
// One small renderer serves every face on the page and draws only while something moves.
import {
  ACESFilmicToneMapping, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight,
  LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PerspectiveCamera, PMREMGenerator, Quaternion, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const { PI, sin, cos, abs, min, max, exp } = Math;
const mat = (color, o = {}) => new MeshPhysicalMaterial({ color, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.75, ...o });
const METAL = { metalness: 1, roughness: 0.28, clearcoat: 0, envMapIntensity: 1.25 };
const put = (g, geo, m, [x = 0, y = 0, z = 0] = [], s = 1, r = [0, 0, 0]) => { const o = new Mesh(geo, m); o.position.set(x, y, z); if (Array.isArray(s)) o.scale.set(...s); else o.scale.setScalar(s); o.rotation.set(...r); g.add(o); return o; };
const ball = (r = 1, n = 40) => new SphereGeometry(r, n, Math.round(n * 0.7));
const lathe = (pts, n = 56) => new LatheGeometry(new CatmullRomCurve3(pts.map(([x, y]) => new Vector3(x, y, 0)), false, 'centripetal').getPoints(60).map((p) => new Vector2(max(0, p.x), p.y)), n);
const tube = (pts, r, n = 28) => new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), n, r, 14);

/* Each body returns where its face is: {at: [x, y, z], k: size, ink: colour of the eyes, glow: they shine, bend: how far the
   surface under the face curves away}. Bodies are about 2 units tall and stand around 0. */
const BODY = {
  sky(g) { // a hooded one: dark inside, only the eyes shine
    const cloth = mat('#5b4a92', { roughness: 0.78, clearcoat: 0, sheen: 1, sheenRoughness: 0.45, sheenColor: new Color('#b9a4ff') });
    put(g, lathe([[0, 1.06], [0.3, 1.0], [0.62, 0.74], [0.8, 0.3], [0.8, -0.2], [0.86, -0.62], [0.98, -0.98], [0.86, -1.04], [0, -1.02]]), cloth);
    put(g, new TorusGeometry(0.565, 0.115, 20, 56), cloth, [0, 0.12, 0.6], [1, 1.16, 1], [-0.1, 0, 0]);
    put(g, ball(0.56), mat('#0d0a14', { roughness: 0.35, clearcoat: 0.8 }), [0, 0.12, 0.4], [1, 1.14, 0.62]);
    put(g, ball(0.115), mat('#d9b27a', METAL), [0, -0.66, 0.84]);
    return { at: [0, 0.14, 0.755], k: 0.92, ink: '#ffe3ad', glow: true, bend: 0.3 };
  },
  eyes(g) { // a glass visor
    put(g, ball(0.98), mat('#e9e4dc', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 }), [0, 0, -0.06], [1, 0.94, 0.94]);
    put(g, new RoundedBoxGeometry(1.5, 0.96, 0.7, 8, 0.34), mat('#0b0c10', { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }), [0, 0.02, 0.56]);
    for (const s of [-1, 1]) put(g, new CylinderGeometry(0.2, 0.2, 0.14, 32), mat('#8f8a86', METAL), [s * 0.98, 0.02, -0.06], 1, [0, 0, PI / 2]);
    return { at: [0, 0.02, 0.925], k: 1.12, ink: '#d9f1ff', glow: true, bend: 0 };
  },
  moon(g) {
    const stone = mat('#e4d5b3', { roughness: 0.92, clearcoat: 0 }), low = mat('#c5b287', { roughness: 1, clearcoat: 0 });
    put(g, ball(0.95, 64), stone);
    for (const [a, b, r] of [[-0.95, 0.5, 0.2], [0.75, 0.75, 0.14], [1.0, -0.35, 0.23], [-0.7, -0.75, 0.16], [0.2, -1.0, 0.11], [-0.25, 0.95, 0.1]]) { // craters: a rim and a floor
      const d = new Vector3(sin(a) * cos(b), sin(b), cos(a) * cos(b)), q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d);
      const rim = put(g, new TorusGeometry(r, r * 0.17, 12, 32), stone, d.clone().multiplyScalar(0.935).toArray()); rim.quaternion.copy(q);
      const floor = put(g, ball(r, 24), low, d.clone().multiplyScalar(0.925).toArray(), [1, 1, 0.16]); floor.quaternion.copy(q);
    }
    put(g, new TorusGeometry(1.2, 0.035, 12, 90), mat('#cda86c', METAL), [0, 0, 0], [1, 1, 1], [1.28, 0.24, 0]);
    return { at: [0, 0.02, 0.945], k: 0.92, ink: '#3b2d18', bend: 0.45 };
  },
  owl(g) {
    const down = mat('#7d5b42', { roughness: 0.85, clearcoat: 0, sheen: 0.6, sheenColor: new Color('#e2b58c') }), pale = mat('#dcc4a2', { roughness: 0.85, clearcoat: 0 });
    put(g, lathe([[0, 0.92], [0.45, 0.86], [0.8, 0.5], [0.88, 0], [0.8, -0.55], [0.5, -0.95], [0, -1.02]]), down, [0, 0, 0], [1, 1, 0.9]);
    put(g, ball(0.62), pale, [0, -0.5, 0.33], [0.92, 0.84, 0.76]);
    for (const s of [-1, 1]) {
      put(g, lathe([[0, 0.42], [0.09, 0.2], [0.24, -0.12], [0, -0.2]], 24), down, [s * 0.52, 0.84, 0.08], 1, [0.1, 0, -s * 0.42]);
      put(g, ball(0.4), pale, [s * 0.345, 0.25, 0.56], [1, 1, 0.42], [0, s * 0.2, 0]);
      put(g, new TorusGeometry(0.355, 0.032, 12, 44), mat('#b98a4e', METAL), [s * 0.345, 0.25, 0.7], 1, [0, s * 0.2, 0]);
      put(g, ball(0.42), down, [s * 0.8, -0.3, 0.04], [0.42, 1.25, 0.8], [0, 0, s * 0.12]);
    }
    put(g, lathe([[0, 0.12], [0.1, 0.04], [0.07, -0.1], [0, -0.2]], 24), mat('#e0a04a', { roughness: 0.35 }), [0, 0.08, 0.8], 1, [-0.35, 0, 0]);
    return { at: [0, 0.25, 0.755], k: 1.18, ink: '#1c120b', bend: 0, mouth: false };
  },
  shroom(g) {
    const cap = mat('#a8402f', { roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.18 }), stem = mat('#eadcc4', { roughness: 0.75, clearcoat: 0 });
    put(g, lathe([[0, 0.3], [0.42, 0.26], [0.47, -0.1], [0.55, -0.6], [0.56, -0.9], [0.4, -1.03], [0, -1.04]]), stem);
    put(g, lathe([[0, 1.02], [0.45, 0.94], [0.88, 0.6], [1.08, 0.16], [1.0, 0.02], [0.8, 0.06], [0, 0.14]]), cap);
    put(g, new TorusGeometry(0.5, 0.07, 14, 48), stem, [0, 0.02, 0], [1, 1, 0.6], [PI / 2, 0, 0]);
    for (const [a, b, r] of [[0, 0.72, 0.15], [-0.85, 0.42, 0.17], [0.8, 0.36, 0.14], [0.45, 1.05, 0.1], [-1.7, 0.6, 0.15], [1.75, 0.6, 0.16], [-0.35, 1.2, 0.09]]) {
      const d = new Vector3(sin(a) * cos(b), sin(b), cos(a) * cos(b)); const spot = put(g, ball(r, 24), stem, [d.x * 1.04, 0.12 + d.y * 0.88, d.z * 1.04], [1, 1, 0.3]);
      spot.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(d.x, d.y * 1.25, d.z).normalize());
    }
    return { at: [0, -0.42, 0.535], k: 0.68, ink: '#3a2418', bend: 0.6 };
  },
  cactus(g) {
    const green = mat('#4b7f63', { roughness: 0.62, clearcoat: 0.25 }), clay = mat('#b0694a', { roughness: 0.85, clearcoat: 0 });
    const n = 16; // ribs
    const trunk = lathe([[0, 0.98], [0.28, 0.93], [0.47, 0.7], [0.52, 0.2], [0.5, -0.5], [0, -0.55]], 96), p = trunk.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z), front = max(0, cos(a)) ** 3, k = 1 + 0.055 * cos(a * n) * (1 - front); p.setX(i, x * k); p.setZ(i, z * k); }
    trunk.computeVertexNormals(); put(g, trunk, green);
    for (const [s, y, h] of [[-1, 0.08, 0.42], [1, -0.08, 0.5]]) { put(g, tube([[s * 0.42, y - 0.12, 0], [s * 0.74, y - 0.1, 0], [s * 0.84, y + 0.06, 0], [s * 0.84, y + h, 0]], 0.17), green); put(g, ball(0.17, 24), green, [s * 0.84, y + h, 0]); }
    put(g, lathe([[0, -0.5], [0.62, -0.5], [0.58, -0.75], [0.48, -1.04], [0, -1.05]]), clay); put(g, new TorusGeometry(0.62, 0.085, 16, 56), clay, [0, -0.52, 0], 1, [PI / 2, 0, 0]);
    for (let i = 0; i < 6; i++) put(g, ball(0.13, 20), mat('#dd8fa2', { roughness: 0.6 }), [sin(i * PI / 3) * 0.13, 1.02, cos(i * PI / 3) * 0.13], [1, 0.62, 1]);
    put(g, ball(0.085, 20), mat('#efc463'), [0, 1.08, 0]);
    return { at: [0, 0.28, 0.505], k: 0.68, ink: '#0f241a', bend: 0.7 };
  },
  lamp(g) {
    const brass = mat('#b58a52', METAL);
    put(g, lathe([[0, 0.56], [0.52, 0.52], [0.63, 0.2], [0.63, -0.45], [0.5, -0.72], [0, -0.74]]), mat('#ffb75e', { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, emissive: new Color('#ff8a24'), emissiveIntensity: 0.55 }));
    put(g, lathe([[0, 0.92], [0.2, 0.9], [0.34, 0.76], [0.66, 0.6], [0.68, 0.5], [0, 0.48]]), brass); put(g, lathe([[0, -0.66], [0.6, -0.68], [0.7, -0.84], [0.68, -0.98], [0, -1.0]]), brass);
    for (const a of [PI / 4, -PI / 4, PI * 0.75, -PI * 0.75]) put(g, new CylinderGeometry(0.038, 0.038, 1.24, 14), brass, [sin(a) * 0.68, -0.08, cos(a) * 0.68]);
    put(g, new TorusGeometry(0.26, 0.045, 14, 40), brass, [0, 1.08, 0]);
    return { at: [0, -0.1, 0.635], k: 0.78, ink: '#4a2408', bend: 0.6 };
  },
  cloud(g) {
    const m = mat('#e8edf5', { roughness: 0.7, clearcoat: 0.15, sheen: 0.5, sheenColor: new Color('#9db7e8') });
    for (const [x, y, z, r] of [[0, 0.12, 0, 0.8], [-0.66, -0.2, 0, 0.55], [0.68, -0.16, 0, 0.58], [-0.36, 0.42, -0.1, 0.52], [0.42, 0.46, -0.1, 0.46], [0, -0.36, 0.05, 0.6], [-0.4, -0.42, 0.08, 0.42], [0.42, -0.42, 0.08, 0.44]]) put(g, ball(r), m, [x, y, z], [1, 0.95, 0.9]);
    return { at: [0, 0.0, 0.745], k: 0.98, ink: '#27344e', bend: 0.35 };
  },
};
export const CAST = Object.keys(BODY);

/* ---------- a face: every part is always there, a mood only says how much of it is seen ---------- */
//                eyes open, wide, smiling arcs (1) or lids (-1), mouth curve, round mouth, brow, look up, dots
const MOOD = {
  calm: { open: 1, wide: 1 }, look: { open: 1.06, wide: 1.08, smile: 0.8 }, think: { open: 0.86, wide: 1, up: 1, dots: 1 }, glad: { arc: 1, smile: 1.25 },
  alarm: { open: 1.2, wide: 1.25, o: 1 }, ask: { open: 1.08, wide: 1, brow: 1 }, music: { arc: 1, smile: 0.9 }, sleep: { arc: -1 },
};
const KEYS = ['open', 'wide', 'arc', 'smile', 'o', 'brow', 'up', 'dots'];

class One {
  constructor(id) {
    this.root = new Group(); this.body = new Group(); this.root.add(this.body);
    const f = this.f = BODY[id](this.body), ink = f.glow ? new MeshBasicMaterial({ color: new Color(f.ink).multiplyScalar(1.25) }) : mat(f.ink, { roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 });
    const F = this.face = new Group(); F.position.set(...f.at); F.scale.setScalar(f.k); this.body.add(F);
    const side = (s) => { const g = new Group(); g.position.set(s * 0.3, 0, -f.bend * 0.09 / f.k); g.rotation.y = s * f.bend * 0.55; F.add(g); return g; };
    this.eyes = [-1, 1].map((s) => {
      const g = side(s), open = put(g, new CapsuleGeometry(0.105, 0.17, 10, 24), ink, [], [1, 1, 0.42]);
      const shine = f.glow ? null : put(open, ball(0.036, 14), new MeshBasicMaterial({ color: '#ffffff' }), [-0.035, 0.09, 0.105]);
      const arc = put(g, new TorusGeometry(0.135, 0.04, 14, 30, PI), ink, [0, -0.05, 0.02]);
      return { g, open, arc, shine, s };
    });
    this.smile = put(F, new TorusGeometry(0.115, 0.032, 14, 30, PI), ink, [0, -0.24, 0.03], 1, [0, 0, PI]);
    this.round = put(F, ball(0.085, 20), ink, [0, -0.33, 0.01], [1, 1.15, 0.45]);
    this.brow = put(F, new CapsuleGeometry(0.03, 0.2, 6, 14), ink, [-0.31, 0.31, 0.02], 1, [0, 0, PI / 2 - 0.35]);
    this.dots = [0, 1, 2].map((i) => put(this.root, ball(0.075, 16), new MeshBasicMaterial({ color: '#cdb6ee' }), [(i - 1) * 0.26, 1.28, 0.2]));
    if (f.mouth === false) { this.smile.visible = this.round.visible = false; this.noMouth = true; }
  }
  pose(p, t, mood) {
    const { v } = p, blink = p.blink, r = this.body.rotation;
    r.y = p.x * 0.62; r.x = p.y * 0.42 - v.up * 0.16; r.z = p.x * -0.05; this.body.position.set(0, 0, 0); this.body.scale.setScalar(1);
    if (mood === 'music') { r.z += sin(t * 5.6) * 0.13; this.body.position.y = abs(sin(t * 5.6)) * 0.06; }
    else if (mood === 'alarm') r.z += sin(t * 38) * 0.06;
    else if (mood === 'sleep') { const b = sin(t * 1.7); r.x += 0.16; this.body.scale.set(1 - b * 0.012, 1 + b * 0.02, 1); }
    if (p.hop > 0) { const k = p.hop, u = sin((1 - k) * PI); this.body.position.y += u * 0.24; this.body.scale.y *= 1 + sin((1 - k) * PI * 2) * 0.07; }
    if (p.turn > 0) r.y += (1 - (1 - p.turn) ** 3) * PI * 2; // a new one turns round once
    const seen = 1 - abs(v.arc);
    for (const { g, open, arc, s } of this.eyes) {
      g.position.x = s * 0.3 + p.x * 0.055; g.position.y = p.y * -0.05 + v.up * 0.05;
      const lid = v.brow && s > 0 ? 1 - v.brow * 0.34 : 1;
      open.scale.set(max(0.001, v.wide * seen ** 0.4), max(0.04, v.open * lid * (1 - blink) * seen), 0.42); open.visible = seen > 0.06;
      arc.visible = abs(v.arc) > 0.06; arc.scale.set(1, v.arc, 0.6); arc.position.y = v.arc > 0 ? -0.05 : 0.04;
    }
    if (!this.noMouth) { this.smile.visible = v.smile > 0.06; this.smile.scale.set(max(0.01, v.smile) ** 0.5, max(0.01, v.smile) * 0.8, 0.6); this.round.visible = v.o > 0.06; this.round.scale.set(v.o, v.o * 1.15, v.o * 0.45); }
    this.brow.visible = v.brow > 0.06; this.brow.scale.setScalar(max(0.01, v.brow));
    this.dots.forEach((d, i) => { d.visible = v.dots > 0.06; d.scale.setScalar(max(0.01, v.dots) * (0.72 + 0.4 * max(0, sin(t * 5 - i * 0.9)))); d.position.y = 1.2 + 0.09 * max(0, sin(t * 5 - i * 0.9)); });
  }
}

/* ---------- one renderer for all ---------- */
let R = null, broken = false;
const built = new Map();
function studio() {
  if (R || broken) return R;
  try {
    const gl = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    gl.setPixelRatio(1); gl.outputColorSpace = SRGBColorSpace; gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 0.98;
    const scene = new Scene(), pm = new PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), 0.05).texture; pm.dispose(); scene.environmentIntensity = 0.5;
    const key = new DirectionalLight('#fff1dd', 2.7), rim = new DirectionalLight('#9fb8ff', 2.4); key.position.set(-2.4, 3.2, 3.6); rim.position.set(2.8, 1.6, -2.6);
    scene.add(key, rim, new HemisphereLight('#dfe8ff', '#3a2a22', 0.5));
    const cam = new PerspectiveCamera(24, 1, 0.1, 30); cam.position.set(0, 0.16, 6.5); cam.lookAt(0, 0.06, 0);
    R = { gl, scene, cam, size: 0 };
    gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); }); gl.domElement.addEventListener('webglcontextrestored', () => alive.forEach((a) => a.wake()));
  } catch { broken = true; }
  return R;
}
const alive = new Set();
let raf = 0, last = 0;
function loop(now) {
  raf = 0; const dt = min(0.05, (now - last) / 1000 || 0.016); last = now; let more = false;
  for (const a of alive) if (a.busy) { a.step(dt, now / 1000); more ||= a.busy; }
  if (more) raf = requestAnimationFrame(loop);
}
const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
const near = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));

/** One living head on its own canvas. `zoom` 1 fits the whole body with room for a hop. */
export class Head {
  constructor(size, id = 'sky', zoom = 1) {
    this.el = document.createElement('canvas'); this.size = size; this.zoom = zoom;
    const px = this.px = Math.round(size * max(2, min(3, globalThis.devicePixelRatio || 1))); this.el.width = this.el.height = px; this.el.style.cssText = `display:block;width:100%;height:100%`;
    this.g = this.el.getContext('2d'); this.id = id; this.mood = 'calm'; this.to = { x: 0, y: 0 }; this.p = { x: 0, y: 0, blink: 0, hop: 0, turn: 0, v: {} }; for (const k of KEYS) this.p.v[k] = MOOD.calm[k] || 0;
    this.calm = false; alive.add(this); this.nextBlink(); this.wake();
  }
  static get ok() { return !!studio(); }
  drop() { alive.delete(this); clearTimeout(this.bt); }
  wake() { this.busy = true; this.still = 0; kick(); }
  nextBlink() { this.bt = setTimeout(() => { if (!document.hidden && !this.calm && MOOD[this.mood]?.open) { this.b0 = performance.now(); this.wake(); } this.nextBlink(); }, 2600 + Math.random() * 4200); }
  set(id, mood = 'calm') {
    if (!BODY[id]) id = 'sky'; if (!MOOD[mood]) mood = 'calm'; if (id === this.id && mood === this.mood) return;
    if (id !== this.id && !this.calm) this.p.turn = 1; if (mood === 'glad' && this.mood !== 'glad' && !this.calm) this.p.hop = 1;
    this.id = id; this.mood = mood; this.wake();
  }
  look(x, y) { if (abs(x - this.to.x) + abs(y - this.to.y) < 0.012) return; this.to = { x, y }; this.wake(); }
  step(dt, t) {
    const p = this.p, m = MOOD[this.mood]; let moving = 0;
    for (const k of KEYS) { const was = p.v[k]; p.v[k] = near(was, m[k] || 0, 13, dt); moving += abs(p.v[k] - (m[k] || 0)); }
    p.x = near(p.x, this.to.x, 9, dt); p.y = near(p.y, this.to.y, 9, dt); moving += abs(p.x - this.to.x) + abs(p.y - this.to.y);
    p.hop = max(0, p.hop - dt * 1.7); p.turn = max(0, p.turn - dt * 1.5); moving += p.hop + p.turn;
    const b = (performance.now() - (this.b0 || -1e9)) / 170; p.blink = b < 1 ? sin(b * PI) : 0; moving += p.blink;
    const loops = !this.calm && /think|music|alarm|sleep/.test(this.mood);
    if (loops) { this.lag = !this.lag; if (this.lag && moving < 0.02) return; } // a swaying head is fine at half the frames
    this.draw(this.calm ? 0 : t);
    if (!loops && moving < 0.004) { if (++this.still > 2) this.busy = false; } else this.still = 0;
    if (document.hidden) this.busy = false;
  }
  draw(t) {
    const r = studio(); if (!r) return;
    let one = built.get(this.id); if (!one) { one = new One(this.id); built.set(this.id, one); r.scene.add(one.root); }
    for (const x of built.values()) x.root.visible = x === one;
    one.pose(this.p, t, this.mood);
    if (r.size !== this.px) { r.size = this.px; r.gl.setSize(this.px, this.px, false); }
    if (r.cam.zoom !== this.zoom) { r.cam.zoom = this.zoom; r.cam.updateProjectionMatrix(); }
    r.gl.render(r.scene, r.cam); this.g.clearRect(0, 0, this.px, this.px); this.g.drawImage(r.gl.domElement, 0, 0);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) alive.forEach((a) => a.wake()); });
