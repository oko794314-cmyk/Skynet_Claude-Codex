/* Skynet Nova: музика чіл-зони. Кожна платівка це невеликий синтезатор на WebAudio, без файлів і без мережі.
   Живе в головному вікні, тому грає далі, коли переходиш в інший розділ. */
(() => {
  "use strict";
  if (window.NvMusic) return;
  let ac = null, bus = null, wet = null, timer = 0, cur = null, step = 0, at = 0, live = [], vol = 0.6;
  try { const v = parseFloat(localStorage.getItem("skynet.vol")); if (v >= 0 && v <= 1) vol = v; } catch (_) {}
  const subs = new Set(), tell = () => subs.forEach((f) => { try { f(cur); } catch (_) {} });
  const hz = (m) => 440 * 2 ** ((m - 69) / 12), rnd = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];

  function boot() {
    if (ac) return;
    ac = new (window.AudioContext || window.webkitAudioContext)();
    bus = ac.createGain(); bus.gain.value = 0; const lim = ac.createDynamicsCompressor(); bus.connect(lim); lim.connect(ac.destination);
    // простір: короткий згенерований відгук кімнати
    const n = ac.sampleRate * 2.6, ir = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.6; }
    const cv = ac.createConvolver(); cv.buffer = ir; wet = ac.createGain(); wet.gain.value = 0.32; wet.connect(cv); cv.connect(bus);
  }
  function noiseBuf(sec, brown) { const n = ac.sampleRate * sec, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w; } return b; }
  function bed(brown, type, f, gain, lfo) { // безперервний шумовий фон
    const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf(4, brown); s.loop = true; b.type = type; b.frequency.value = f; g.gain.value = gain; s.connect(b); b.connect(g); g.connect(bus); s.start(); live.push(s);
    if (lfo) { const o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = lfo; og.gain.value = gain * 0.5; o.connect(og); og.connect(g.gain); o.start(); live.push(o); }
  }
  function tone(m, t, len, o = {}) {
    const { type = "sine", g = 0.1, a = 0.01, cut = 0, send = 0.6, det = 0, slide = 0 } = o, os = ac.createOscillator(), e = ac.createGain(); os.type = type; os.frequency.setValueAtTime(hz(m), t); if (slide) os.frequency.exponentialRampToValueAtTime(hz(m + slide), t + len * 0.7); os.detune.value = det;
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + len);
    let out = os; if (cut) { const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cut; os.connect(f); out = f; }
    out.connect(e); e.connect(bus); if (send) { const s = ac.createGain(); s.gain.value = send; e.connect(s); s.connect(wet); } os.start(t); os.stop(t + len + 0.05);
  }
  let hit = null;
  function hiss(t, len, type, f, g) { hit = hit || noiseBuf(1); const s = ac.createBufferSource(), b = ac.createBiquadFilter(), e = ac.createGain(); s.buffer = hit; b.type = type; b.frequency.value = f; e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(b); b.connect(e); e.connect(bus); s.start(t, Math.random() * 0.4, len + 0.05); }
  const kick = (t, g = 0.4) => { const o = ac.createOscillator(), e = ac.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(e); e.connect(bus); o.start(t); o.stop(t + 0.3); };
  const keys = (m, t, len, g) => { tone(m, t, len, { type: "triangle", g, cut: 1500, a: 0.012 }); tone(m + 12, t, len * 0.4, { g: g * 0.22 }); };
  const pad = (ms, t, len, g, cut) => ms.forEach((m) => [-6, 6].forEach((det) => tone(m, t, len, { type: "sawtooth", g, a: len * 0.35, cut, det, send: 0.9 })));

  /* d: тривалість кроку в секундах; bed: фон; at(i,t): що звучить на кроці i */
  const LOFI = [[50, 57, 60, 64, 65], [43, 55, 59, 62, 65], [48, 55, 59, 62, 64], [45, 55, 60, 61, 64]], TR = [[45, 60, 64, 67], [41, 57, 60, 64], [48, 55, 64, 67], [43, 59, 62, 66]];
  const T = {
    "rc-rain": { d: 0.16, bed() { bed(false, "bandpass", 1900, 0.05, 0.07); bed(true, "lowpass", 420, 0.3); }, at(i, t) { if (Math.random() < 0.5) hiss(t + rnd(0, 0.1), rnd(0.02, 0.06), "bandpass", rnd(1800, 5200), rnd(0.02, 0.09)); if (i % 60 === 20) pad(pick([[45, 52, 60], [41, 48, 57]]), t, 9, 0.012, 420); } },
    "rc-lofi": { d: 60 / 72 / 4, bed() { bed(false, "highpass", 5200, 0.004); bed(true, "lowpass", 260, 0.1); }, at(i, t) {
      const s = i % 16, ch = LOFI[Math.floor(i / 16) % 4], sw = s % 2 ? 0.035 : 0; t += sw;
      if (s === 0 || s === 10) ch.slice(1).forEach((m, k) => keys(m, t + k * 0.014, s ? 0.9 : 1.9, s ? 0.035 : 0.055));
      if (s === 0 || s === 7) tone(ch[0] - 12, t, 0.7, { type: "triangle", g: 0.2, cut: 420, send: 0 });
      if (s === 0 || s === 9) kick(t, 0.34); if (s === 4 || s === 12) hiss(t, 0.14, "bandpass", 1900, 0.13); if (s % 2 === 0) hiss(t, 0.035, "highpass", 7600, s % 4 ? 0.035 : 0.018);
      if (Math.floor(i / 64) % 2 && Math.random() < 0.16) keys(pick(ch.slice(2)) + 12, t, 1.1, 0.04); } },
    "rc-forest": { d: 0.25, bed() { bed(true, "lowpass", 620, 0.2, 0.06); }, at(i, t) {
      if (Math.random() < 0.09) { const b = pick([88, 93, 96]), n = 2 + Math.floor(rnd(0, 5)), sl = pick([3, -3, 5]); for (let k = 0; k < n; k++) tone(b + rnd(-1, 1), t + k * 0.11, 0.09, { g: 0.022, slide: sl, send: 1.4 }); }
      if (i % 48 === 0) { tone(pick([60, 62, 67]), t, 6, { g: 0.05, send: 1.6 }); tone(79.2, t, 3, { g: 0.012, send: 1.6 }); } } },
    "rc-train": { d: 0.21, bed() { bed(true, "lowpass", 190, 0.5); }, at(i, t) {
      const s = i % 8; if (s === 0 || s === 1) { hiss(t, 0.09, "lowpass", 380, 0.5); hiss(t, 0.03, "bandpass", 2300, 0.05); }
      const ch = TR[Math.floor(i / 32) % 4]; if (i % 32 === 0) pad(ch.slice(1), t, 7.4, 0.012, 760); if (s % 2 === 0 && Math.random() < 0.6) keys(pick(ch.slice(1)) + 12, t, 1.5, 0.035); if (i % 16 === 0) tone(ch[0] - 12, t, 2.6, { type: "triangle", g: 0.13, cut: 300 }); } },
    "rc-snow": { d: 0.52, bed() { bed(true, "lowpass", 480, 0.09, 0.05); }, at(i, t) {
      const sc = [60, 62, 64, 67, 69, 72, 74, 76], root = [48, 45, 41, 43][Math.floor(i / 12) % 4]; if (i % 12 === 0) { keys(root, t, 5, 0.09); keys(root + 7, t + 0.26, 4.6, 0.06); keys(root + 16, t + 0.52, 4.2, 0.05); }
      if (Math.random() < 0.42) keys(pick(sc) + (Math.random() < 0.3 ? 12 : 0), t + rnd(0, 0.05), 3.4, rnd(0.03, 0.075)); } },
    "rc-space": { d: 1, bed() { bed(true, "lowpass", 150, 0.24, 0.03); }, at(i, t) { if (i % 9 === 0) pad([[38, 45, 57, 64], [36, 43, 55, 62], [41, 48, 57, 67]][Math.floor(i / 9) % 3], t, 13, 0.014, 520); if (Math.random() < 0.28) tone(pick([76, 81, 83, 88]), t, 4, { g: 0.018, send: 2 }); } },
  };
  function loop() { const p = T[cur]; if (!p) return; while (at < ac.currentTime + 1.4) { if (at >= ac.currentTime) p.at(step, at); step++; at += p.d; } } // запас 1,4 с: у фоні таймер спить до секунди
  const quiet = () => { clearInterval(timer); live.forEach((s) => { try { s.stop(); } catch (_) {} }); live = []; };
  function play(id) {
    if (!T[id]) return; boot(); if (ac.state !== "running") ac.resume(); quiet(); cur = id; step = 0; at = ac.currentTime + 0.15;
    T[id].bed(); bus.gain.cancelScheduledValues(ac.currentTime); bus.gain.setTargetAtTime(vol, ac.currentTime, 0.5); loop(); timer = setInterval(loop, 300); tell();
  }
  function stop() { if (!cur) return; cur = null; clearInterval(timer); bus.gain.cancelScheduledValues(ac.currentTime); bus.gain.setTargetAtTime(0, ac.currentTime, 0.12); const l = live; live = []; setTimeout(() => { l.forEach((s) => { try { s.stop(); } catch (_) {} }); if (!cur) ac.suspend(); }, 700); tell(); }
  function fx(kind) { // короткі звуки кімнати
    try { boot(); if (ac.state !== "running") ac.resume(); if (!cur) { bus.gain.cancelScheduledValues(ac.currentTime); bus.gain.setValueAtTime(Math.max(0.2, vol), ac.currentTime); } const t = ac.currentTime + 0.02;
      if (kind === "needle") { hiss(t, 0.05, "highpass", 1400, 0.2); hiss(t + 0.1, 0.02, "highpass", 3000, 0.1); hiss(t + 0.22, 0.02, "highpass", 2600, 0.08); }
      else if (kind === "purr") for (let i = 0; i < 26; i++) hiss(t + i * 0.042, 0.035, "lowpass", 170, 0.32);
      else if (kind === "drip") tone(rnd(78, 88), t, 0.09, { g: 0.05, slide: 5 });
      else if (kind === "coin") { tone(83, t, 0.12, { g: 0.05 }); tone(88, t + 0.08, 0.4, { g: 0.05 }); }
      else if (kind === "click") hiss(t, 0.02, "bandpass", 1800, 0.25);
      else if (kind === "bounce") kick(t, 0.2);
      else if (kind === "munch") [0, 0.2, 0.42].forEach((k) => hiss(t + k, 0.05, "bandpass", 1300, 0.14));
    } catch (_) {}
  }
  window.NvMusic = { play, stop, fx, get id() { return cur; }, get vol() { return vol; }, setVol(v) { vol = Math.max(0, Math.min(1, v)); try { localStorage.setItem("skynet.vol", String(vol)); } catch (_) {} if (ac && cur) bus.gain.setTargetAtTime(vol, ac.currentTime, 0.05); tell(); }, on(f) { subs.add(f); return () => subs.delete(f); } };
})();
