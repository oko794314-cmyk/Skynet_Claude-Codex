// Маскот SkyNet: процедурна 3D-модель з анімаціями.
//   const m = createMascot(елемент, { state: 'idle' });
//   m.play('wave', { once: true }); m.lookAt(x, y); m.dispose();
import {
  Scene, PerspectiveCamera, Plane, Sprite, SpriteMaterial, CanvasTexture, NearestFilter, WebGLRenderer, Group, Bone, Skeleton, SkinnedMesh, Mesh, InstancedMesh, Object3D, Vector3, Matrix4, Quaternion, Euler, Color,
  DirectionalLight, HemisphereLight, PMREMGenerator, SphereGeometry, BoxGeometry, PlaneGeometry, MeshBasicMaterial, DoubleSide, ShaderMaterial,
  BackSide, NormalBlending, PCFShadowMap, NeutralToneMapping, SRGBColorSpace, DynamicDrawUsage,
} from 'three';
import { createMaterials, random } from './materials.js';
import * as parts from './parts.js';
import { createProps } from './props.js';
import { REST, ANIMATIONS, EMOTIONS, DANCE } from './poses.js';

export { ANIMATIONS, EMOTIONS };
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const UP = V(0, 1, 0), DOWN = V(0, -1, 0);
const ONCE = { wave: 2.6, celebrate: 3.45, land: 0.7, startle: 0.9, cast: 1.2 };
const QUALITY = { high: { cell: 0.072, shells: 7 }, low: { cell: 0.1, shells: 5 }, tiny: { cell: 0.135, shells: 3 } };

// Піксельні значки над головою, 7×7
const GLYPHS = {
  heart: ['#e07ab0', ' ## ## ', '#######', '#######', ' ##### ', '  ###  ', '   #   ', ''],
  bang: ['#f0b486', '  ##   ', '  ##   ', '  ##   ', '  ##   ', '       ', '  ##   ', '  ##   '],
  question: ['#b98af0', ' ####  ', '##  ## ', '    ## ', '  ###  ', '       ', '  ##   ', '  ##   '],
  spark: ['#fff0c8', '   #   ', '   #   ', '  ###  ', '#######', '  ###  ', '   #   ', '   #   '],
  sweat: ['#8fb4ff', '   #   ', '  ##   ', '  ###  ', ' ####  ', ' ##### ', ' ##### ', '  ###  '],
  anger: ['#e06a5c', ' #  #  ', ' #  #  ', '##  ###', '       ', '##  ###', ' #  #  ', ' #  #  '],
  dots: ['#cbb8d8', '', '', '', '## ## #', '## ## #', '', ''],
  z: ['#cdb4f4', '###### ', '    ## ', '   ##  ', '  ##   ', ' ##    ', '###### ', ''],
  note: ['#b98af0', '   ####', '   #  #', '   #  #', '   #  #', ' ### ##', ' ### ##', ''],
};
const STATE_BADGE = { sleep: 'z', dance: 'note', dj: 'note' };
// портал стоїть упівоберта до глядача: сюди маскот іде, коли заходить (side = 1 праворуч, -1 ліворуч)
const PORTAL = { x: 0.82, z: -0.57, far: 3.2, open: 0.55, walk: 1.15, shut: 0.35 };

// Вузол ковпака чи подолу, що запізнюється за рухом тіла.
class Follower {
  constructor(bone, tail, stiff, damp, sag = 0) { Object.assign(this, { bone, tail, stiff, damp, sag, pos: V(), vel: V(), ready: false }); this.dir = tail.clone().normalize(); this.q = new Quaternion(); }
  target(out) { return this.bone.parent.localToWorld(out.copy(this.bone.position).add(this.tail)); }
  step(dt, goal) {
    if (!this.ready || this.pos.distanceToSquared(goal) > 9) { this.pos.copy(goal); this.vel.set(0, 0, 0); this.ready = true; }
    this.vel.addScaledVector(V().subVectors(goal, this.pos), this.stiff * dt);
    this.vel.multiplyScalar(Math.exp(-this.damp * dt)); this.vel.y -= this.sag * dt;
    this.pos.addScaledVector(this.vel, dt);
  }
  apply(gain = 1) {
    const local = this.bone.parent.worldToLocal(this.pos.clone()).sub(this.bone.position).normalize();
    this.q.setFromUnitVectors(this.dir, local);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(this.q.w))), limit = 0.42; // м'яка межа, щоб ковпак не складався навпіл
    if (angle > 1e-4) gain *= (limit * Math.tanh(angle / limit)) / angle;
    this.bone.quaternion.identity().slerp(this.q, gain);
    this.bone.updateMatrixWorld(true);
  }
}

