// SkyNet's own player: it lives in the window, whichever tab is open. Files and Audius sound through <audio>; SoundCloud
// sounds through its official widget. The widget is talked to by messages, in the way its own api.js does, so no foreign
// script runs in this page. What plays is told to the core, and the island, the pet, the media buttons and the agent read it there.
import { $, emit, on, toast, store } from './lib.js';
import { host, api, beacon, coreUrl } from './host.js';

const WIDGET = 'https://w.soundcloud.com', WAIT = 9000;
let lost = null; // the song that was asked for and did not play {what, why}
let queue = [], at = -1, name = '', turn = 0, bad = 0;
let now = null; // {id, title, artist, cover, src, link, playing, duration}
let pos = 0, stamp = 0, listened = 0, settled = null; // settled: tells whoever asked for the song how it went
const audio = new Audio();
audio.preload = 'auto';

const place = (u) => (u?.startsWith('/') ? coreUrl(u) : u || '');
const spot = () => Math.min(now?.duration || 1e9, pos + (now?.playing ? (performance.now() - stamp) / 1000 : 0));
const settle = (r) => { const f = settled; settled = null; f?.(r); };

/* ---------- telling the others ---------- */
let told = 0;
function tell(leaving) {
  if (!host.real || host.phone) return;
  told = performance.now();
  const n = now && { title: now.title, artist: now.artist || '', cover: now.art || '', playing: now.playing, position: spot(), duration: now.duration || 0 };
  const body = leaving === true || !n ? {} : n;
  (leaving === true ? beacon : api)('/player/state', 'POST', body)?.catch?.(() => {});
}
setInterval(() => { if (now && performance.now() - told > 4500) tell(); }, 1000);
addEventListener('pagehide', () => { report('stop'); tell(true); });
function changed() { emit('player'); tell(); keys(); }

/** One listen is over: how long it really sounded. */
function report(end) {
  if (!now || !host.real || host.phone) return;
  const body = { id: now.id, seconds: listened, duration: now.duration || 0, end, auto: !!now.auto, ...(now.sound || {}) };
  listened = 0;
  api('/player/heard', 'POST', body).then((r) => { if (r.how) emit('learned'); }).catch(() => {});
}

/** Position from whoever plays. Only real playing counts as listening, a jump does not. */
function progress(sec) {
  const d = sec - pos;
  if (now?.playing && d > 0 && d < 3) listened += d;
  pos = sec; stamp = performance.now();
}
function playing(yes) {
  if (!now) return;
  if (!yes) pos = spot();
  stamp = performance.now();
  if (now.playing === yes) return;
  now.playing = yes; changed();
}
function sounds() { // the song has really started
  bad = 0; if (now) now.waiting = false;
  playing(true);
  settle({ ok: true, message: `${lost && queue[at]?.alt ? `саме «${lost.what}» повністю не дають (${lost.why}), тому ` : ''}грає всередині SkyNet: «${label()}»${name ? `, ${name}` : ''}${queue.length - at > 1 ? `, далі ще ${queue.length - at - 1}` : ''}` });
}
const label = () => [now?.artist, now?.title].filter(Boolean).join(' — ');

/* ---------- <audio> ---------- */
const mine = () => now && now.src !== 'sc';
audio.ontimeupdate = () => { if (mine() && !audio.paused) progress(audio.currentTime); };
audio.onplaying = () => { if (mine()) sounds(); };
audio.onpause = () => { if (mine() && !audio.ended) playing(false); };
audio.onseeked = () => { if (mine()) { pos = audio.currentTime; stamp = performance.now(); tell(); } };
audio.ondurationchange = () => { if (mine() && isFinite(audio.duration)) { now.duration = audio.duration; emit('player'); } };
audio.onended = () => { if (mine()) over(); };
audio.onerror = () => { if (mine() && audio.getAttribute('src')) failed('файл не відтворюється'); };

