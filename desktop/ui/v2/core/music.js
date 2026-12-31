// "Now playing". In the app: SkyNet's own player (player.js), or whatever Windows is playing (Spotify, YouTube...).
// In a browser: three short tunes synthesised here, so the buttons can really be tried.
import { emit, on, toast, store } from './lib.js';
import { host, api, apiBlob } from './host.js';
import { player } from './player.js';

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

let cover = '', coverFor = '', coverTry = 0, got = 0, timer = 0, soon = 0, missed = 0;
let hoped = null; // what a press should lead to: {until, playing | title | at}. Windows tells it a little later, and until then the old news is not shown
let own = false; // the song is our own player's: its buttons are pressed directly, without asking Windows
function fromOwn() {
  if (!host.real || host.phone) return;
  const n = player.now;
  if (!n) { if (own) { own = false; music.now = null; music.waiting = false; poll(); emit('music'); } return; }
  if (!own && !n.playing && !n.waiting) return; // paused, while another program plays
  own = true; music.waiting = !!n.waiting;
  music.now = { title: n.title, artist: n.artist || '', playing: n.playing || !!n.waiting, duration: n.duration || 0, cover: n.cover || '', own: n };
  emit('music');
}
on('player', fromOwn);
async function poll() {
  clearTimeout(timer);
  let m = null;
  try { m = await api('/system/media'); } catch { /* the core is restarting */ }
  const t = performance.now(), old = music.now;
  timer = setTimeout(poll, t < soon ? 150 : document.hidden ? 4000 : 1000);
  if (player.now && (player.now.playing || player.now.waiting || !m?.playing || m.app === 'skynet' || m.title === player.now.title)) { own = true; hoped = null; return fromOwn(); }
  own = false;
  if (!m) { // between two songs a browser shows nothing for a moment
    if (old && ++missed < 3) return;
    music.now = null; coverFor = ''; music.waiting = false; emit('music'); return;
  }
  missed = 0;
  const key = m.title + m.artist, now = { title: m.title || 'Без назви', artist: m.artist, playing: m.playing, app: m.app || '', duration: m.duration_s, at: m.position_s, cover: key === coverFor ? cover : '' };
  if (hoped && t < hoped.until && old) {
    if (hoped.playing !== undefined && now.playing !== hoped.playing) { now.playing = old.playing; now.at = music.position; }
    else if (hoped.title && key === hoped.title) return; // still the song before
    else if (hoped.at !== undefined && key === old.title + old.artist && Math.abs(now.at - music.position) > 2.5) now.at = music.position;
    else if (hoped.at === undefined) hoped = null;
  } else hoped = null;
  if (!hoped) music.waiting = false;
  got = t; music.now = now; emit('music');
  if (key !== coverFor) { coverFor = key; coverTry = 0; if (cover) URL.revokeObjectURL(cover); cover = ''; }
  if (m.has_cover && !cover && coverTry < 3) { // the name first, the picture when it comes
    coverTry++;
    const got_ = await apiBlob('/system/media-cover').catch(() => '');
    if (key !== coverFor || cover) { if (got_) URL.revokeObjectURL(got_); return; }
    cover = got_; if (music.now && got_) { music.now = { ...music.now, cover }; emit('music'); }
  }
}
/** The button answers at once; then Windows is asked often until it agrees. */
function key(a, hope) {
  soon = performance.now() + 2500; hoped = { until: performance.now() + 2000, ...hope };
  emit('music');
  return api(`/system/media/${a}`, 'POST').then(() => { clearTimeout(timer); timer = setTimeout(poll, 60); }).catch((e) => { hoped = null; music.waiting = false; toast(e.message); poll(); });
}

export const music = {
  now: null,
  waiting: false, // the next song was asked for and has not come yet
  get canSeek() { return !!this.now?.duration; },
  get position() {
    if (own) return player.position;
    if (!host.real) return playing ? ctx.currentTime - startedAt : pos;
    const n = this.now; return !n ? 0 : Math.min(n.duration || 0, n.at + (n.playing ? (performance.now() - got) / 1000 : 0));
  },
  toggle() {
    if (own) return player.toggle();
    if (host.real) {
      const n = this.now; if (!n) return key('toggle', {});
      music.now = { ...n, at: this.position, playing: !n.playing }; got = performance.now();
      return key('toggle', { playing: !n.playing });
    }
    if (playing) { pos = this.position; playing = false; halt(); } else run();
    local();
  },
  play() { if (!this.now?.playing) this.toggle(); },
  pause() { if (this.now?.playing) this.toggle(); },
  jump(d) {
    if (own) return d > 0 ? player.next() : player.prev();
    if (host.real) {
      const n = this.now; if (!n) return key(d > 0 ? 'next' : 'prev', {});
      const back = d < 0 && this.position > 3; // most players only start the song again
      music.now = { ...n, at: 0 }; got = performance.now(); music.waiting = !back;
      return key(d > 0 ? 'next' : 'prev', back ? { at: 0 } : { title: n.title + (n.artist || '') });
    }
    i = (i + d + TUNES.length) % TUNES.length; pos = 0; if (playing) run(); local(); },
  next() { this.jump(1); },
  prev() { if (!own && !host.real && this.position > 4) return this.seek(0); this.jump(-1); },
  seek(sec) {
    if (own) return player.seek(sec);
    if (host.real) {
      const n = this.now; if (!n) return;
      n.at = sec; got = performance.now(); emit('music'); // shown at once; the next look at Windows corrects it
      hoped = { until: got + 2500, at: sec }; soon = got + 1500;
      api('/system/media-seek', 'POST', { seconds: sec }).catch((e) => toast(e.message));
      return;
    }
    pos = sec; if (playing) run(); local();
  },
  setVolume(v) { vol = v / 100; if (out) out.gain.setTargetAtTime(vol, ctx.currentTime, 0.03); },
};
local();
on('host', () => { if (playing) { playing = false; halt(); } music.now = null; if (host.phone) return emit('music'); poll(); });
document.addEventListener('visibilitychange', () => { if (host.real && !host.phone && !document.hidden) poll(); });
/** A song was just asked for by name: look for it often. */
export const lookSoon = () => { if (host.real && !host.phone) { soon = performance.now() + 4000; poll(); } };
