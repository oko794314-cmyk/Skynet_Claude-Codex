// «Музика»: spin the record to wind the song; on the right, search, playlists and what comes next.
import { $, $$, icon, esc, store, toast, clamp, pad, calm, sheet, on, plural } from '../core/lib.js';
import { head, btn, ask, choose } from '../core/page.js';
import { music } from '../core/music.js';
import { player, seat, start, startMoment } from '../core/player.js';
import { pref, setPref } from '../core/prefs.js';
import { modes } from './modes.js';
import { pickFolder } from './settings.js';
import { levels } from '../core/sound.js';
import { host, api, coreUrl } from '../core/host.js';

const clock = (s) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
const art = (inner, a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><rect width="100" height="100" fill="url(#g)"/>${inner}</svg>`)}`;
const COVERS = [
  art('<circle cx="50" cy="42" r="21" fill="#f0b486"/><path d="M0 74h14V58h16v16h8V48h18v26h10V62h14v12h20v26H0Z" fill="#2a1b2e"/>', '#7a4a6e', '#3a2438'),
  art('<circle cx="74" cy="26" r="16" fill="#f5ebdd"/><path d="M0 74h100M0 82h100" stroke="#cfe0f0" stroke-width="3" fill="none"/>', '#8fb4d8', '#33475e'),
  art('<path d="M14 82 40 38l14 24 10-15 22 35Z" fill="#f5ebdd"/>', '#c9aee8', '#54406e'),
];
const DEMO = [['Вечірнє місто', 'Проба звуку'], ['Нічний потяг', 'Проба звуку'], ['Перший сніг', 'Проба звуку']];
const DEMO_LIB = () => {
  const t = DEMO.map(([title, artist], i) => ({ id: `d${i}`, src: 'file', title, artist, cover: COVERS[i], duration: 64 }));
  return { lists: [{ id: 'l1', name: 'Катка в CS2', when: { game: 'CS2' }, tracks: [t[1], t[2], t[0]], by: 'me' }, { id: 'l2', name: 'Під навчання', when: { mode: 'Навчання' }, tracks: [t[2], t[0]], by: 'skynet' }],
    mixes: [{ id: 'part:evening', name: 'Вечір', when: { part: 'evening' }, n: 9, covers: [COVERS[0], COVERS[2]] }], often: t, liked: [], files: 0, folders: [] };
};
const PARTS = { morning: 'Ранок', day: 'День', evening: 'Вечір', night: 'Ніч' };
const FROM = { file: 'твій файл', audius: 'Audius', sc: 'SoundCloud' };
const songsN = (n) => plural(n, 'пісня', 'пісні', 'пісень');
let lastHeard = '', since = 0;
/** Another program's song counts after 45 seconds, and only when it is as long as a song: not an advert, not a stream. */
async function remember(n) {
  if (!host.real || !n?.title || !n.playing || n.own || n.app === 'skynet') return;
  if (n.title !== lastHeard) { lastHeard = n.title; since = performance.now(); return; }
  if (!since || performance.now() - since < 45000 || n.duration < 80 || n.duration > 900) return;
  since = 0;
  api('/player/seen', 'POST', { title: n.title, artist: n.artist || '', app: n.app || '' }).catch(() => {});
}
setInterval(() => remember(music.now), 4000); // the agent notices what you play, wherever you are in the app

/** The person's own browser: with the small extension SkyNet plays in the SoundCloud tab they already have. */
function connectSheet(done) {
  sheet('Музика у твоїй вкладці SoundCloud', (b, close) => {
    b.innerHTML = `<p>Скайнет вмикатиме пісні просто у відкритій вкладці, фоном. Один раз додай йому «руку» в браузер:</p>
      <ol class="steps3"><li>Відкрий у браузері <b>chrome://extensions</b> ${btn('Скопіювати', 'copy', 'data-x="copy"')}</li><li>Угорі праворуч увімкни <b>Режим розробника</b></li><li>Перетягни туди теку <b>extension</b> ${btn('Показати теку', 'folder', 'data-x="folder"')}</li></ol>
      <p class="muted">Те саме розширення працює для плагіна Chrome. У вкладці треба бути увійденим в акаунт SoundCloud, інакше сайт не дає слухати.</p><p class="joined" role="status"></p>`;
    const show = async () => {
      const s = await api('/music/link').catch(() => null); if (!s || !b.isConnected) return;
      $('.joined', b).textContent = s.connected ? (s.tabs ? 'З’єднано, вкладку SoundCloud бачу.' : 'З’єднано. Відкрий soundcloud.com, і можна просити музику.') : s.problem || 'Чекаю на браузер…';
      $('.joined', b).classList.toggle('ok', s.connected);
      done(s);
    };
    b.onclick = (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (x === 'copy') navigator.clipboard.writeText('chrome://extensions').then(() => toast('Скопійовано, встав в адресний рядок')).catch(() => toast('Введи адресу вручну: chrome://extensions'));
      if (x === 'folder') api('/music/folder', 'POST').catch((err) => toast(err.message));
    };
    show(); const t = setInterval(show, 1500);
    b.closest('dialog').addEventListener('close', () => clearInterval(t));
  });
}

/** Where the music is taken from and whether it may start by itself. */
function setupSheet(lib, done) {
  sheet('Налаштування музики', (b) => {
    const pick = (key, options) => `<div class="seg">${options.map(([v, t]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${pref(key) === v}">${t}</button>`).join('')}</div>`;
    const draw = () => {
      b.innerHTML = `<div class="mset"><h3>Вмикати музику для гри чи режиму</h3>${pick('musicSelf', [[false, 'Спершу питай'], [true, 'Сам вмикай']])}
        <h3>Де грати</h3>${pick('musicTab', [[false, 'Тут, у SkyNet'], [true, 'У моїй вкладці SoundCloud']])}${pref('musicTab') ? btn('Під’єднати браузер', 'link', 'data-x="link"') : ''}
        <h3>Мої файли</h3><p class="muted">Теку «Музика» бачу сам. ${lib.files ? `Знайшов ${lib.files} ${songsN(lib.files)}.` : 'Пісень там поки немає.'}</p>
        ${lib.folders.map((f, i) => `<div class="mfolder"><span data-own>${esc(f)}</span><button type="button" class="round" data-x="unfolder" data-i="${i}" aria-label="Прибрати теку">${icon('x', 16)}</button></div>`).join('')}${btn('Додати теку', 'folder', 'data-x="folder"')}
        <h3>Чого я навчився</h3><p class="muted">Рахую, що ти слухаєш у грі, в режимі й у різний час дня. Плейлисти й улюблені залишаться.</p>${btn('Забути, що я слухав', 'trash-2', 'data-x="forget"')}</div>`;
    };
    const folders = (l) => api('/player/folders', 'PUT', { folders: l }).then((r) => { Object.assign(lib, r); draw(); done(); }).catch((e) => toast(e.message));
    b.onclick = (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.set) { setPref(t.dataset.set, t.dataset.v === 'true'); draw(); return; }
      const x = t.dataset.x; if (!x) return;
      if (!host.real) { toast('Це працює в додатку'); return; }
      if (x === 'link') connectSheet(() => {});
      if (x === 'folder') pickFolder((f) => folders([...lib.folders, f]));
      if (x === 'unfolder') folders(lib.folders.filter((_, i) => i !== +t.dataset.i));
      if (x === 'forget') api('/player/learned', 'DELETE').then(() => { toast('Забув'); done(); }).catch((err) => toast(err.message));
    };
    draw();
  });
}

export const musicTab = { mount(main) {
  const likes = () => store.get('likes', []), liked = () => (music.now?.own ? !!music.now.own.liked : likes().includes(music.now?.title));
  const R = 48, L = 2 * Math.PI * R;
  main.innerHTML = `<div class="page vinyl-page">${head('<span class="t" data-own></span>', '<span class="from">Крути платівку, щоб перемотати.</span>', `<button type="button" class="round" data-m="setup" aria-label="Налаштування музики">${icon('settings-2', 20)}</button>`)}<div class="deck">
    <div class="player"><div class="turntable"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" class="rail"/><circle cx="50" cy="50" r="${R}" class="prog"/><circle r="1.7" class="knob"/></svg><div class="vinyl" role="slider" tabindex="0" aria-label="Перемотати пісню"><div class="disc"></div><div class="label"><b data-own></b><em></em><small></small></div></div><i class="pivot"></i><i class="arm"><i></i></i></div>
      <label class="seekrow"><small class="at">00:00</small><input type="range" class="seek" min="0" max="1000" value="0" aria-label="Перемотати пісню"><small class="all">00:00</small></label>
      <div class="pill-bar"><button type="button" class="round" data-m="prev" aria-label="Попередня">${icon('skip-back', 22)}</button><button type="button" class="go" data-m="toggle"></button><button type="button" class="round" data-m="next" aria-label="Наступна">${icon('skip-forward', 22)}</button><button type="button" class="round like" data-m="like" aria-label="Подобається">${icon('heart', 21)}</button></div><div class="scslot" hidden></div>
      <label class="volrow">${icon('volume-2', 18)}<input type="range" class="vol" min="0" max="100" aria-label="Гучність"></label></div>
    <aside class="mshelf"><form class="mfind" role="search">${icon('search', 18)}<input type="search" aria-label="Знайти музику" placeholder="Пісня, виконавець або посилання"></form><div class="mlib"></div></aside></div></div>`;
  const v = $('.vinyl', main), vol = $('.vol', main), knob = $('.knob', main), bar = $('.seek', main);
  let angle = 0, last = performance.now(), raf, spinning = false, was = '', drawn = 0, turned = null;
  const disc = $('.disc', main), prog = $('.prog', main), small = $('.label small', main), at = $('.at', main), whole = $('.all', main), row = $('.seekrow', main), table = $('.turntable', main);
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  let seen, lib = host.real ? { lists: [], mixes: [], often: [], liked: [], files: 0, folders: [] } : DEMO_LIB(), found = null, open = '', busy = false, asked = 0;
  const shelf = $('.mlib', main), slot = $('.scslot', main), field = $('.mfind input', main);
  const load = async () => { if (host.real) { try { lib = await api('/player'); } catch { return; } } if (shelf.isConnected) draw(); };
  const pic = (t, n = 22) => `<i>${icon('music', n)}${t.cover ? `<u style="background-image:url('${esc(host.real && t.cover.startsWith('/') ? coreUrl(t.cover) : t.cover)}')"></u>` : ''}<em></em><em></em><em></em></i>`;
  const line = (t, i, from, tool) => `<div class="msong" data-id="${esc(t.id)}" aria-current="${!!music.now && (music.now.own ? music.now.own.id === t.id : music.now.title === t.title)}"><button type="button" data-from="${from}" data-i="${i}">${pic(t)}<span><b data-own>${esc(t.title)}</b><small data-own>${esc(t.artist || '')}</small></span></button>${tool}</div>`;
  const tool = (what, ic, label, i) => `<button type="button" class="round" data-t="${what}" data-i="${i}" aria-label="${label}" title="${label}">${icon(ic, 17)}</button>`;
  const whenName = (w) => w.game || w.mode || PARTS[w.part] || '';
  const tile = (attr, name, note, covers, ic) => `<button type="button" class="mtile" ${attr}><i class="n${covers.length >= 4 ? 4 : covers.length ? 1 : 0}">${covers.length ? covers.slice(0, covers.length >= 4 ? 4 : 1).map((c) => `<u style="background-image:url('${esc(host.real && c.startsWith('/') ? coreUrl(c) : c)}')"></u>`).join('') : icon(ic, 26)}</i><b data-own>${esc(name)}</b><small>${note}</small></button>`;
  const coversOf = (p) => p.tracks.map((t) => t.cover).filter(Boolean);
  const opened = () => (open === 'liked' ? { id: 'liked', name: 'Улюблені', tracks: lib.liked, when: {} } : lib.lists.find((p) => p.id === open));
  const sets = { found: () => found || [], list: () => opened()?.tracks || [], often: () => lib.often, next: () => player.queue };
  function draw() {
    const p = opened();
    if (busy) shelf.innerHTML = '<p class="muted" role="status">Шукаю…</p>';
    else if (found) shelf.innerHTML = `<header><h2>Знайшов</h2>${btn('Закрити', 'x', 'data-t="unfind"')}</header>${found.length ? found.map((t, i) => line(t, i, 'found', tool('add', 'plus', 'Додати в плейлист', i))).join('') : '<p class="muted">Нічого не знайшов. Спробуй інакше або встав посилання на SoundCloud.</p>'}`;
    else if (p) shelf.innerHTML = `<header><button type="button" class="round" data-t="back" aria-label="Назад">${icon('chevron-left', 20)}</button><h2 ${p.id === 'liked' ? '' : 'data-own'}>${esc(p.name)}</h2></header>
      <div class="acts">${btn('Грати', 'play', 'data-t="play"', true)}${p.id === 'liked' ? '' : `${btn(p.when.game || p.when.mode || p.when.part ? esc(whenName(p.when)) : 'Коли вмикати', 'clock', 'data-t="tie"')}<button type="button" class="round" data-t="rename" aria-label="Перейменувати">${icon('pencil', 17)}</button><button type="button" class="round" data-t="delete" aria-label="Видалити плейлист">${icon('trash-2', 17)}</button>`}</div>
      ${p.tracks.map((t, i) => line(t, i, 'list', p.id === 'liked' ? tool('add', 'plus', 'Додати в плейлист', i) : tool('out', 'x', 'Прибрати з плейлиста', i))).join('') || '<p class="muted">Тут поки порожньо. Знайди пісню вгорі й натисни плюс.</p>'}`;
    else {
      const next = player.now ? player.queue.map((t, i) => [t, i]).slice(player.at + 1).filter(([t]) => !t.alt).slice(0, 6) : [];
      shelf.innerHTML = `<h2>Плейлисти</h2><div class="mtiles">${lib.mixes.map((m, i) => tile(`data-t="mix" data-i="${i}"`, m.name, 'мікс від SkyNet', m.covers, 'sparkles')).join('')}${lib.liked.length ? tile('data-t="open" data-i="liked"', 'Улюблені', `${lib.liked.length} ${songsN(lib.liked.length)}`, lib.liked.map((t) => t.cover).filter(Boolean), 'heart') : ''}${lib.lists.map((l) => tile(`data-t="open" data-i="${l.id}"`, l.name, whenName(l.when) ? `<span data-own>${esc(whenName(l.when))}</span>` : `${l.tracks.length} ${songsN(l.tracks.length)}`, coversOf(l), 'music')).join('')}<button type="button" class="mtile new" data-t="new"><i>${icon('plus', 26)}</i><b>Новий</b><small>плейлист</small></button></div>
        ${next.length ? `<h2>Далі${player.name ? ` · <span data-own>${esc(player.name)}</span>` : ''}</h2>${next.map(([t, i]) => line(t, i, 'next', tool('unqueue', 'x', 'Прибрати з черги', i))).join('')}` : lib.often.length ? `<h2>Часто слухаєш</h2>${lib.often.slice(0, 6).map((t, i) => line(t, i, 'often', tool('add', 'plus', 'Додати в плейлист', i))).join('')}` : '<p class="muted">Знайди пісню вгорі або попроси мене в чаті. Я запам’ятаю, що ти слухаєш у якій грі, і збиратиму мікси.</p>'}`;
    }
  }
  /** A changed playlist is kept in the core; the list on the screen is what it answered. */
  const change = async (p, x) => {
    const b = { name: p.name, when: p.when, tracks: p.tracks.map((t) => t.id), ...x };
    if (!host.real) { Object.assign(p, { name: b.name, when: b.when, tracks: p.tracks.filter((t) => b.tracks.includes(t.id)) }); draw(); return; }
    try { await api(`/player/lists/${p.id}`, 'PUT', b); } catch (e) { toast(e.message); }
    await load();
  };
  const create = async (tracks = []) => {
    const name = await ask('Новий плейлист', '', 'Наприклад, Катка в CS2', 'Створити'); if (!name) return;
    if (!host.real) { lib.lists.unshift({ id: `l${Date.now()}`, name, when: {}, tracks, by: 'me' }); open = lib.lists[0].id; found = null; draw(); return; }
    try { const p = await api('/player/lists', 'POST', { name, tracks: tracks.map((t) => t.id) }); open = tracks.length ? open : p.id; if (tracks.length) toast(`Додав у «${name}»`); await load(); } catch (e) { toast(e.message); }
  };
  const addTo = (t) => choose('Куди додати', [...lib.lists.map((p) => ({ id: p.id, name: p.name, icon: 'music' })), { id: '+', name: 'Новий плейлист', icon: 'plus' }], async (id) => {
    if (id === '+') { create([t]); return; }
    const p = lib.lists.find((x) => x.id === id); if (p.tracks.some((x) => x.id === t.id)) { toast('Вона там уже є'); return; }
    if (!host.real) { p.tracks.push(t); draw(); } else await change(p, { tracks: [...p.tracks.map((x) => x.id), t.id] });
    toast(`Додав у «${p.name}»`);
  });
  const tieTo = (p) => choose('Коли вмикати цей плейлист', [{ id: 'game', name: 'Коли запускаю гру', icon: 'gamepad-2' }, ...modes.all().map((m) => ({ id: `mode:${m.name}`, name: m.name, icon: m.icon, note: 'режим' })), ...Object.entries(PARTS).map(([k, n]) => ({ id: `part:${k}`, name: n, icon: 'clock', note: 'час дня' })), { id: '', name: 'Тільки коли прошу', icon: 'x' }], async (id) => {
    if (id === 'game') { const g = await ask('Яка гра?', p.when.game || '', 'CS2', 'Готово'); if (g) change(p, { when: { game: g } }); return; }
    const [k, v] = id.split(/:(.*)/); change(p, { when: v ? { [k]: v } : {} });
  });
  const begin = (tracks, i, name) => {
    if (!tracks.length) { toast('Тут ще немає пісень'); return; }
    if (host.real) { start(tracks, i, name).catch((e) => toast(e.message)); return; }
    for (let n = 0; n < DEMO.length && music.now?.title !== tracks[i].title; n++) music.next();
    music.play();
  };
  field.oninput = () => { if (!field.value.trim() && found) { found = null; asked++; draw(); } };
  $('.mfind', main).onsubmit = async (e) => {
    e.preventDefault(); const q = field.value.trim(), my = ++asked; if (!q) return;
    if (!host.real) { found = lib.often.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q.toLowerCase())); draw(); return; }
    busy = true; draw();
    let got = []; try { got = await api(`/player/search?q=${encodeURIComponent(q)}`); } catch (err) { toast(err.message); }
    if (my !== asked) return;
    busy = false; found = got; draw();
  };
  const off = [on('playlists', load), on('learned', load), on('player', () => { if (!found && !busy) draw(); })];
  draw(); load();
  function frame(t) {
    const n = music.now, dt = t - last; last = t;
    if (n?.playing && !spinning && !calm()) angle += dt * .03;
    if (angle !== turned) { turned = angle; disc.style.rotate = `${angle}deg`; }
    raf = requestAnimationFrame(frame);
    if (t - drawn < 90 && !spinning && n === seen) return; // only the record needs every frame
    drawn = t; seen = n;
    const frac = n?.duration ? clamp(music.position / n.duration, 0, 1) : 0, a = frac * 6.2832;
    prog.style.strokeDasharray = `${frac * L} ${L}`;
    knob.setAttribute('cx', 50 + R * Math.cos(a)); knob.setAttribute('cy', 50 + R * Math.sin(a));
    put(small, n ? clock(music.position) : '');
    row.classList.toggle('off', !music.canSeek);
    table.classList.toggle('wait', music.waiting);
    bar.disabled = !music.canSeek;
    if (!bar.matches(':active')) {
      bar.value = frac * 1000; bar.style.setProperty('--v', `${frac * 100}%`);
      put(at, clock(n ? music.position : 0)); put(whole, clock(n?.duration || 0));
    }
    const k = `${n?.title}|${n?.playing}|${n?.cover}|${liked()}|${n?.own?.id}`;
    if (k !== was) {
      was = k;
      const own = !host.real && COVERS[DEMO.findIndex(([title]) => title === n?.title)], o = n?.own;
      $('.from', main).innerHTML = o ? `<span data-own>${esc(o.artist || '')}</span>${o.link ? ` · <a href="${esc(o.link)}" target="_blank" rel="noreferrer">${FROM[o.src]}</a>` : ` · ${FROM[o.src] || ''}`}` : 'Крути платівку, щоб перемотати.';
      slot.hidden = o?.src !== 'sc';
      $('.t', main).textContent = n?.title || 'Тихо';
      $('.label b', main).textContent = n?.title || 'Тихо';
      $('.label', main).style.backgroundImage = n?.cover || own ? `url("${n.cover || own}")` : '';
      $('[data-m=toggle]', main).innerHTML = icon(n?.playing ? 'pause' : 'play', 26, 2.2);
      $('[data-m=toggle]', main).setAttribute('aria-label', n?.playing ? 'Пауза' : 'Грати');
      table.classList.toggle('on', !!n?.playing);
      $('.like', main).setAttribute('aria-pressed', liked());
      $$('.msong', shelf).forEach((x) => x.setAttribute('aria-current', !!n && (o ? x.dataset.id === o.id : $('b', x).textContent === n.title)));
    }
    seat(slot.hidden ? null : slot);
    if (!vol.matches(':active')) { vol.value = levels.get('volume'); vol.style.setProperty('--v', `${vol.value}%`); }
  }
  // while it is dragged only the numbers move; the song jumps once, when it is let go
  bar.oninput = () => { bar.style.setProperty('--v', `${bar.value / 10}%`); $('.at', main).textContent = clock((music.now?.duration || 0) * bar.value / 1000); };
  bar.onchange = () => music.seek((music.now?.duration || 0) * bar.value / 1000);
  vol.oninput = () => { levels.set('volume', +vol.value); vol.style.setProperty('--v', `${vol.value}%`); };
  v.onpointerdown = (e) => {
    e.preventDefault(); v.setPointerCapture(e.pointerId); spinning = true;
    const r = v.getBoundingClientRect(), a = (ev) => Math.atan2(ev.clientY - r.top - r.height / 2, ev.clientX - r.left - r.width / 2) * 180 / Math.PI;
    let prev = a(e), pos = music.position;
    v.onpointermove = (ev) => { let d = a(ev) - prev; if (d > 180) d -= 360; if (d < -180) d += 360; prev = a(ev); angle += d; pos = clamp(pos + d / 12, 0, music.now?.duration || 0); if (music.canSeek && !host.real) music.seek(pos); };
    v.onpointerup = v.onpointercancel = () => { v.onpointermove = null; v.onpointerup = v.onpointercancel = null; spinning = false; if (!music.canSeek) toast('Тут перемотати не вийде'); else if (host.real) music.seek(pos); };
  };
  v.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (d && music.canSeek) { e.preventDefault(); music.seek(clamp(music.position + d, 0, music.now.duration)); } };
  main.onclick = (e) => {
    const a = e.target.closest('.from a');
    if (a && host.real) { e.preventDefault(); api('/system/open-url', 'POST', { url: a.href }).catch((err) => toast(err.message)); return; }
    const f = e.target.closest('[data-from]');
    if (f) {
      const from = f.dataset.from, i = +f.dataset.i;
      if (from === 'next') player.jump(i);
      else if (from === 'found') begin([found[i]], 0, ''); // one song was looked for, not the whole page of answers
      else begin(sets[from](), i, from === 'list' ? opened().name : '');
      return;
    }
    const t = e.target.closest('[data-t]');
    if (t) {
      const p = opened(), i = t.dataset.i, x = t.dataset.t;
      if (x === 'unfind') { found = null; field.value = ''; draw(); }
      if (x === 'back') { open = ''; draw(); }
      if (x === 'open') { open = i; draw(); }
      if (x === 'new') create();
      if (x === 'mix') { const m = lib.mixes[i]; if (host.real) startMoment(...Object.entries(m.when)[0]).catch((err) => toast(err.message)); else begin(lib.often, 0, m.name); }
      if (x === 'play') begin(p.tracks, 0, p.name);
      if (x === 'tie') tieTo(p);
      if (x === 'rename') ask('Назва плейлиста', p.name).then((n) => { if (n) change(p, { name: n }); });
      if (x === 'out') change(p, { tracks: p.tracks.filter((_, k) => k !== +i).map((y) => y.id) });
      if (x === 'unqueue') player.drop(+i);
      if (x === 'add') addTo((found || (p ? p.tracks : lib.often))[i]);
      if (x === 'delete') choose(`Видалити «${p.name}»?`, [{ id: 'yes', name: 'Видалити плейлист', icon: 'trash-2', note: 'пісні лишаться' }], async () => {
        if (host.real) { try { await api(`/player/lists/${p.id}`, 'DELETE'); } catch (err) { toast(err.message); } } else lib.lists = lib.lists.filter((l) => l !== p);
        open = ''; await load();
      });
      return;
    }
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    if (m === 'setup') { setupSheet(lib, load); return; }
    if (m === 'like' && music.now?.own) { const o = music.now.own, yes = !o.liked; player.liked(yes); api('/player/like', 'POST', { id: o.id, on: yes }).then(load).catch((err) => { player.liked(!yes); toast(err.message); }); return; }
    if (m === 'like') { const t = music.now?.title; if (!t) return; const l = likes(); store.set('likes', l.includes(t) ? l.filter((x) => x !== t) : [...l, t]); toast(l.includes(t) ? 'Прибрав із улюблених' : 'Додав в улюблені'); } else music[m]();
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); main.onclick = null; seat(null); off.forEach((x) => x?.()); };
} };