/* ---------- SoundCloud's widget ---------- */
let frame = null, set = null; // set: a playlist or an artist's page inside the widget {order: numbers of its songs, k: which one plays, cut: previews passed over}
const ask = (method, value = null) => frame?.contentWindow?.postMessage(JSON.stringify({ method, value }), WIDGET);
function widget(url) { // a new frame for every song: nothing late can come from the one before
  let box = $('#sc-seat');
  if (!box) { box = document.createElement('div'); box.id = 'sc-seat'; document.body.append(box); }
  frame = document.createElement('iframe');
  Object.assign(frame, { title: 'SoundCloud', allow: 'autoplay; encrypted-media' });
  frame.sandbox = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'; // same-origin is its own origin, not ours
  set = null;
  const more = { auto_play: true, hide_related: true, show_comments: false, show_teaser: false, show_reposts: false, buying: false, sharing: false, download: false, visual: false };
  frame.src = `${WIDGET}/player/?url=${encodeURIComponent(url)}&${new URLSearchParams(more)}`;
  box.replaceChildren(frame);
}
addEventListener('message', (e) => {
  if (!frame || e.source !== frame.contentWindow || e.origin !== WIDGET) return;
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (now?.src !== 'sc') return;
  const v = m.value;
  if (m.method === 'ready') {
    ['play', 'pause', 'finish', 'playProgress', 'seek', 'error'].forEach((x) => ask('addEventListener', x));
    if (!now.set) ask('getCurrentSound'); // a song given only in part is passed over before it sounds
    ask(now.set ? 'getSounds' : 'play');
  } else if (m.method === 'play') { ask('getCurrentSound'); ask('getDuration'); } else if (m.method === 'playProgress') {
    const first = now.waiting; if (!now.playing) playing(true);
    progress((v?.currentPosition || 0) / 1000); if (first && !now.set) sounds();
  } else if (m.method === 'pause') { if (!now.waiting) playing(false); } else if (m.method === 'seek') { pos = (v?.currentPosition || 0) / 1000; stamp = performance.now(); tell(); } else if (m.method === 'getDuration' && v) { now.duration = v / 1000; emit('player'); } else if (m.method === 'getSounds' && Array.isArray(v)) opened(v);
  else if (m.method === 'getCurrentSound' && v) {
    if (v.policy === 'SNIP' && !now.set) {
      if (queue.length - at > 1) return failed('SoundCloud дає лише уривок');
      toast('SoundCloud дає лише уривок цієї пісні: повна там тільки з підпискою');
    }
    if (now.set) {
      if (now.sound?.link === v.permalink_url) return; // the widget says «play» again after a pause
      if (v.policy === 'SNIP' || v.policy === 'BLOCK') { if (++set.cut > 8 || !step(1)) failed('SoundCloud дає лише уривки цих пісень'); return; }
      store.set('scHeard', [...store.get('scHeard', []).filter(([id]) => id !== v.id), [v.id, Date.now()]].slice(-400));
      now.sound = { title: v.title || '', artist: v.user?.username || now.artist || '', link: v.permalink_url || '', cover: v.artwork_url?.replace('-large', '-t500x500') || '' };
      Object.assign(now, { title: v.title || now.title, artist: v.user?.username || now.artist, cover: v.artwork_url?.replace('-large', '-t500x500') || now.cover, art: v.artwork_url || now.art, link: v.permalink_url || now.link });
      return now.waiting ? sounds() : changed();
    }
    changed();
  } else if (m.method === 'finish') { if (!now.set || !step(1, 'done')) over(); } else if (m.method === 'error') failed('SoundCloud не дає грати цю пісню поза своїм сайтом');
});

