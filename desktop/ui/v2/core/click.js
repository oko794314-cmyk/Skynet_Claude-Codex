// Interface sounds: three sets made here with Web Audio, and six of free recordings (../sounds, where they come from: CREDITS.md there).
import { on } from './lib.js';
import { pref, sleeping } from './prefs.js';

let ac = null;
function ctx() {
  ac ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
let master = null;
/** Everything goes through one amplifier; the compressor keeps the loud setting from cracking. */
function out(c) {
  if (!master) {
    master = c.createGain();
    const limit = c.createDynamicsCompressor();
    master.connect(limit).connect(c.destination);
  }
  master.gain.value = 5 * pref('clickVol') / 100;
  return master;
}
/** One short note: pitch glides from a to b and dies away. */
function note(a, b, dur, vol, type = 'sine', when = 0) {
  const c = ctx(), t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out(c));
  o.start(t); o.stop(t + dur + 0.02);
}
const PACKS = {
  soft: { tap: () => note(720, 520, 0.07, 0.07), on: () => note(520, 880, 0.1, 0.07), off: () => note(700, 400, 0.1, 0.06), go: () => { note(440, 660, 0.09, 0.05); note(660, 990, 0.1, 0.035, 'sine', 0.045); } },
  wood: { tap: () => note(320, 170, 0.05, 0.14, 'triangle'), on: () => { note(330, 180, 0.04, 0.12, 'triangle'); note(520, 300, 0.05, 0.1, 'triangle', 0.05); }, off: () => { note(420, 240, 0.04, 0.11, 'triangle'); note(260, 140, 0.06, 0.11, 'triangle', 0.05); }, go: () => note(250, 130, 0.08, 0.15, 'triangle') },
  drop: { tap: () => note(380, 1100, 0.06, 0.06), on: () => note(300, 1200, 0.11, 0.06), off: () => note(1100, 300, 0.11, 0.06), go: () => { note(500, 1000, 0.07, 0.045); note(750, 1500, 0.08, 0.035, 'sine', 0.06); } },
};

/** The sets, in the order of the settings. */
export const CLICKS = [['soft', 'М’який'], ['launch', 'Лаунчер'], ['velvet', 'Оксамит'], ['bubble', 'Бульбашка'], ['key', 'Клавіша'], ['switch', 'Перемикач'], ['glass', 'Скло'], ['wood', 'Дерево'], ['drop', 'Крапля'], ['off', 'Без']];
const FILES = ['launch', 'velvet', 'bubble', 'key', 'switch', 'glass'], ready = {};
/** The four sounds of a set, read once. They are ready before the first press, so a click is never late. */
function load(style) {
  return (ready[style] ||= Promise.all(['tap', 'on', 'off', 'go'].map(async (kind) => {
    const r = await fetch(new URL(`../sounds/${style}-${kind}.mp3`, import.meta.url));
    if (!r.ok && r.status) throw new Error(String(r.status));
    return [kind, await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer())];
  })).then((all) => { PACKS[style] = Object.fromEntries(all.map(([kind, sound]) => [kind, () => take(sound)])); }, () => { delete ready[style]; }));
}
function take(sound) {
  const c = ctx(), s = c.createBufferSource(), g = c.createGain();
  s.buffer = sound; g.gain.value = 0.128; // as loud as «М’який»: the files are all brought to one level
  s.connect(g).connect(out(c)); s.start();
}
const prepare = () => { if (FILES.includes(pref('clicks'))) load(pref('clicks')); };
on('prefs', prepare); setTimeout(prepare, 600);

export function click(kind = 'tap', style = pref('clicks')) {
  if (FILES.includes(style) && !PACKS[style]) { const at = Date.now(); load(style).then(() => { if (PACKS[style] && Date.now() - at < 700) click(kind, style); }); return; }
  const pack = PACKS[style];
  if (!pack || sleeping()) return;
  try { pack[kind](); } catch { /* no sound device */ }
}

// every control answers when it is pressed
addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const t = e.target.closest?.('button,summary,a.app,[role=option],.chip,label.sw,.tog,[data-go]');
  if (!t || t.disabled || t.closest('[data-quiet-click]')) return;
  const box = t.matches('.tog') ? t : t.querySelector?.('input[type=checkbox]');
  click(box ? (box.checked ? 'off' : 'on') : t.closest('#side,[data-go],.me-tabs,.stiles') ? 'go' : 'tap');
}, true);