export function buildMascot({ quality = 'high' } = {}) {
  const { cell, shells } = QUALITY[quality] || QUALITY.high, M = createMaterials({ shells });
  const root = new Group(), body = new Group(), torso = new Group(), head = new Group();
  root.add(body); body.add(torso, head);
  const mesh = (geo, mat, parent, shadow = true) => { const m = new Mesh(geo, mat); m.castShadow = m.receiveShadow = shadow; parent.add(m); return m; };
  const skinned = (geo, mat, bones, parent) => {
    const m = new SkinnedMesh(geo, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    parent.add(m); root.updateMatrixWorld(true);
    m.bind(new Skeleton(bones, bones.map((b) => new Matrix4().copy(b.matrixWorld).invert())), new Matrix4());
    return m;
  };
  // ворс: ті самі форма й кістки, лише інший матеріал
  const furry = (base, layers) => { for (const mat of layers) {
    const m = base.isSkinnedMesh ? new SkinnedMesh(base.geometry, mat) : new Mesh(base.geometry, mat);
    if (base.isSkinnedMesh) { m.bind(base.skeleton, base.bindMatrix); m.frustumCulled = false; }
    m.receiveShadow = true; base.parent.add(m);
  } return base; };

  // голова й каптур
  const skull = mesh(parts.skull(), M.skull, head); skull.receiveShadow = false; // тінь каптура вже намальована по краю
  const hatBase = new Bone(); head.add(hatBase);
  const hat = [hatBase];
  for (let i = 0; i < 4; i++) { const b = new Bone(), p = V(...parts.HAT_BONES[i]); if (i) p.sub(V(...parts.HAT_BONES[i - 1])); b.position.copy(p); hat[i].add(b); hat.push(b); }
  furry(skinned(parts.hood(cell), M.hood, hat, head), M.hoodFur);
  const hatSprings = hat.slice(1).map((b, i) => new Follower(b, V(...parts.HAT_BONES[i + 1]).sub(V(...parts.HAT_BONES[i])), 260 - i * 45, 9 - i));

  // плащ
  const torsoBone = new Bone(); torso.add(torsoBone);
  const hems = [torsoBone], hemSprings = [];
  for (let i = 0; i < parts.HEMS; i++) {
    const a = (i / parts.HEMS) * Math.PI * 2, b = new Bone(); b.position.set(Math.sin(a) * 0.9, parts.WAIST, Math.cos(a) * 0.75); torsoBone.add(b); hems.push(b);
    const s = new Follower(b, V(Math.sin(a) * 1.5, -parts.WAIST, Math.cos(a) * 1.3), 150, 8); s.out = V(Math.sin(a), 0, Math.cos(a)); hemSprings.push(s);
  }
  furry(skinned(parts.cloak(), M.cloak, hems, torso), M.cloakFur);
  furry(mesh(parts.collar(), M.cloak, torso), M.cloakFur);
  const cl = parts.clasp(0.045), clasp = mesh(cl.frame, M.stone, torso);
  clasp.position.set(0.12, 3.0, 2.1); clasp.rotation.set(-0.16, 0.05, 0.06);
  const plate = mesh(new BoxGeometry(0.42, 0.42, 0.06), M.plate, clasp); plate.position.z = 0.03;

  // руки: кістки ставить IK, тож вони лежать просто в body
  const arm = (side, L1, L2, flare, droop, fat, cut) => {
    const a = new Bone(), b = new Bone(); b.position.y = -L1; a.add(b); body.add(a);
    furry(skinned(parts.sleeve(L1, L2, flare, droop, fat, cut), M.cloak, [a, b], body), M.cloakFur);
    return { a, b, L1, L2, shoulder: V(side * 1.02, 2.3, side < 0 ? 0.05 : -0.2) };
  };
  const armS = arm(-1, 1.45, 1.35, 0.64, 0.2, 0.74), armW = arm(1, 1.05, 1.45, 0.92, 1.7, 0.6, -0.42);

  // посох і кулак — одне ціле
  const staff = new Group(); body.add(staff);
  const st = parts.staff(cell * 0.85);
  mesh(st.blade, M.blade, staff).receiveShadow = false; mesh(st.stone, M.stone, staff); mesh(st.rings, M.stone, staff); mesh(st.pole, M.pole, staff); mesh(st.port, M.stone, staff); mesh(st.holes, M.dark, staff, false);
  const lens = mesh(new SphereGeometry(0.2, 20, 12), M.lens, staff, false); lens.position.set(parts.LENS[0], parts.LENS[1], 0.5); lens.scale.set(1.05, 0.7, 0.45);
  const core = mesh(new SphereGeometry(0.075, 12, 8), M.glow, staff, false); core.position.set(parts.LENS[0], parts.LENS[1], 0.59); core.scale.set(1.2, 0.85, 0.5);
  const fist = mesh(parts.fist(cell * 0.7), M.bone, staff); fist.rotation.z = -0.5; fist.scale.setScalar(0.9);

  // вільна кисть
  const palm = new Bone(), fingers = new Bone(); fingers.position.set(0, 0.62, 0); palm.add(fingers); body.add(palm);
  skinned(parts.openHand(cell * 0.62), M.bone, [palm, fingers], body);

  // ноги
  const bootGeo = parts.boot(cell), legGeo = parts.leg();
  const legs = [-1, 1].map((s) => {
    const foot = new Group(); body.add(foot); mesh(bootGeo, M.boot, foot);
    return { foot, leg: mesh(legGeo, M.boot, body), hip: V(s * 0.72, 0.75, 0), ankle: V(0, 1.35, -0.2) };
  });

  // піксельна іскра
  const spark = new Group(); body.add(spark);
  const px = new BoxGeometry(1, 1, 0.5), pixels = [];
  for (const [x, y, w, h] of [[0, 0, 0.17, 0.47], [0, 0, 0.47, 0.17], [0.27, 0, 0.11, 0.11], [-0.3, -0.02, 0.09, 0.09], [0.27, 0.34, 0.11, 0.11]]) {
    const m = mesh(px, M.glow, spark, false); m.position.set(x, y, 0); m.scale.set(w, h, 0.12); m.userData = { x, y, w, h }; pixels.push(m);
  }
  const haloMat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: NormalBlending, premultipliedAlpha: true, uniforms: { k: { value: 1 } },
    vertexShader: 'varying vec2 q; void main(){ q = uv * 2. - 1.; vec4 c = modelViewMatrix * vec4(0.,0.,0.,1.); c.xy += position.xy; gl_Position = projectionMatrix * c; }',
    fragmentShader: 'varying vec2 q; uniform float k; void main(){ float d = max(0., 1. - length(q)); float a = d * d * .55 * k; gl_FragColor = vec4(vec3(.74, .5, 1.) * a, a * .9); }',
  });
  const halo = new Mesh(new PlaneGeometry(1.7, 1.7), haloMat); halo.renderOrder = 2; spark.add(halo);
  const lensHalo = new Mesh(new PlaneGeometry(0.9, 0.9), haloMat); lensHalo.position.set(parts.LENS[0], parts.LENS[1], 0.72); staff.add(lensHalo);

  // піксельне конфеті
  const CONF = 70, confMat = new MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const confetti = new InstancedMesh(new BoxGeometry(1, 1, 0.4), confMat, CONF), bits = [], rnd = random(21);
  confetti.instanceMatrix.setUsage(DynamicDrawUsage); confetti.frustumCulled = false;
  const shades = ['#efdcff', '#b98af0', '#8a55c0', '#f0b486', '#fff3e4'].map((c) => new Color(c));
  for (let i = 0; i < CONF; i++) { bits.push({ life: 0, p: V(), v: V(), s: 0 }); confetti.setColorAt(i, shades[i % shades.length]); }
  root.add(confetti);
  const burst = (x, y, z, n, force) => {
    for (const b of bits) { if (n <= 0) break; if (b.life > 0) continue; n--;
      const a = rnd() * 6.283, u = rnd(); b.p.set(x, y, z); b.v.set(Math.cos(a) * force * (0.3 + u), force * (0.5 + rnd()), Math.sin(a) * force * 0.6); b.life = 1 + rnd() * 0.7; b.s = 0.12 + Math.floor(rnd() * 3) * 0.06; }
  };

  // значок над головою
  const badgeCanvas = document.createElement('canvas'); badgeCanvas.width = badgeCanvas.height = 9;
  const badgeTex = new CanvasTexture(badgeCanvas); badgeTex.magFilter = NearestFilter; badgeTex.minFilter = NearestFilter; badgeTex.colorSpace = SRGBColorSpace;
  const badge = new Sprite(new SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false, toneMapped: false })); badge.renderOrder = 5; badge.visible = false; root.add(badge);
  let badgeName = '', badgeSize = 0;
  const drawBadge = (name) => {
    const c = badgeCanvas.getContext('2d'), [color, ...rows] = GLYPHS[name]; c.clearRect(0, 0, 9, 9);
    const dot = (x, y) => rows[y]?.[x] === '#';
    for (let y = -1; y < 8; y++) for (let x = -1; x < 8; x++) {
      if (dot(x, y)) c.fillStyle = color;
      else if (dot(x - 1, y) || dot(x + 1, y) || dot(x, y - 1) || dot(x, y + 1)) c.fillStyle = '#2a1a30';
      else continue;
      c.fillRect(x + 1, y + 1, 1, 1);
    }
    badgeTex.needsUpdate = true; badgeName = name;
  };

  const props = createProps({ root, head, palm });

  // портал
  const clip = new Plane(V(0, 0, 1), 1e6);
  for (const m of M.list) m.clippingPlanes = [clip];
  const portalMat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, premultipliedAlpha: true, uniforms: { t: { value: 0 }, k: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q = position.xy * 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 q; uniform float t, k;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 p = q * 1.22; float r = length(p), a = atan(p.y, p.x);
        float edge = .97 + .035 * sin(a * 5. + t * 3.) + .03 * sin(a * 9. - t * 4.3), d = r / max(k * edge, 1e-3);
        float s = a + (1.6 / (r + .22)) + t * 1.9;
        float sw = n(vec2(cos(s), sin(s)) * 2.2 + r * 3.) * .6 + .4 * n(vec2(cos(s * 1. + 2.), sin(s + 2.)) * 5. + t * .4);
        vec3 c = mix(vec3(.07, .02, .16), vec3(.42, .16, .86), smoothstep(.3, .8, sw) * smoothstep(.05, .9, d));
        c = mix(c, vec3(.8, .55, 1.), smoothstep(.72, .97, d) * .85); c += vec3(.95, .85, 1.) * smoothstep(.9, .985, d) * .5;
        float in1 = 1. - smoothstep(.985, 1.01, d);
        vec2 g = floor(q * 26.); float px = step(.62 + (d - 1.) * 2.2, h(g + floor(t * 9.))) * step(1., d) * step(d, 1.17);
        float glow = exp(-max(d - 1., 0.) * 11.) * .5 * step(1., d);
        float al = max(in1, max(px * .9, glow)) * smoothstep(0., .08, k);
        vec3 o = mix(vec3(.62, .34, 1.), vec3(.86, .66, 1.), px); gl_FragColor = vec4(mix(o, c, in1) * al, al);
      }`,
  });
  const portal = new Mesh(new PlaneGeometry(1, 1), portalMat); portal.scale.set(9.4, 14.6, 1); portal.visible = false; portal.renderOrder = 1; root.add(portal);
  let door = null, away = false;
  const travel = (kind, side) => new Promise((done) => {
    door?.done(false);
    const n = V(-PORTAL.x * side, 0, -PORTAL.z), c = n.clone().multiplyScalar(-PORTAL.far);
    door = { kind, side, t: 0, n, done, walking: false }; ctx.face = kind === 'in' ? side : -side;
    portal.position.set(c.x, 5.75, c.z); portal.rotation.set(0, Math.atan2(n.x, n.z), 0);
    clip.normal.copy(n); clip.constant = PORTAL.far;
    if (kind === 'in') play('cast'); else { away = false; play('walk'); }
  });

  // ---------- стан ----------
  let ground = 1; // наскільки видно тінь під ногами
  const ctx = { face: 0.5, ledge: false, sway: 0 };
  let emo = null, emoK = 0;
  const emote = (name, seconds = 3) => {
    if (!EMOTIONS[name]) return false;
    emo = { name, left: seconds, t: 0, ...EMOTIONS[name] }; return true;
  };
  const keys = Object.keys(REST), pose = { ...REST }, from = { ...REST };
  let state = 'idle', time = 0, clock = 0, blend = 1, blendLen = 0.45, nextBlink = 2.2, blink = 0, fired = -1, onceLeft = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0, k: 0, tk: 0, hx: 0, hy: 0 }; // очі встигають перші, голова наздоганяє
  const dart = { x: 0, y: 0, tx: 0, ty: 0, next: 1 };
  const listeners = new Set();

  const play = (name, { once = false } = {}) => {
    if (!ANIMATIONS[name]) return false;
    if (name === state && !once) return true;
    Object.assign(from, pose); blend = 0; blendLen = name === 'celebrate' ? 0.22 : 0.45; state = name; time = 0; fired = -1;
    onceLeft = once ? ONCE[name] || 3 : 0;
    listeners.forEach((f) => f(name));
    return true;
  };

  const tmp = { a: V(), b: V(), c: V(), d: V(), m: new Matrix4(), q: new Quaternion(), e: new Euler() };
  // повертає матрицю повороту, де -Y дивиться вздовж dir, а +Z — у бік pole
  const aim = (bone, dir, pole) => {
    const y = tmp.a.copy(dir).negate().normalize(), z = tmp.b.copy(pole).addScaledVector(y, -pole.dot(y)).normalize(), x = tmp.c.crossVectors(y, z);
    bone.quaternion.setFromRotationMatrix(tmp.m.makeBasis(x, y, z));
  };
  const bend = (A, wrist, pole, ref) => {
    const s = torso.localToWorld(A.shoulder.clone()); body.worldToLocal(s);
    const to = wrist.clone().sub(s), full = to.length(), len = Math.min(full, (A.L1 + A.L2) * 0.995), dir = to.divideScalar(full || 1);
    const cosA = (A.L1 * A.L1 + len * len - A.L2 * A.L2) / (2 * A.L1 * len), ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
    const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const d1 = dir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
    const elbow = s.clone().addScaledVector(d1, A.L1), d2 = s.clone().addScaledVector(dir, len).sub(elbow).normalize();
    A.a.position.copy(s); aim(A.a, d1, ref || side);
    // передпліччя відносно плеча
    const qa = A.a.quaternion.clone();
    aim(A.b, d2, ref || side); A.b.quaternion.premultiply(qa.invert());
  };

  function solve(p, dt) {
    const k = 1 + p.squash; body.scale.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k));
    const roll = p.roll + ctx.sway;
    body.rotation.set(0, p.yaw, roll, 'ZYX'); body.position.set(p.x + Math.sin(roll) * 9, p.y + (1 - Math.cos(roll)) * 9, 0);
    if (p.flip) { body.rotation.z += p.flip; body.position.x += Math.sin(p.flip) * 5; body.position.y += (1 - Math.cos(p.flip)) * 5; } // сальто: вісь посередині тіла
    if (door) { // іде крізь портал
      const s = door.s * (PORTAL.far + 3.1), want = door.kind === 'in' ? Math.atan2(-door.n.x, -door.n.z) : Math.atan2(door.n.x, door.n.z);
      body.rotation.y = p.yaw + (want - p.yaw) * door.turn; body.position.addScaledVector(door.n, -s);
    }
    torso.position.set(p.tx, p.ty, p.tz); torso.rotation.set(p.tPitch, p.tYaw, p.tRoll, 'ZXY');
    torso.updateMatrix();
    head.position.set(p.hx, p.hy, p.hz).applyMatrix4(torso.matrix);
    head.rotation.set(p.hPitch + p.tPitch, p.hYaw + p.tYaw, p.hRoll + p.tRoll, 'ZXY');
    skull.rotation.set(p.skullPitch - look.hy * 0.1, p.skullYaw + look.hx * 0.17, 0);
    staff.position.set(p.sx, p.sy, p.sz); staff.rotation.set(p.sPitch, p.sYaw, p.sRoll);
    const f = V(p.fx, p.fy, p.fz).normalize(), n = V(p.nx, p.ny, p.nz); n.addScaledVector(f, -n.dot(f)).normalize();
    palm.position.set(p.wx, p.wy, p.wz); palm.quaternion.setFromRotationMatrix(tmp.m.makeBasis(V().crossVectors(f, n), f, n));
    fingers.rotation.x = p.curl * 1.25;
    // рука не довша, ніж вона є
    torso.updateMatrixWorld(true);
    const sh = body.worldToLocal(torso.localToWorld(armW.shoulder.clone())), reach = (armW.L1 + armW.L2) * 0.97, far = palm.position.distanceTo(sh);
    if (far > reach) palm.position.sub(sh).multiplyScalar(reach / far).add(sh);
    root.updateMatrixWorld(true);

    const wristS = staff.localToWorld(V(-0.42, -0.72, -0.5).applyAxisAngle(V(0, 0, 1), -0.5)); body.worldToLocal(wristS);
    bend(armS, wristS, V(-0.35, -1, -0.45));
    bend(armW, palm.position.clone().addScaledVector(f, -0.12), V(p.ex, p.ey, p.ez), V(0, -1, -0.35));

    [['a', legs[0]], ['b', legs[1]]].forEach(([c, L]) => {
      L.foot.position.set(p[c + 'x'], p[c + 'y'], p[c + 'z']); L.foot.rotation.set(p[c + 'Pitch'], p[c + 'Yaw'], 0, 'YXZ'); L.foot.updateMatrix();
      const hip = L.hip.clone().applyMatrix4(torso.matrix), ank = L.ankle.clone().applyMatrix4(L.foot.matrix), d = hip.clone().sub(ank), len = d.length();
      L.leg.position.copy(hip).add(ank).multiplyScalar(0.5); L.leg.scale.set(1, len, 1); L.leg.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
      L.knee = hip.lerp(ank, 0.45);
    });

    spark.position.set(p.px, p.py, p.pz); spark.scale.setScalar(Math.max(1e-3, p.spark)); spark.visible = p.spark > 0.02;
    pixels.forEach((m, i) => {
      const u = m.userData, dk = p.dots; let x = u.x, y = u.y, w = u.w, h = u.h;
      if (dk > 0) { // три пікселі «думаю»
        const j = i < 3 ? i : 0, hop = Math.max(0, Math.sin(clock * 5 - j * 0.9)), s = i < 3 ? 0.2 + hop * 0.05 : 0;
        x += ((j - 1) * 0.42 - x) * dk; y += (hop * 0.22 - y) * dk; w += (s - w) * dk; h += (s - h) * dk;
      }
      m.position.set(x, y, 0); m.scale.set(Math.max(w, 1e-3), Math.max(h, 1e-3), 0.12);
    });
    haloMat.uniforms.k.value = 0.85 + 0.15 * Math.sin(clock * 3.1);

    const F = M.face, lid = (y, lo) => { const c = (lo > -0.9 ? lo : -0.16); return [y + (c - y) * blink, lo + (c - lo) * blink]; };
    const [ya, la] = lid(p.lidA, p.lowA), [yb, lb] = lid(p.lidB, p.lowB);
    F.uLidA.value.set(ya, p.slopeA * (1 - blink), p.bendA + (blink * -0.25), la); F.uLidB.value.set(yb, p.slopeB * (1 - blink), p.bendB + (blink * -0.25), lb);
    F.uGaze.value.set(p.gx + (look.x * 1.15 - p.gx) * look.k + dart.x, p.gy + (look.y * 1.4 - p.gy) * look.k + dart.y);
    F.uFx.value.set(emo && emoK > 0.5 ? emo.shape || 0 : 0, p.pupil, p.blush, p.tear); F.uTime.value = clock;
    F.uMouth.value.set(p.mx, p.mw, p.mc, p.mt); F.uMouthOpen.value = p.mo;

    root.updateMatrixWorld(true);
    const step = Math.min(dt, 0.05), n2 = Math.max(1, Math.ceil(step / 0.008));
    const legPush = legs.map((L) => torso.worldToLocal(body.localToWorld(L.knee.clone())));
    for (const s of hemSprings) {
      s.target(tmp.a);
      let push = 0; for (const kn of legPush) push = Math.max(push, (kn.x * s.out.x + kn.z * s.out.z) - 0.95);
      const goal = tmp.a.clone().add(torso.localToWorld(s.out.clone().multiplyScalar(push * 0.8)).sub(torso.localToWorld(V())));
      for (let i = 0; i < n2; i++) s.step(step / n2, goal);
      s.apply(0.8);
    }
    for (const s of hatSprings) { const goal = s.target(V()); for (let i = 0; i < n2; i++) s.step(step / n2, goal); s.apply(0.85); }
  }

  // Чує удар музики: підлаштовує темп і фазу танцю, поступово, щоб рух не смикався
  let tempo = 0, hitAt = -9;
  function beat() {
    let gap = clock - hitAt; hitAt = clock;
    if (gap > 2.4 || gap < 0.2) return;
    while (gap < 0.55) gap *= 2; while (gap > 1.1) gap /= 2;
    if (!tempo) { tempo = gap; ctx.beat = (time * DANCE) / (2 * Math.PI); }
    tempo += (gap - tempo) * 0.18;
    ctx.beat += (Math.round(ctx.beat * 2) / 2 - ctx.beat) * 0.3; // удар припадає на крок або на половину кроку
  }

  function update(dt) {
    dt = Math.min(dt, 0.1); time += dt; clock += dt;
    if (tempo) ctx.beat += dt / tempo;
    if (onceLeft > 0 && (onceLeft -= dt) <= 0) play('idle');
    const goal = ANIMATIONS[state](time, ctx);
    blend = Math.min(1, blend + dt / blendLen); const b = blend * blend * (3 - 2 * blend);
    for (const key of keys) { const g = goal[key] ?? REST[key]; pose[key] = from[key] + (g - from[key]) * b; }
    // емоція поверх пози
    if (emo) {
      emo.t += dt; emo.left -= dt;
      emoK = Math.max(0, Math.min(1, emoK + (emo.left > 0 ? dt : -dt) / 0.22));
      for (const key in emo.face) pose[key] += (emo.face[key] - pose[key]) * emoK;
      if (emo.head) { const h = emo.head(emo.t); for (const key in h) pose[key] += h[key] * emoK; }
      if (emo.left <= 0 && emoK === 0) emo = null;
    }
    // портал
    if (door) {
      const d = door, P = PORTAL; d.t += dt;
      const go = Math.max(0, Math.min(1, (d.t - P.open) / P.walk)), shut = Math.max(0, (d.t - P.open - P.walk) / P.shut);
      if (d.kind === 'in' && !d.walking && d.t > P.open - 0.12) { d.walking = true; play('walk'); }
      d.s = d.kind === 'in' ? go * go * (1.6 - 0.6 * go) : 1 - go; d.turn = d.kind === 'in' ? Math.min(1, Math.max(0, d.t - P.open + 0.2) * 4) : 1 - Math.min(1, shut * 1.2);
      const o = Math.min(1, d.t / P.open), k = shut > 0 ? 1 - shut * shut : 1 - (1 - o) ** 3 * Math.cos(o * 7);
      portal.visible = true; portalMat.uniforms.k.value = Math.max(0, k); portalMat.uniforms.t.value = clock;
      if (rnd() < dt * 26 && shut <= 0) { const a = rnd() * 6.283; burst(portal.position.x + Math.cos(a) * 2.2, 5.75 + Math.sin(a) * 6, portal.position.z, 1, 1.3); }
      if (shut >= 1) { portal.visible = false; clip.constant = 1e6; away = d.kind === 'in'; door = null; play('idle'); d.done(true); }
    }
    body.visible = !away; spark.visible = spark.visible && !door; ground = away || state === 'held' || state === 'fall' || state === 'palm' || state === 'float' || (ctx.ledge && (state === 'sit' || state === 'fish')) ? 0 : door ? 1 - Math.min(1, Math.max(0, door.s * 2 - 0.5)) : 1;
    // значок
    const wanted = (emo && emo.left > 0 && emo.badge) || STATE_BADGE[state] || '';
    if (wanted && wanted !== badgeName && badgeSize < 0.05) drawBadge(wanted);
    badgeSize += ((wanted && wanted === badgeName && !away ? 1 : 0) - badgeSize) * Math.min(1, dt * 12);
    badge.visible = badgeSize > 0.04;
    const loop = state === 'sleep' && !emo ? (clock * 0.45) % 1 : 0, size = 2 * badgeSize * (1 + 0.06 * Math.sin(clock * 5)) * (1 - loop * 0.55);
    badge.scale.set(size, size, 1); badge.material.opacity = loop > 0.75 ? (1 - loop) * 4 : 1;
    badge.position.set(pose.hx + body.position.x + 3.9 + loop * 1.4, pose.hy + pose.ty + 2.9 + pose.y + loop * 2.6 + Math.sin(clock * 3) * 0.1, 2);
    // зіниці живуть самі: короткі стрибки погляду
    if ((dart.next -= dt) < 0) {
      const wide = look.tk ? 0.12 : state === 'idle' && time > 3 && !emo ? 0.55 : 0.3;
      dart.tx = rnd() < 0.35 ? 0 : (rnd() * 2 - 1) * wide * (state === 'idle' && pose.gx < -0.5 ? Math.max(0.3, rnd()) : 1); dart.ty = rnd() < 0.35 ? 0 : (rnd() * 2 - 1) * wide * 0.8;
      if (state === 'idle' && !look.tk && !emo && rnd() < 0.3) dart.tx = 1 + rnd() * 0.8;
      dart.next = 0.45 + rnd() * 1.9;
    }
    const jump = 1 - Math.exp(-dt * 26); dart.x += (dart.tx - dart.x) * jump; dart.y += (dart.ty - dart.y) * jump;
    // кліпання
    nextBlink -= dt; if (nextBlink < 0) nextBlink = 2.4 + rnd() * 3;
    blink = state === 'celebrate' || state === 'dance' || state === 'dj' || state === 'sleep' || state === 'palm' || state === 'float' || (emo && emo.face.lowA > -0.9) ? 0 : Math.max(0, 1 - Math.abs(nextBlink - 0.09) / 0.09);
    const e = 1 - Math.exp(-dt * 18), slow = 1 - Math.exp(-dt * 4.5); look.x += (look.tx - look.x) * e; look.y += (look.ty - look.y) * e; look.k += (look.tk - look.k) * e;
    look.hx += (look.tx * look.tk - look.hx) * slow; look.hy += (look.ty * look.tk - look.hy) * slow;
    if (state === 'celebrate') { const hop = Math.floor((time - 0.34) / 1.15); if (hop > fired) { fired = hop; burst(0, 9.6, -0.6, 34, 5.2); } }
    solve(pose, dt); props.update(door || away ? '' : state, time, dt, ctx);
    bits.forEach((q, i) => {
      if (q.life > 0) { q.life -= dt; q.v.y -= 9 * dt; q.v.multiplyScalar(1 - dt * 0.9); q.p.addScaledVector(q.v, dt); }
      const s = q.life > 0 ? q.s * Math.min(1, q.life * 3) : 0; confetti.setMatrixAt(i, tmp.m.makeScale(s, s, s).setPosition(q.p));
    });
    confetti.instanceMatrix.needsUpdate = true; confetti.visible = bits.some((q) => q.life > 0);
  }
  update(0);

  return {
    object: root, feet: legs.map((l) => l.foot), update, play, materials: M, pose,
    cancelPortal() { const d = door; if (!d) return; portal.visible = false; clip.constant = 1e6; away = false; door = null; ground = 1; play('idle'); d.done(false); },
    emote, ctx, portalIn: (side = 1) => travel('in', side), portalOut: (side = 1) => travel('out', side),
    get emotion() { return emo && emo.left > 0 ? emo.name : null; }, get away() { return away; }, set away(v) { away = v; },
    get ground() { return ground; }, get busy() { return !!door; },
    get state() { return state; },
    onState(f) { listeners.add(f); return () => listeners.delete(f); },
    look(x, y) { look.tx = Math.max(-1.3, Math.min(1.3, x)); look.ty = Math.max(-1.3, Math.min(1.3, y)); look.tk = 1; },
    lookFree() { look.tk = 0; }, beat,
    dispose() { root.traverse((o) => { o.geometry?.dispose(); o.skeleton?.dispose(); }); props.dispose(); M.dispose(); haloMat.dispose(); badgeTex.dispose(); badge.material.dispose(); portalMat.dispose(); confMat.dispose(); confetti.dispose(); },
  };
}

// М'яке студійне світло без зовнішніх файлів.
function studio(renderer) {
  const s = new Scene(), wall = (color, w, h, x, y, z) => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(...color) })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.add(new Mesh(new SphereGeometry(20, 24, 16), new MeshBasicMaterial({ color: new Color(0.46, 0.41, 0.39), side: BackSide })));
  wall([3.6, 3.3, 3.1], 9, 9, -8, 9, 9); wall([1.5, 1.25, 1.1], 6, 12, 13, 3, 5); wall([0.9, 0.75, 1.1], 10, 6, 3, 8, -12); wall([0.3, 0.22, 0.2], 24, 24, 0, -12, 0);
  const pm = new PMREMGenerator(renderer), rt = pm.fromScene(s, 0.04);
  s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); pm.dispose();
  return rt;
}

export function createMascot(host, { state = 'idle', quality = 'high', background = null, shadow = true, followPointer = true, maxFps = 60, pixelRatio = 2, manual = false, preserve = false } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: preserve });
  renderer.outputColorSpace = SRGBColorSpace; renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 0.94;
  renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement; canvas.style.cssText = 'display:block;width:100%;height:100%'; host.appendChild(canvas);
  const scene = new Scene(), env = studio(renderer); scene.environment = env.texture; scene.environmentIntensity = 0.8;
  if (background) scene.background = new Color(background);
  const key = new DirectionalLight('#fff0e2', 2.5); key.position.set(-5, 13, 20); key.target.position.set(0, 5, 0); key.castShadow = true;
  key.shadow.mapSize.setScalar(quality === 'high' ? 1536 : 1024); key.shadow.radius = 7; key.shadow.intensity = 0.72; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 9, bottom: -8, near: 4, far: 42 });
  const rim = new DirectionalLight('#ead6f2', 1.5); rim.position.set(9, 9, -10);
  scene.add(key, key.target, rim, new HemisphereLight('#fff1e6', '#8a6a60', 0.55));
  // м'яка пляма під ногами замість жорсткої тіні: однаково добре лежить на будь-якому тлі
  const floorMat = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { on: { value: 1 }, a: { value: new Vector3() }, b: { value: new Vector3() }, c: { value: new Vector3() } },
    vertexShader: 'varying vec2 q; void main(){ vec4 w = modelMatrix * vec4(position, 1.); q = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 q; uniform vec3 a, b, c; uniform float on;
      float s(vec3 f, float r){ float d = length((q - f.xy) / vec2(1., 1.15)); float h = f.z; return exp(-d * d / (r * r * (1. + h))) / (1. + h * 1.6); }
      void main(){ float k = 1. - (1. - .62 * s(a, .95)) * (1. - .62 * s(b, .95)) * (1. - .3 * s(c, 2.9)); gl_FragColor = vec4(.17, .09, .07, k * .8 * on); }`,
  });
  const floor = new Mesh(new PlaneGeometry(22, 22), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.visible = shadow; scene.add(floor);

  const mascot = buildMascot({ quality }); scene.add(mascot.object);
  const camera = new PerspectiveCamera(20, 1, 1, 120);
  const view = { yaw: 0, pitch: 0.07, zoom: 0.955, x: 0.3, y: 5.75, half: 6.27 };
  const frame = () => {
    const a = camera.aspect, dist = (view.half / Math.min(1, a)) / Math.tan((camera.fov * Math.PI) / 360) / view.zoom;
    const c = Math.cos(view.pitch);
    camera.position.set(view.x + Math.sin(view.yaw) * c * dist, view.y + Math.sin(view.pitch) * dist, Math.cos(view.yaw) * c * dist);
    camera.lookAt(view.x, view.y, 0);
  };
  const resize = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelRatio)); renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix(); if (!raf) render();
  };
  const spot = (u, o) => { o.getWorldPosition(u); const h = Math.max(0, u.y); u.set(u.x + 0.1, u.z + 0.3, h); };
  const render = () => {
    spot(floorMat.uniforms.a.value, mascot.feet[0]); spot(floorMat.uniforms.b.value, mascot.feet[1]);
    const { a, b, c } = floorMat.uniforms; c.value.addVectors(a.value, b.value).multiplyScalar(0.5);
    floorMat.uniforms.on.value = mascot.ground; frame(); renderer.render(scene, camera); };

  // Не працює, коли його не видно: згорнуте вікно, інша вкладка, прокручено.
  let raf = 0, last = 0, onScreen = true, paused = false, dead = false;
  const loop = (t) => {
    raf = requestAnimationFrame(loop);
    const dt = (t - last) / 1000; if (dt < 1 / maxFps - 0.002) return;
    last = t; mascot.update(dt); render();
  };
  const sync = () => {
    const go = !dead && !manual && !paused && onScreen && !document.hidden;
    if (go && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); } else if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const ro = new ResizeObserver(resize); ro.observe(host);
  const io = new IntersectionObserver((e) => { onScreen = e[e.length - 1].isIntersecting; sync(); }); io.observe(host);
  document.addEventListener('visibilitychange', sync);
  const point = (e) => { const r = canvas.getBoundingClientRect(); mascot.look(((e.clientX - r.left - r.width * 0.53) / r.width) * 2.2, -((e.clientY - r.top - r.height * 0.45) / r.height) * 2.2); };
  const leave = () => mascot.lookFree();
  if (followPointer) { window.addEventListener('pointermove', point, { passive: true }); document.documentElement.addEventListener('pointerleave', leave); }
  mascot.play(state); resize(); sync();

  return {
    canvas, renderer, scene, camera, view, render, model: mascot, floor,
    play: mascot.play, emote: mascot.emote, portalIn: mascot.portalIn, portalOut: mascot.portalOut, ctx: mascot.ctx, onState: mascot.onState, lookAt: mascot.look, lookFree: mascot.lookFree,
    get state() { return mascot.state; }, get running() { return !!raf; }, set fps(v) { maxFps = v; },
    pause() { paused = true; sync(); }, resume() { paused = false; sync(); },
    step(dt) { mascot.update(dt); render(); },
    dispose() {
      dead = true; sync(); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointermove', point); document.documentElement.removeEventListener('pointerleave', leave);
      mascot.dispose(); env.dispose(); key.shadow.map?.dispose(); floor.geometry.dispose(); floorMat.dispose(); renderer.dispose(); canvas.remove();
    },
  };
}
