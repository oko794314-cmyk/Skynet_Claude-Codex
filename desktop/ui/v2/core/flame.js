// The candle's flame, its glow and the smoke after it is blown out, drawn on one small canvas.
// The loop runs only while there is something to draw and the window is visible.
import { calm } from './lib.js';

export function flame(canvas) {
  const g = canvas.getContext('2d'), W = 240, H = 260, x = W / 2, base = 226;
  const k = Math.min(2, devicePixelRatio || 1);
  canvas.width = W * k; canvas.height = H * k; g.scale(k, k);
  let lit = false, level = 0, raf = 0, last = 0, puffs = [], dead = false;

  /** A tear shape that leans: `h` high, `w` wide at its belly, its tip pushed by `lean`. */
  function tear(h, w, lean, lift, stops) {
    const y = base - lift, tip = y - h;
    const fill = g.createLinearGradient(0, y, 0, tip);
    stops.forEach(([at, c]) => fill.addColorStop(at, c));
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x - w, y - h * .02, x - w * .85 + lean * .3, y - h * .5, x + lean, tip);
    g.bezierCurveTo(x + w * .85 + lean * .3, y - h * .5, x + w, y - h * .02, x, y);
    g.fill();
  }
  function frame(now) {
    raf = 0;
    if (dead) return;
    if (now - last < 32) return run();
    last = now;
    g.clearRect(0, 0, W, H);
    level += ((lit ? 1 : 0) - level) * .14;
    const t = calm() ? 0 : now / 1000;
    const sway = Math.sin(t * 2.3) * 2.6 + Math.sin(t * 5.7) * 1.4 + Math.sin(t * 13) * .5;
    const tall = 1 + Math.sin(t * 7.1) * .05 + Math.sin(t * 11.3) * .03;
    if (level > .02) {
      const glow = g.createRadialGradient(x, base - 52, 4, x, base - 52, 118);
      glow.addColorStop(0, `rgba(255,170,72,${.34 * level * tall})`); glow.addColorStop(.45, `rgba(255,140,50,${.11 * level})`); glow.addColorStop(1, 'rgba(255,140,50,0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
      g.save(); g.globalAlpha = Math.min(1, level * 1.3); g.shadowColor = '#ff9a3a'; g.shadowBlur = 26 * k;
      tear(112 * level * tall, 27 * level, sway * 2.2, 0, [[0, 'rgba(90,120,255,.55)'], [.16, '#ff8a2a'], [.6, '#ffb545'], [1, 'rgba(255,120,30,0)']]);
      g.shadowBlur = 0;
      tear(74 * level * tall, 18 * level, sway * 1.4, 5, [[0, 'rgba(255,190,90,.2)'], [.3, '#ffe08a'], [.75, '#fff3c4'], [1, 'rgba(255,225,150,0)']]);
      tear(38 * level, 9 * level, sway * .6, 9, [[0, 'rgba(255,255,255,.4)'], [.4, '#fff'], [1, 'rgba(255,255,255,0)']]);
      tear(17, 8, 0, -1, [[0, 'rgba(70,110,255,.85)'], [1, 'rgba(90,140,255,0)']]);
      g.restore();
    }
    g.strokeStyle = '#2a1f17'; g.lineWidth = 3.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, base + 10); g.quadraticCurveTo(x + 1, base - 4, x + 5, base - 9); g.stroke();
    if (level > .2) { g.fillStyle = `rgba(255,120,40,${level})`; g.beginPath(); g.arc(x + 5, base - 9, 2.2, 0, 7); g.fill(); }
    puffs = puffs.filter((p) => (p.age += .032) < p.life);
    for (const p of puffs) {
      if (p.age < 0) continue; // the later curls of smoke have not left the wick yet
      const a = p.age / p.life;
      p.x += Math.sin(p.age * 4 + p.seed) * .9 + .25; p.y -= 1.9 - a;
      g.fillStyle = `rgba(214,200,186,${.2 * (1 - a) * Math.min(1, p.age * 4)})`;
      g.beginPath(); g.arc(p.x, p.y, 3 + a * 16, 0, 7); g.fill();
    }
    run();
  }
  const run = () => {
    if (raf || dead || document.hidden) return;
    if (lit || level > .02 || puffs.length) { if (!calm() || Math.abs(level - (lit ? 1 : 0)) > .02 || puffs.length) raf = requestAnimationFrame(frame); }
  };
  const still = () => { g.clearRect(0, 0, W, H); last = 0; frame(performance.now()); };
  const seen = () => run();
  document.addEventListener('visibilitychange', seen);
  still();
  return {
    set(on) { if (on === lit) return; lit = on; if (calm()) level = on ? 1 : 0; still(); },
    puff() { puffs = Array.from({ length: 26 }, (_, i) => ({ x: x + 4, y: base - 10, age: -i * .05, life: 1.3 + (i % 5) * .12, seed: i })); run(); },
    stop() { dead = true; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', seen); },
  };
}
