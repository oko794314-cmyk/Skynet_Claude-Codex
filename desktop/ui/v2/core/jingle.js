// Sounds for the person's own buttons: a few made here with Web Audio, and files the person has added.
import { host, apiBlob } from './host.js';
import { toast } from './lib.js';

export const SOUNDS = { drum: 'Барабанний дріб', fanfare: 'Фанфари', bell: 'Дзвін', sad: 'Сумна труба', laser: 'Лазер', coin: 'Монетка', pop: 'Бульбашка' };
let ac = null, playing = null;

function tone(c, out, { a, b = a, at = 0, dur, vol = .3, type = 'sine' }) {
  const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(a, t); o.frequency.exponentialRampToValueAtTime(b, t + dur);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + .03);
}
function hit(c, out, at, vol, dur = .09, low = 900) {
  const n = Math.ceil(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = low; f.Q.value = .7; g.gain.value = vol;
  s.connect(f).connect(g).connect(out); s.start(c.currentTime + at);
}
const MADE = {
  drum(c, o) { for (let i = 0; i < 26; i++) hit(c, o, i * .045, .12 + i * .022, .08); hit(c, o, 1.24, 1.5, .5, 2600); tone(c, o, { a: 150, b: 45, at: 1.24, dur: .45, vol: .7 }); },
  fanfare(c, o) { [[523, 0, .16], [523, .17, .16], [523, .34, .16], [784, .51, .7]].forEach(([a, at, dur]) => [1, 1.5, 2].forEach((k) => tone(c, o, { a: a * k, at, dur, vol: .16 / k, type: 'sawtooth' }))); },
  bell(c, o) { [1, 2.76, 5.4, 8.9].forEach((k, i) => tone(c, o, { a: 440 * k, dur: 2.4 / (i + 1), vol: .34 / (i + 1) })); },
  sad(c, o) { [[311, 0, .36], [294, .38, .36], [277, .76, .36], [262, 1.14, 1.2]].forEach(([a, at, dur], i) => tone(c, o, { a, b: i === 3 ? a * .9 : a * .985, at, dur, vol: .22, type: 'sawtooth' })); },
  laser(c, o) { tone(c, o, { a: 1900, b: 130, dur: .3, vol: .26, type: 'square' }); },
  coin(c, o) { tone(c, o, { a: 988, dur: .09, vol: .26, type: 'square' }); tone(c, o, { a: 1319, at: .08, dur: .5, vol: .26, type: 'square' }); },
  pop(c, o) { tone(c, o, { a: 260, b: 1200, dur: .09, vol: .5 }); },
};
async function load(name) {
  const url = await apiBlob(`/quick/sounds/${name}`);
  try { return await ac.decodeAudioData(await (await fetch(url)).arrayBuffer()); } finally { URL.revokeObjectURL(url); }
}
/** «drum» or «file:…» (skynet_core/quick/mine.py). A second press starts the sound again instead of piling up. */
export async function playSound(value) {
  try {
    ac ||= new AudioContext();
    if (ac.state === 'suspended') await ac.resume();
    playing?.stop();
    const out = ac.createGain(); out.gain.value = .8; out.connect(ac.destination);
    playing = { stop() { out.disconnect(); } };
    if (MADE[value]) return MADE[value](ac, out);
    if (!host.real) return;
    const s = ac.createBufferSource(); s.buffer = await await load(value.slice(5));
    s.connect(out); s.start(); playing.stop = () => { try { s.stop(); } catch { /* it has ended */ } };
  } catch { toast('Звук не відтворився'); }
}
