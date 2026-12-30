// Речі для нових анімацій: пальма, вудка, сніжки, навушники. Кожна збирається, коли знадобиться вперше, і зникає разом з рухом.
import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, SphereGeometry, CylinderGeometry, BoxGeometry, TorusGeometry, IcosahedronGeometry,
  CircleGeometry, TubeGeometry, CatmullRomCurve3, Vector3, BufferGeometry, Float32BufferAttribute, DoubleSide, ExtrudeGeometry, Shape,
} from 'three';

const { sin, cos, PI, min, max, abs } = Math;
const TAU = PI * 2;
const COLORS = { lilac: '#b79be0', peach: '#f0b486', cream: '#f3e6d8', wood: '#8a6248' };
const clamp = (v) => min(1, max(0, v));

export function createProps(parts) { // parts: { root, head, palm }
  const mats = new Map();
  const mat = (color, o = {}) => { const key = color + JSON.stringify(o); if (!mats.has(key)) mats.set(key, new MeshStandardMaterial({ color, roughness: 0.85, ...o })); return mats.get(key); };
  const flat = (color) => { const key = `flat${color}`; if (!mats.has(key)) mats.set(key, new MeshBasicMaterial({ color, toneMapped: false })); return mats.get(key); };
  const add = (g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const q = new Mesh(geo, m); q.position.set(x, y, z); q.rotation.set(rx, ry, rz); q.castShadow = q.receiveShadow = true; g.add(q); return q; };
  const curve = (pts) => new CatmullRomCurve3(pts.map((p) => new Vector3(...p)));
  const tube = (g, pts, r, m, n = 28) => add(g, new TubeGeometry(curve(pts), n, r, 10), m);
  const page = (color) => {
    const q = new Group(), box = (w, h, d, r) => { const s = new Shape(), a = w / 2 - r, b = h / 2 - r; s.absarc(a, b, r, 0, PI / 2); s.absarc(-a, b, r, PI / 2, PI); s.absarc(-a, -b, r, PI, PI * 1.5); s.absarc(a, -b, r, PI * 1.5, TAU); return new ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 5 }); };
    add(q, box(1.7, 2.15, 0.12, 0.14), mat(color));
    for (let i = 0; i < 4; i++) add(q, box(i ? 1.15 - (i % 2) * 0.25 : 0.8, 0.1, 0.02, 0.04), mat(i ? '#c8b3a4' : '#7c5bb0'), i ? -0.05 : -0.2, 0.6 - i * 0.38, 0.12);
    return q;
  };

  // листок пальми: смуга, складена вздовж жилки, з зубчастим краєм
  const frond = (len, drop, wide) => {
    const n = 15, v = [], ix = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n, x = len * (k - 0.12 * k * k), y = len * (0.36 * k - drop * k * k), w = wide * sin(PI * min(1, k * 0.92 + 0.06)) * (i % 2 ? 1 : 0.66);
      v.push(x, y, 0, x + w * 0.3, y - w * 0.42, w, x + w * 0.3, y - w * 0.42, -w);
      if (i) { const a = (i - 1) * 3, b = i * 3; ix.push(a, a + 1, b, a + 1, b + 1, b, a, b, a + 2, a + 2, b, b + 2); }
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  };

  const make = {
    // острівець з пальмою: пісок, хвиля, кокоси, окуляри й напій
    palm(g) {
      const sand = add(g, new SphereGeometry(1, 40, 14, 0, TAU, 0, PI / 2), mat('#ecca92', { roughness: 1 }), 0.1, -0.02, -0.2); sand.scale.set(6.9, 0.5, 3.5);
      const foam = add(g, new TorusGeometry(1, 0.03, 8, 60), mat('#dff4f6', { roughness: 0.4 }), 0.1, 0.05, -0.2, PI / 2); foam.castShadow = false;
      const trunk = curve([[5.6, 0.1, -1.5], [6.1, 4.2, -1.6], [5.4, 9, -1.7], [3.5, 13.6, -1.8]]);
      for (let i = 0; i < 15; i++) { // стовбур з кілець
        const k = i / 14.4, p = trunk.getPoint(k), t = trunk.getTangent(k), r = 0.56 - k * 0.22, c = add(g, new CylinderGeometry(r * 1.12, r * 0.86, 1.08, 14), mat(i % 2 ? '#9a6d4d' : '#ab7b58'), p.x, p.y, p.z);
        c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), t);
      }
      const crown = new Group(); crown.position.set(3.35, 14, -1.8); g.add(crown);
      const leaves = [];
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + 0.35, side = cos(a), leaf = new Group(); // праворуч місця менше: там листки коротші
        add(leaf, frond(side > 0.3 ? 4.3 : 6, 0.86 + (i % 3) * 0.12, 0.95), mat(i % 2 ? '#5f9e63' : '#4c8a58', { side: DoubleSide, roughness: 0.7 }));
        leaf.rotation.y = -a; crown.add(leaf); leaves.push(leaf);
      }
      for (const [x, y, z] of [[-0.45, -0.4, 0.55], [0.4, -0.5, 0.5], [0.02, -0.62, 0.8]]) add(crown, new SphereGeometry(0.44, 18, 14), mat('#7a4f35'), x, y, z);
      const fallen = add(g, new SphereGeometry(0.5, 18, 14), mat('#7a4f35'), -4.9, 0.55, 0.9); fallen.scale.y = 0.92;
      // окуляри на обличчі
      const specs = new Group(); parts.head.add(specs);
      for (const s of [-1, 1]) { const l = add(specs, new CylinderGeometry(0.74, 0.68, 0.16, 28), mat('#241c29', { roughness: 0.6, envMapIntensity: 0.5 }), s * 0.82, 0, 0, PI / 2, 0, s * -0.12); l.scale.set(1.12, 1, 0.86); add(specs, new BoxGeometry(0.3, 0.07, 0.03), flat('#cdb4f4'), s * 0.78 - 0.16, 0.2, 0.1, 0, 0, 0.5); }
      add(specs, new CylinderGeometry(0.08, 0.08, 0.5, 10), mat('#2b2230', { roughness: 0.2 }), 0, 0.12, 0.02, 0, 0, PI / 2);
      // кокос із соломинкою в руці
      const drink = new Group(); parts.root.add(drink);
      add(drink, new SphereGeometry(0.68, 24, 16, 0, TAU, PI * 0.3, PI * 0.7), mat('#7a4f35')); add(drink, new CylinderGeometry(0.55, 0.55, 0.05, 24), mat('#fff3e2'), 0, 0.38, 0);
      add(drink, new CylinderGeometry(0.06, 0.06, 1.3, 8), mat(COLORS.lilac), 0.16, 0.95, 0, 0, 0, -0.25);
      add(drink, new CylinderGeometry(0.02, 0.62, 0.3, 14), mat(COLORS.peach), -0.32, 1.2, 0, 0, 0, 0.35); add(drink, new CylinderGeometry(0.025, 0.025, 1.1, 6), mat(COLORS.wood), -0.18, 0.8, 0, 0, 0, 0.35);
      return { from: [5.6, 0, -3.4], extra: [specs, drink], tick(t, k, hand) {
        leaves.forEach((l, i) => { l.rotation.z = sin(t * 1.1 + i * 1.7) * 0.06; l.rotation.x = cos(t * 0.9 + i) * 0.05; });
        crown.rotation.z = sin(t * 0.8) * 0.035; const w = 1 + sin(t * 1.5) * 0.025; foam.scale.set(7 * w, 3.65 * w, 1);
        specs.position.set(0.02, 0.12 + (1 - clamp(k * 1.6 - 0.6)) * 2.6, 2.02); drink.position.copy(hand).add(new Vector3(-0.05, 0.5, 0.42)); drink.rotation.set(0.1, 0, sin(t * 1.4) * 0.05);
      } };
    },
    // рибалить: на краю вікна волосінь звисає, на підлозі — ополонка-портал
    fish(g) {
      const rod = new Group(); g.add(rod);
      tube(rod, [[1.5, 2.0, 1.7], [2.7, 3.2, 1.8], [4.2, 5.1, 1.8], [5.7, 5.9, 1.8]], 0.09, mat(COLORS.wood)); add(rod, new CylinderGeometry(0.22, 0.22, 0.3, 18), mat(COLORS.peach), 2.35, 2.75, 2.05, 1.5);
      const line = add(g, new CylinderGeometry(0.025, 0.025, 1, 6), mat(COLORS.cream)), float = add(g, new SphereGeometry(0.24, 16, 12), mat('#e8836f')), sheet = page(COLORS.cream); g.add(sheet); sheet.scale.setScalar(0.8);
      const hole = add(g, new CircleGeometry(1.25, 36), flat('#3a1d6e'), 5.7, 0.04, 1.8, -PI / 2), ring = add(g, new TorusGeometry(1.25, 0.1, 10, 40), flat('#b98af0'), 5.7, 0.06, 1.8, PI / 2); hole.castShadow = ring.castShadow = false;
      return { tick(t, k, hand, ctx) {
        const p = t % 6, bite = p > 3.6 && p < 4.2 ? sin(p * 38) * 0.14 : 0, up = clamp((p - 4.2) / 0.5) * (1 - clamp((p - 5.6) / 0.4)), low = ctx.ledge ? -1.2 : 0.35, y = low + bite + up * (ctx.ledge ? 3.6 : 3) + sin(t * 2) * 0.06;
        rod.rotation.z = up * 0.05; hole.visible = ring.visible = !ctx.ledge; ring.scale.setScalar(1 + sin(t * 3) * 0.04);
        line.position.set(5.7, (5.9 + y) / 2, 1.8); line.scale.y = 5.9 - y; float.position.set(5.7, y, 1.8); float.visible = up < 0.05;
        sheet.visible = up > 0.05; sheet.position.set(5.7, y - 0.8, 1.75); sheet.rotation.z = sin(t * 9) * 0.16;
      } };
    },
    snow(g) {
      const w = mat('#f4f6ff', { roughness: 1 }), ball = add(g, new IcosahedronGeometry(0.6, 3), w);
      for (const [x, r, z] of [[2.7, 0.45, 1], [3.5, 0.55, 0.8], [4.3, 0.42, 1.1], [5, 0.3, 0.9]]) add(g, new IcosahedronGeometry(r, 3), w, x, r * 0.35, z);
      return { tick(t, k, hand) {
        const p = t % 3; if (p < 0.72) return ball.scale.setScalar(0.001);
        if (p < 1.68) { ball.scale.setScalar(clamp((p - 0.7) * 5)); ball.position.copy(hand).add(new Vector3(0.1, 0.95, 0.25)); }
        else { const q = p - 1.68; ball.position.set(3.7 + q * 13, 6.6 + q * 5 - q * q * 12, 1); ball.scale.setScalar(clamp(1.6 - q * 4) || 0.001); } // у вікна є край: до нього вона вже розсипалась
      } };
    },
    float(g) {
      const stars = [...Array(7)].map((_, i) => { const c = new Group(), m = flat(i % 2 ? '#c9a8f5' : COLORS.peach), s = 0.2; add(c, new BoxGeometry(s * 3, s, s), m); add(c, new BoxGeometry(s, s * 3, s), m); g.add(c); return c; });
      return { tick(t, k) { stars.forEach((c, i) => { const a = (i / 7 + t / 5) * TAU; c.position.set(cos(a) * 5.6 * k, 5 + sin(a * 2) * 0.5 + sin(a) * 0.4, sin(a) * 4.5); c.rotation.z = sin(t * 2 + i) * 0.3; }); } };
    },
    sneeze(g) {
      const q = [...Array(24)].map((_, i) => add(g, new BoxGeometry(0.24, 0.24, 0.24), flat(['#c9a8f5', COLORS.cream, COLORS.peach][i % 3])));
      return { tick(t) { const k = (t % 3) - 1.25; q.forEach((c, i) => { c.visible = k > 0 && k < 0.95; const a = -0.7 + ((i * 0.37) % 1.3), v = 4 + ((i * 7) % 5); c.position.set(1.2 + cos(a) * v * k * 1.1, 4.8 + sin(a) * v * k - 5 * k * k, 2.6); c.scale.setScalar(max(0.01, 1 - k)); }); } };
    },
    sweep(g) {
      const q = [COLORS.cream, COLORS.lilac, COLORS.peach, COLORS.cream].map((c) => { const p = page(c); g.add(p); return p; });
      return { tick(t) { q.forEach((c, i) => { const k = (t / 3 + i / 4) % 1; c.position.set(-4.4 - sin(k * 3.1) * 1.9 + i * 0.2, 0.8 + 4 * k * (1 - k) * 6, 0.3); c.rotation.z = i + k * 7; c.scale.setScalar(max(0.01, 0.5 * min(1, (1 - k) * 3, k * 8))); }); } };
    },
    dj() {
      const q = new Group(); parts.head.add(q); const dark = mat('#2c2430', { roughness: 0.45 }), pads = [];
      tube(q, [[-3.05, 0.2, 0.9], [-2.75, 1.9, 1.1], [-1.4, 3.0, 1.2], [0.6, 3.15, 1.2], [2.3, 2.2, 1.1], [2.95, 0.2, 0.9]], 0.2, dark);
      for (const s of [-1, 1]) { add(q, new CylinderGeometry(0.95, 0.95, 0.55, 28), dark, s * 3, 0.1, 0.95, 0, 0, PI / 2); pads.push(add(q, new TorusGeometry(0.66, 0.11, 10, 28), flat('#c39bff'), s * 3.3, 0.1, 0.95, 0, PI / 2, 0)); }
      return { extra: [q], tick(t) { pads.forEach((p) => p.scale.setScalar(1 + abs(sin(t * 3.6)) * 0.14)); } };
    },
  };

  const kits = new Map();
  let now = '';
  return {
    has: (name) => !!make[name],
    /** Щокадру: яку річ видно зараз. Поява й зникання — розмір, від ніг. */
    update(name, t, dt, ctx) {
      if (name !== now && make[name] && !kits.has(name)) { const g = new Group(); parts.root.add(g); kits.set(name, { g, k: 0, t: 0, extra: [], ...make[name](g) }); }
      now = name;
      for (const [id, kit] of kits) {
        const on = id === name; kit.k = clamp(kit.k + (on ? dt / 0.5 : -dt / 0.25));
        if (on) kit.t = t; else kit.t += dt;
        const shown = kit.k > 0, e = 1 - (1 - kit.k) ** 3;
        kit.g.visible = shown; for (const x of kit.extra) x.visible = shown;
        if (!shown) continue;
        kit.g.scale.setScalar(max(0.001, e)); if (kit.from) kit.g.position.fromArray(kit.from).multiplyScalar(1 - e); for (const x of kit.extra) x.scale.setScalar(max(0.001, e));
        kit.tick(kit.t, e, parts.palm.position, ctx);
      }
    },
    dispose() { for (const m of mats.values()) m.dispose(); mats.clear(); },
  };
}
