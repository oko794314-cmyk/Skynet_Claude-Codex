// «Музика»: spin the record to wind the song; on the right, what you listen to most.
import { $, $$, icon, esc, store, toast, clamp, pad, calm } from '../core/lib.js';
import { head } from '../core/page.js';
import { music } from '../core/music.js';
import { levels } from '../core/sound.js';
import { openUrl } from '../core/actions.js';
import { host } from '../core/host.js';

const clock = (s) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
const art = (inner, a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><rect width="100" height="100" fill="url(#g)"/>${inner}</svg>`)}`;
const COVERS = [
  art('<circle cx="50" cy="42" r="21" fill="#f0b486"/><path d="M0 74h14V58h16v16h8V48h18v26h10V62h14v12h20v26H0Z" fill="#2a1b2e"/>', '#7a4a6e', '#3a2438'),
  art('<circle cx="74" cy="26" r="16" fill="#f5ebdd"/><path d="M0 74h100M0 82h100" stroke="#cfe0f0" stroke-width="3" fill="none"/>', '#8fb4d8', '#33475e'),
  art('<path d="M14 82 40 38l14 24 10-15 22 35Z" fill="#f5ebdd"/>', '#c9aee8', '#54406e'),
];
const DEMO = [['Вечірнє місто', 'Проба звуку'], ['Нічний потяг', 'Проба звуку'], ['Перший сніг', 'Проба звуку']];
/** In the app: songs Windows has actually played, most frequent first. */
function often() {
  if (!host.real) return DEMO.map(([title, artist], i) => ({ title, artist, cover: COVERS[i] }));
  return [...store.get('heard', [])].sort((a, b) => b.n - a.n).slice(0, 4);
}
let lastHeard = '';
async function remember(n) {
  if (!host.real || !n?.title || !n.playing || n.title === lastHeard) return;
  lastHeard = n.title;
  let cover = '';
  try { if (n.cover) { const bmp = await createImageBitmap(await (await fetch(n.cover)).blob()), c = document.createElement('canvas'); c.width = c.height = 96; c.getContext('2d').drawImage(bmp, 0, 0, 96, 96); cover = c.toDataURL('image/jpeg', .8); } } catch { /* a song without a picture is fine */ }
  const l = store.get('heard', []), x = l.find((t) => t.title === n.title && t.artist === n.artist);
  if (x) { x.n++; x.cover ||= cover; } else l.push({ title: n.title, artist: n.artist || '', cover, n: 1 });
  store.set('heard', l.sort((a, b) => b.n - a.n).slice(0, 40));
}
setInterval(() => remember(music.now), 4000); // the agent notices what you play, wherever you are in the app

export const musicTab = { mount(main) {
  const likes = () => store.get('likes', []);
  const R = 48, L = 2 * Math.PI * R;
  main.innerHTML = `<div class="page vinyl-page">${head('<span class="t"></span>', 'Крути платівку, щоб перемотати.')}<div class="deck">
    <div class="player"><div class="turntable"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" class="rail"/><circle cx="50" cy="50" r="${R}" class="prog"/><circle r="1.7" class="knob"/></svg><div class="vinyl" role="slider" tabindex="0" aria-label="Перемотати пісню"><div class="disc"></div><div class="label"><b></b><em></em><small></small></div></div><i class="pivot"></i><i class="arm"><i></i></i></div>
      <div class="pill-bar"><button type="button" class="round" data-m="prev" aria-label="Попередня">${icon('skip-back', 22)}</button><button type="button" class="go" data-m="toggle"></button><button type="button" class="round" data-m="next" aria-label="Наступна">${icon('skip-forward', 22)}</button><button type="button" class="round like" data-m="like" aria-label="Подобається">${icon('heart', 21)}</button></div>
      <label class="volrow">${icon('volume-2', 18)}<input type="range" class="vol" min="0" max="100" aria-label="Гучність"></label></div>
    <aside><h2>Постав іншу</h2><div class="songs"></div><p class="muted"></p></aside></div></div>`;
  const v = $('.vinyl', main), vol = $('.vol', main), knob = $('.knob', main);
  let angle = 0, last = performance.now(), raf, spinning = false, was = '';
  const songs = () => {
    const l = often();
    $('.songs', main).innerHTML = l.map((s, i) => `<button type="button" data-song="${i}" style="--i:${i}" aria-pressed="${music.now?.title === s.title}"><i ${s.cover ? `style="background-image:url('${s.cover}')"` : ''}>${s.cover ? '' : icon('music', 30)}<em></em><em></em><em></em></i><span><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span></button>`).join('');
    $('aside p', main).textContent = host.real ? (l.length ? 'Тут те, що ти слухаєш найчастіше.' : 'Увімкни пару пісень, і я запам’ятаю, що ти любиш.') : 'У додатку тут будуть твої часті пісні з обкладинками.';
  };
  function frame(t) {
    const n = music.now, dt = t - last; last = t;
    if (n?.playing && !spinning && !calm()) angle += dt * .03;
    $('.disc', main).style.rotate = `${angle}deg`;
    const frac = n?.duration ? clamp(music.position / n.duration, 0, 1) : 0, a = frac * 6.2832;
    $('.prog', main).style.strokeDasharray = `${frac * L} ${L}`;
    knob.setAttribute('cx', 50 + R * Math.cos(a)); knob.setAttribute('cy', 50 + R * Math.sin(a));
    $('.label small', main).textContent = n ? clock(music.position) : '';
    const k = `${n?.title}|${n?.playing}|${n?.cover}|${likes().join()}`;
    if (k !== was) {
      was = k;
      const own = !host.real && often().find((s) => s.title === n?.title)?.cover;
      $('.t', main).textContent = n?.title || 'Тихо';
      $('.label b', main).textContent = n?.title || 'Тихо';
      $('.label', main).style.backgroundImage = n?.cover || own ? `url("${n.cover || own}")` : '';
      $('[data-m=toggle]', main).innerHTML = icon(n?.playing ? 'pause' : 'play', 26, 2.2);
      $('[data-m=toggle]', main).setAttribute('aria-label', n?.playing ? 'Пауза' : 'Грати');
      $('.turntable', main).classList.toggle('on', !!n?.playing);
      $('.like', main).setAttribute('aria-pressed', likes().includes(n?.title));
      songs();
    }
    if (!vol.matches(':active')) { vol.value = levels.get('volume'); vol.style.setProperty('--v', `${vol.value}%`); }
    raf = requestAnimationFrame(frame);
  }
  vol.oninput = () => { levels.set('volume', +vol.value); vol.style.setProperty('--v', `${vol.value}%`); };
  v.onpointerdown = (e) => {
    e.preventDefault(); v.setPointerCapture(e.pointerId); spinning = true;
    const r = v.getBoundingClientRect(), a = (ev) => Math.atan2(ev.clientY - r.top - r.height / 2, ev.clientX - r.left - r.width / 2) * 180 / Math.PI;
    let prev = a(e), pos = music.position;
    v.onpointermove = (ev) => { let d = a(ev) - prev; if (d > 180) d -= 360; if (d < -180) d += 360; prev = a(ev); angle += d; pos = clamp(pos + d / 12, 0, music.now?.duration || 0); if (music.canSeek) music.seek(pos); };
    v.onpointerup = v.onpointercancel = () => { v.onpointermove = null; v.onpointerup = v.onpointercancel = null; spinning = false; if (!music.canSeek) toast('Перемотка чужої пісні тут не працює'); };
  };
  v.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (d && music.canSeek) { e.preventDefault(); music.seek(clamp(music.position + d, 0, music.now.duration)); } };
  main.onclick = (e) => {
    const s = e.target.closest('[data-song]');
    if (s) {
      const x = often()[s.dataset.song];
      if (host.real) return openUrl(`https://open.spotify.com/search/${encodeURIComponent(`${x.title} ${x.artist}`)}`);
      for (let i = 0; i < DEMO.length && music.now?.title !== x.title; i++) music.next();
      music.play(); return;
    }
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    if (m === 'like') { const t = music.now?.title; if (!t) return; const l = likes(); store.set('likes', l.includes(t) ? l.filter((x) => x !== t) : [...l, t]); toast(l.includes(t) ? 'Прибрав із улюблених' : 'Додав в улюблені'); } else music[m]();
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); main.onclick = null; };
} };
