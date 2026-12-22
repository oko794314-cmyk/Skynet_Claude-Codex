// Маскот SkyNet: процедурна 3D-модель з анімаціями.
//   const m = createMascot(елемент, { state: 'idle' });
//   m.play('wave', { once: true }); m.lookAt(x, y); m.dispose();
import {
  Scene, PerspectiveCamera, WebGLRenderer, Group, Bone, Skeleton, SkinnedMesh, Mesh, InstancedMesh, Object3D, Vector3, Matrix4, Quaternion, Euler, Color,
  DirectionalLight, HemisphereLight, PMREMGenerator, SphereGeometry, BoxGeometry, PlaneGeometry, MeshBasicMaterial, ShaderMaterial,
  BackSide, NormalBlending, PCFShadowMap, NeutralToneMapping, SRGBColorSpace, DynamicDrawUsage,
} from 'three';
import { createMaterials, random } from './materials.js';
import * as parts from './parts.js';
import { REST, ANIMATIONS } from './poses.js';

export { ANIMATIONS };
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const UP = V(0, 1, 0), DOWN = V(0, -1, 0);
const ONCE = { wave: 2.6, celebrate: 3.45 };
const QUALITY = { high: 0.072, low: 0.1 };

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
  const cell = QUALITY[quality] || QUALITY.high, M = createMaterials();
  const root = new Group(), body = new Group(), torso = new Group(), head = new Group();
  root.add(body); body.add(torso, head);
  const mesh = (geo, mat, parent, shadow = true) => { const m = new Mesh(geo, mat); m.castShadow = m.receiveShadow = shadow; parent.add(m); return m; };
  const skinned = (geo, mat, bones, parent) => {
    const m = new SkinnedMesh(geo, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    parent.add(m); root.updateMatrixWorld(true);
    m.bind(new Skeleton(bones, bones.map((b) => new Matrix4().copy(b.matrixWorld).invert())), new Matrix4());
    return m;
  };

  // голова й каптур
  const skull = mesh(parts.skull(), M.skull, head);
  const hatBase = new Bone(); head.add(hatBase);
  const hat = [hatBase];
  for (let i = 0; i < 4; i++) { const b = new Bone(), p = V(...parts.HAT_BONES[i]); if (i) p.sub(V(...parts.HAT_BONES[i - 1])); b.position.copy(p); hat[i].add(b); hat.push(b); }
  const hood = skinned(parts.hood(cell), M.hood, hat, head);
  const hatSprings = hat.slice(1).map((b, i) => new Follower(b, V(...parts.HAT_BONES[i + 1]).sub(V(...parts.HAT_BONES[i])), 260 - i * 45, 9 - i));

  // плащ
  const torsoBone = new Bone(); torso.add(torsoBone);
  const hems = [torsoBone], hemSprings = [];
  for (let i = 0; i < parts.HEMS; i++) {
    const a = (i / parts.HEMS) * Math.PI * 2, b = new Bone(); b.position.set(Math.sin(a) * 0.9, parts.WAIST, Math.cos(a) * 0.75); torsoBone.add(b); hems.push(b);
    const s = new Follower(b, V(Math.sin(a) * 1.5, -parts.WAIST, Math.cos(a) * 1.3), 150, 8); s.out = V(Math.sin(a), 0, Math.cos(a)); hemSprings.push(s);
  }
  skinned(parts.cloak(), M.cloak, hems, torso);
  const collar = parts.collar(); mesh(collar, M.cloak, torso);
  const cl = parts.clasp(0.045), clasp = mesh(cl.frame, M.stone, torso);
  clasp.position.set(0.12, 2.64, 1.44); clasp.rotation.set(-0.42, 0.05, 0.08);
  const plate = mesh(new BoxGeometry(0.42, 0.42, 0.06), M.dark, clasp); plate.position.z = 0.03;

  // руки: кістки ставить IK, тож вони лежать просто в body
  const arm = (side, L1, L2, flare, droop, fat) => {
    const a = new Bone(), b = new Bone(); b.position.y = -L1; a.add(b); body.add(a);
    skinned(parts.sleeve(L1, L2, flare, droop, fat), M.cloak, [a, b], body);
    return { a, b, L1, L2, shoulder: V(side * 1.02, 2.3, side < 0 ? 0.05 : -0.2) };
  };
  const armS = arm(-1, 1.45, 1.35, 0.64, 0.2, 0.74), armW = arm(1, 1.05, 1.45, 0.98, 1.7, 0.6);

  // посох і кулак — одне ціле
  const staff = new Group(); body.add(staff);
  const st = parts.staff(cell * 0.85);
  mesh(st.blade, M.blade, staff); mesh(st.stone, M.stone, staff); mesh(st.rings, M.stone, staff); mesh(st.pole, M.pole, staff); mesh(st.port, M.stone, staff); mesh(st.holes, M.dark, staff, false);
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

  // ---------- стан ----------
  const keys = Object.keys(REST), pose = { ...REST }, from = { ...REST };
  let state = 'idle', time = 0, clock = 0, blend = 1, blendLen = 0.45, nextBlink = 2.2, blink = 0, fired = -1, onceLeft = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0, k: 0, tk: 0 };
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
    body.position.set(p.x, p.y, 0); body.rotation.y = p.yaw;
    torso.position.set(p.tx, p.ty, p.tz); torso.rotation.set(p.tPitch, p.tYaw, p.tRoll, 'ZXY');
    torso.updateMatrix();
    head.position.set(p.hx, p.hy, p.hz).applyMatrix4(torso.matrix);
    head.rotation.set(p.hPitch + p.tPitch, p.hYaw + p.tYaw, p.hRoll + p.tRoll, 'ZXY');
    skull.rotation.set(p.skullPitch - look.y * 0.07 * look.k, p.skullYaw + look.x * 0.12 * look.k, 0);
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
    F.uGaze.value.set(p.gx + (look.x - p.gx) * look.k, p.gy + (look.y - p.gy) * look.k);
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

  function update(dt) {
    dt = Math.min(dt, 0.1); time += dt; clock += dt;
    if (onceLeft > 0 && (onceLeft -= dt) <= 0) play('idle');
    const goal = ANIMATIONS[state](time);
    blend = Math.min(1, blend + dt / blendLen); const b = blend * blend * (3 - 2 * blend);
    for (const key of keys) { const g = goal[key] ?? REST[key]; pose[key] = from[key] + (g - from[key]) * b; }
    // кліпання
    nextBlink -= dt; if (nextBlink < 0) nextBlink = 2.4 + rnd() * 3;
    blink = state === 'celebrate' ? 0 : Math.max(0, 1 - Math.abs(nextBlink - 0.09) / 0.09);
    const e = 1 - Math.exp(-dt * 9); look.x += (look.tx - look.x) * e; look.y += (look.ty - look.y) * e; look.k += (look.tk - look.k) * e;
    if (state === 'celebrate') { const hop = Math.floor((time - 0.34) / 1.15); if (hop > fired) { fired = hop; burst(0, 9.6, -0.6, 34, 5.2); } }
    solve(pose, dt);
    bits.forEach((q, i) => {
      if (q.life > 0) { q.life -= dt; q.v.y -= 9 * dt; q.v.multiplyScalar(1 - dt * 0.9); q.p.addScaledVector(q.v, dt); }
      const s = q.life > 0 ? q.s * Math.min(1, q.life * 3) : 0; confetti.setMatrixAt(i, tmp.m.makeScale(s, s, s).setPosition(q.p));
    });
    confetti.instanceMatrix.needsUpdate = true; confetti.visible = bits.some((q) => q.life > 0);
  }
  update(0);

  return {
    object: root, feet: legs.map((l) => l.foot), update, play, materials: M, pose,
    get state() { return state; },
    onState(f) { listeners.add(f); return () => listeners.delete(f); },
    look(x, y) { look.tx = Math.max(-1.3, Math.min(1.3, x)); look.ty = Math.max(-1.3, Math.min(1.3, y)); look.tk = 1; },
    lookFree() { look.tk = 0; },
    dispose() { root.traverse((o) => { o.geometry?.dispose(); o.skeleton?.dispose(); }); M.dispose(); haloMat.dispose(); confMat.dispose(); confetti.dispose(); },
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
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement; canvas.style.cssText = 'display:block;width:100%;height:100%'; host.appendChild(canvas);
  const scene = new Scene(), env = studio(renderer); scene.environment = env.texture; scene.environmentIntensity = 0.8;
  if (background) scene.background = new Color(background);
  const key = new DirectionalLight('#fff0e2', 2.5); key.position.set(-5, 13, 20); key.target.position.set(0, 5, 0); key.castShadow = true;
  key.shadow.mapSize.setScalar(quality === 'low' ? 1024 : 1536); key.shadow.radius = 7; key.shadow.intensity = 0.72; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 9, bottom: -8, near: 4, far: 42 });
  const rim = new DirectionalLight('#ead6f2', 1.5); rim.position.set(9, 9, -10);
  scene.add(key, key.target, rim, new HemisphereLight('#fff1e6', '#8a6a60', 0.55));
  // м'яка пляма під ногами замість жорсткої тіні: однаково добре лежить на будь-якому тлі
  const floorMat = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { a: { value: new Vector3() }, b: { value: new Vector3() }, c: { value: new Vector3() } },
    vertexShader: 'varying vec2 q; void main(){ vec4 w = modelMatrix * vec4(position, 1.); q = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 q; uniform vec3 a, b, c;
      float s(vec3 f, float r){ float d = length((q - f.xy) / vec2(1., 1.15)); float h = f.z; return exp(-d * d / (r * r * (1. + h))) / (1. + h * 1.6); }
      void main(){ float k = 1. - (1. - .62 * s(a, .95)) * (1. - .62 * s(b, .95)) * (1. - .3 * s(c, 2.9)); gl_FragColor = vec4(.17, .09, .07, k * .8); }`,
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
    frame(); renderer.render(scene, camera); };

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
    play: mascot.play, onState: mascot.onState, lookAt: mascot.look, lookFree: mascot.lookFree,
    get state() { return mascot.state; }, get running() { return !!raf; },
    pause() { paused = true; sync(); }, resume() { paused = false; sync(); },
    step(dt) { mascot.update(dt); render(); },
    dispose() {
      dead = true; sync(); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointermove', point); document.documentElement.removeEventListener('pointerleave', leave);
      mascot.dispose(); env.dispose(); key.shadow.map?.dispose(); floor.geometry.dispose(); floorMat.dispose(); renderer.dispose(); canvas.remove();
    },
  };
}
