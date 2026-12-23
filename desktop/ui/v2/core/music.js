// "Now playing". In the app: whatever Windows is playing (Spotify, YouTube...).
// In a browser: three short tunes synthesised here, so the buttons can really be tried.
import { emit, on, toast, store } from './lib.js';
import { host, api, apiBlob } from './host.js';

const TUNES = [
  { title: 'Вечірнє місто', len: 64, bpm: 76, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 65]] },
  { title: 'Нічний потяг', len: 60, bpm: 92, chords: [[50, 57, 60, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 58, 64]] },
  { title: 'Перший сніг', len: 72, bpm: 62, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]] },
];
let i = 0, pos = 0, playing = false, ctx, out, loop, step = 0, nextAt = 0, startedAt = 0, vol = store.get('volume', 60) / 100;

function note(midi, at, len, gain, type = 'triangle') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(gain, at + Math.min(0.25, len / 4)); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(out); o.start(at); o.stop(at + len + 0.05);
}
function schedule() {
  const t = TUNES[i], beat = 60 / t.bpm;
  while (nextAt < ctx.currentTime + 0.4) {
    const c = t.chords[Math.floor(step / 8) % t.chords.length];
    if (step % 8 === 0) { c.forEach((n) => note(n, nextAt, beat * 4.4, 0.045)); note(c[0] - 12, nextAt, beat * 4, 0.1, 'sine'); }
    if ([0, 2, 3, 5, 6].includes(step % 8)) note(c[(step * 3) % 4] + 12, nextAt, beat * 1.1, 0.05, 'sine');
    nextAt += beat / 2; step++;
  }
  if (music.position >= t.len) music.next();
}
const halt = () => { clearInterval(loop); if (out) { const o = out; o.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => o.disconnect(), 400); out = null; } };
function run() {
  try { ctx ||= new AudioContext(); } catch { toast('Цей браузер не дає грати звук'); return; }
  ctx.resume(); halt();
  out = ctx.createGain(); out.gain.value = vol; out.connect(ctx.destination);
  startedAt = ctx.currentTime - pos; nextAt = ctx.currentTime + 0.05; step = Math.floor(pos / (30 / TUNES[i].bpm));
  playing = true; loop = setInterval(schedule, 120);
}
const local = () => { music.now = { title: TUNES[i].title, artist: 'Проба звуку', playing, duration: TUNES[i].len }; emit('music'); };

let cover = '', coverFor = '', got = 0;
async function poll() {
  try {
    const m = await api('/system/media');
    got = performance.now();
    if (!m) { music.now = null; emit('music'); return; }
    const key = m.title + m.artist;
    if (key !== coverFor) { coverFor = key; if (cover) URL.revokeObjectURL(cover); cover = m.has_cover ? await apiBlob('/system/media-cover').catch(() => '') : ''; }
    music.now = { title: m.title || 'Без назви', artist: m.artist, playing: m.playing, duration: m.duration_s, at: m.position_s, cover };
  } catch { music.now = null; }
  emit('music');
}
const key = (a) => api(`/system/media/${a}`, 'POST').then(() => setTimeout(poll, 350)).catch((e) => toast(e.message));

export const music = {
  now: null,
  get canSeek() { return !!this.now?.duration; },
  get position() {
    if (!host.real) return playing ? ctx.currentTime - startedAt : pos;
    const n = this.now; return !n ? 0 : Math.min(n.duration || 0, n.at + (n.playing ? (performance.now() - got) / 1000 : 0));
  },
  toggle() {
    if (host.real) return key('toggle');
    if (playing) { pos = this.position; playing = false; halt(); } else run();
    local();
  },
  play() { if (!this.now?.playing) this.toggle(); },
  pause() { if (this.now?.playing) this.toggle(); },
  jump(d) { if (host.real) return key(d > 0 ? 'next' : 'prev'); i = (i + d + TUNES.length) % TUNES.length; pos = 0; if (playing) run(); local(); },
  next() { this.jump(1); },
  prev() { if (!host.real && this.position > 4) return this.seek(0); this.jump(-1); },
  seek(sec) {
    if (host.real) {
      const n = this.now; if (!n) return;
      n.at = sec; got = performance.now(); emit('music'); // shown at once; the next look at Windows corrects it
      api('/system/media-seek', 'POST', { seconds: sec }).catch((e) => toast(e.message));
      return;
    }
    pos = sec; if (playing) run(); local();
  },
  setVolume(v) { vol = v / 100; if (out) out.gain.setTargetAtTime(vol, ctx.currentTime, 0.03); },
};
local();
on('host', () => { if (playing) { playing = false; halt(); } music.now = null; if (host.phone) return emit('music'); poll(); setInterval(() => { if (!document.hidden) poll(); }, 2000); });