/** The songs of a set are known. An artist's page goes in a new order every time, and what has not sounded here yet comes first. */
function opened(v) {
  const cut = (x) => x?.policy === 'SNIP' || x?.policy === 'BLOCK', names = new Set();
  let order = v.map((_, i) => i).filter((i) => !cut(v[i])); // SoundCloud says at once which songs it gives only a piece of
  if (now.shuffle) {
    const old = store.get('scHeard', []), when = (i) => old.findIndex(([id]) => id === v[i]?.id), key = order.map((i) => when(i) + Math.random());
    const lately = (i) => when(i) >= 0 && Date.now() - old[when(i)][1] < 3 * 864e5;
    const rank = new Map(order.map((i, k) => [i, key[k]]));
    order = order.sort((a, b) => rank.get(a) - rank.get(b)).filter((i) => !v[i]?.title || !names.has(v[i].title) && names.add(v[i].title));
    if (now.take) order = order.filter((i) => !lately(i)); // in a mix nothing comes back so soon; asked for by name, it does
    if (!order.length && v.some((x) => !cut(x))) return failed('ці пісні щойно були');
  }
  if (!order.length) return failed(v.length ? 'SoundCloud дає лише уривки цих пісень' : 'на цій сторінці немає пісень');
  set = { order, k: 0, cut: 0, late: 0, n: 1 };
  if (order[0]) ask('skip', order[0]); else ask('play');
}
/** Another song of the same set; false when there is none, or when only a few from it were wanted. */
function step(d, end = '') {
  if (!set || set.k + d < 0 || set.k + d >= set.order.length) return false;
  if (end || !now.waiting) { if (now.take && set.n >= now.take) return false; set.n++; }
  if (now.sound) report(end || 'skip');
  set.k += d; listened = 0; pos = 0; stamp = performance.now(); now.sound = null;
  ask('skip', set.order[set.k]);
  return true;
}

/* ---------- the queue ---------- */
/** The next song; the other copies of a song that has played (`alt`) are only for when it does not play. */
const after = () => { let i = at + 1; while (queue[i]?.alt) i++; return i < queue.length ? i : -1; };
let guard = 0;
/** The picture as this window opens it (`cover`) and as the core knows it (`art`). The address may turn out to be empty. */
function picture(t) {
  const cover = place(t.cover);
  if (cover) { const im = new Image(); im.onerror = () => { t.cover = ''; if (now?.cover === cover) { now.cover = now.art = ''; changed(); } }; im.src = cover; }
  return { cover, art: (t.cover || '').replace(/^(\/.*)\?.*/, '$1') };
}
function quietAll() { audio.pause(); audio.removeAttribute('src'); frame?.remove(); frame = null; }
async function load(i, end = 'skip') {
  const my = ++turn, t = queue[i];
  clearTimeout(guard);
  if (now) report(end);
  if (!t) return stop();
  at = i; pos = 0; stamp = performance.now(); listened = 0;
  quietAll();
  now = { ...t, ...picture(t), playing: false, waiting: true };
  changed();
  const late = () => { // on an artist's page two more songs are tried before the page is given up
    if (my !== turn || !now?.waiting) return;
    if (now.set && set && set.late++ < 2 && step(1)) guard = setTimeout(late, 5000); else failed('не відповідає');
  };
  guard = setTimeout(late, WAIT);
  if (!t.url) { // heard in another program: find where it can be played
    try { Object.assign(t, await api('/player/resolve', 'POST', { id: t.id })); } catch (e) { if (my === turn) failed(e.message); return; }
    if (my !== turn) return; // another song was chosen meanwhile
    now = { ...now, ...t, ...picture(t) };
  }
  if (t.src === 'sc') return widget(t.url);
  audio.src = place(t.url);
  try { await audio.play(); } catch (e) { if (my === turn && e.name === 'NotAllowedError') { now.waiting = false; clearTimeout(guard); changed(); settle({ ok: false, message: 'вікно ще не дозволяє звук: натисни Грати на вкладці «Музика»' }); } }
}
function failed(why) {
  if (!now) return;
  clearTimeout(guard);
  const title = label(); listened = 0; bad++; lost ||= { what: title, why };
  if (at < queue.length - 1 && bad < 5) { now = null; load(at + 1); return; } // the next one, silently: one dead song is not news
  stop(); settle({ ok: false, message: `не заграло «${title}»: ${why}` });
  toast(`Не заграло «${title}»: ${why}`);
}
function over() { if (after() > 0) load(after(), 'done'); else { report('done'); turn++; quietAll(); now.playing = false; now.waiting = false; pos = 0; changed(); } }
function stop() { turn++; clearTimeout(guard); quietAll(); queue = []; at = -1; name = ''; now = null; changed(); }

export const player = {
  get now() { return now; },
  get position() { return now ? spot() : 0; },
  get queue() { return queue; }, get at() { return at; }, get name() { return name; },
  /** Plays these songs from number `i`. Resolves when the first one really sounds, or with the reason why not. */
  play(tracks, i = 0, title = '') {
    settle({ ok: false, message: 'поставили інше' });
    queue = tracks.map((t) => ({ ...t })); name = title; bad = 0; lost = null;
    const done = new Promise((r) => { settled = r; });
    load(i, 'stop');
    return done;
  },
  /** Puts songs right after the current one, or at the end. */
  add(tracks, next = false) { if (!now) return this.play(tracks); queue.splice(next ? at + 1 : queue.length, 0, ...tracks.map((t) => ({ ...t }))); emit('player'); },
  /** What to play after the song that was asked for, found while it already plays. */
  more(id, tracks) { if (queue[at]?.id === id && after() < 0) this.add(tracks); },
  drop(i) { if (i !== at && queue[i]) { queue.splice(i, 1); if (i < at) at--; emit('player'); } },
  toggle() { return now?.playing ? this.pause() : this.resume(); },
  resume() {
    if (!now || now.playing || now.waiting) return;
    if (now.src === 'sc') { if (!frame) return load(at); return ask('play'); }
    if (!audio.getAttribute('src')) return load(at);
    audio.play().catch(() => failed('файл не відтворюється'));
  },
  pause() { if (!now) return; if (now.src === 'sc') ask('pause'); else audio.pause(); playing(false); },
  next() { if (now?.set && step(1)) return; if (after() > 0) load(after()); else toast('Це остання пісня в черзі'); },
  prev() { if (spot() > 4 || (!at && !(now?.set && set?.k))) return this.seek(0); if (now?.set && step(-1)) return; if (at > 0) load(at - 1); },
  jump(i) { if (i === at) this.toggle(); else if (queue[i]) load(i); },
  seek(sec) { if (!now) return; pos = sec; stamp = performance.now(); if (now.src === 'sc') ask('seekTo', Math.round(sec * 1000)); else audio.currentTime = sec; emit('player'); },
  liked(yes) { if (now) now.liked = yes; if (queue[at]) queue[at].liked = yes; emit('player'); },
  stop,
};

/** Another program goes quiet, and these songs play here. */
export async function start(tracks, i = 0, name = '') {
  if (!player.now?.playing) await api('/player/hush', 'POST').catch(() => {});
  const r = await player.play(tracks, i, name);
  if (!r.ok && r.message !== 'поставили інше') throw new Error(r.message);
}
/** Music for a moment ({game}, {mode} or {part}; nothing: for right now): its own playlist, or a fresh mix. */
export async function startMoment(kind = '', value = '') {
  const m = await api(`/player/mix?kind=${encodeURIComponent(kind)}&value=${encodeURIComponent(value)}`);
  return start(m.tracks, 0, m.name);
}

/** The keyboard's media keys and Windows' own panel. */
function keys() {
  const s = navigator.mediaSession; if (!s) return;
  if (!mine()) { s.metadata = null; return; }
  s.metadata = new MediaMetadata({ title: now.title, artist: now.artist || '', artwork: now.cover ? [{ src: now.cover }] : [] });
  for (const [k, f] of [['play', 'resume'], ['pause', 'pause'], ['nexttrack', 'next'], ['previoustrack', 'prev']]) s.setActionHandler(k, () => player[f]());
}

/** The widget is seen on the Music tab, over the place left for it; elsewhere it plays on out of sight. */
export function seat(el) {
  const box = $('#sc-seat'); if (!box) return;
  const r = el?.isConnected && now?.src === 'sc' ? el.getBoundingClientRect() : null;
  box.classList.toggle('here', !!r?.width);
  if (r?.width) box.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
}
on('tab', () => seat(null));
