// What is playing: the place in the song, its words in time, and the player in its three sizes.
import { $, $$, S, api, clamp, esc, fire, icon, mmss, on, run, tell } from './core.js';

let lines = [], key = '', state = 'off';
export const position = () => { const m = S.media; return m ? Math.min(m.duration || 1e9, m.position + (m.playing ? (Date.now() - (m.at || Date.now())) / 1000 : 0)) : 0; };
export async function wantLyrics() {
  const m = S.media; if (!m) { key = ''; lines = []; state = 'off'; return; }
  if (S.look.lyrics === false) { lines = []; key = ''; state = 'off'; return; }
  const k = `${m.title}|${m.artist || ''}`; if (k === key) return; key = k; lines = []; state = 'wait';
  try { const r = await api(`/system/lyrics?title=${encodeURIComponent(m.title)}&artist=${encodeURIComponent(m.artist || '')}&duration=${Math.round(m.duration || 0)}`); if (k !== key) return; lines = r?.lines || []; state = lines.length ? 'ok' : 'none'; } catch { if (k === key) state = 'none'; }
  fire('media');
}
/** Number of the line that is sung now, -1 before the first. */
export function line() { const t = position() + 0.05; let i = -1; while (i + 1 < lines.length && lines[i + 1][0] <= t) i++; return i; }
/** The line with its words lit one by one. The site gives the time of a line; inside it the words share it by length. */
export function words(i = line()) {
  const l = lines[i]; if (!l) return '';
  const t = position() + 0.08;
  if (l[2]?.length) { let c = -1; while (c + 1 < l[2].length && l[2][c + 1][0] <= t) c++; return l[2].map((w, k) => `<span class="w${k <= c ? ' on' : ''}">${esc(w[1])}</span>`).join(' '); }
  const list = String(l[1] || '♪').split(/\s+/), total = list.reduce((n, w) => n + w.length + 1, 0), end = lines[i + 1]?.[0] ?? l[0] + 5, p = (t - l[0]) / Math.max(0.4, Math.min(end - l[0], total * 0.14 + 0.8));
  let at = 0; return list.map((w) => { const on_ = p >= at / total; at += w.length + 1; return `<span class="w${on_ ? ' on' : ''}">${esc(w)}</span>`; }).join(' ');
}

/** kind: 'mini' (under the cursor) or 'big' (on Home). Returns a function that ends it. */
export function player(box, kind) {
  let shape = '', cur = -2, seeking = false;
  function build() {
    const m = S.media, sig = [m?.title, m?.artist, m?.cover, m?.color, state].join('|');
    if (sig === shape) return; shape = sig; cur = -2;
    if (!m) { box.innerHTML = ''; return; }
    box.style.setProperty('--al', m.color || 'var(--p)');
    box.innerHTML = `<i class="aura" ${m.cover ? `style="background-image:url('${m.cover}')"` : ''}></i>
      <div class="pl"><span class="cov" ${m.cover ? `style="background-image:url('${m.cover}')"` : ''}>${m.cover ? '' : icon('music', 24)}</span>
      <div class="ti"><b>${esc(m.title)}</b><small>${esc(m.artist || '')}</small></div>
      <div class="sk"><small class="num a">0:00</small><input type="range" min="0" max="${Math.max(1, Math.round(m.duration || 1))}" value="0" aria-label="Місце в пісні" ${m.duration ? '' : 'disabled'}><small class="num z"></small></div>
      <div class="ct"><button type="button" data-m="prev" aria-label="Попередня">${icon('prev', 17)}</button><button type="button" class="play" data-m="toggle" aria-label="Пауза або грати"></button><button type="button" data-m="next" aria-label="Наступна">${icon('next', 17)}</button></div></div>
      <div class="ly ${state}">${state === 'ok' ? `<div class="roll">${lines.map((l) => `<p>${esc(l[1] || '♪')}</p>`).join('')}</div>` : `<p class="no">${state === 'wait' ? 'Шукаю слова…' : S.look.lyrics === false ? 'Слова пісень вимкнено' : 'Слів у такт для цієї пісні немає'}</p>`}</div>`;
    const r = $('.sk input', box);
    r.oninput = () => { seeking = true; paint(); };
    r.onchange = () => { seeking = false; S.media.position = +r.value; S.media.at = Date.now(); run(api('/system/media-seek', 'POST', { seconds: +r.value })); };
  }
  function paint() {
    build(); const m = S.media; if (!m || !box.isConnected) return;
    const r = $('.sk input', box), t = seeking ? +r.value : position(); if (!seeking) r.value = t;
    r.style.setProperty('--v', `${clamp(t / (m.duration || 1), 0, 1) * 100}%`); $('.sk .a', box).textContent = mmss(t); $('.sk .z', box).textContent = m.duration ? `-${mmss(Math.max(0, m.duration - t))}` : '';
    const b = $('.play', box), want = m.playing ? 'pausef' : 'playf'; if (b.dataset.i !== want) { b.dataset.i = want; b.innerHTML = icon(want, 18, 2); }
    box.classList.toggle('still', !m.playing);
    const roll = $('.roll', box); if (!roll) return;
    const i = line(), p = roll.children;
    if (i !== cur) {
      if (p[cur]) p[cur].textContent = lines[cur][1] || '♪';
      cur = i;
      $$('p', roll).forEach((x, k) => { const d = Math.abs(k - Math.max(0, i)); x.className = k === i ? 'now' : ''; x.style.opacity = k === i ? 1 : Math.max(0, 0.5 - d * 0.16); x.style.filter = k === i ? '' : `blur(${Math.min(2.4, d * 0.7)}px)`; });
      const at = p[Math.max(0, i)]; if (at) roll.style.transform = `translateY(${roll.parentElement.clientHeight / 2 - at.offsetTop - at.offsetHeight / 2}px)`;
    }
    if (p[i]) { const h = words(i); if (p[i].innerHTML !== h) p[i].innerHTML = h; }
  }
  box.classList.add('player', kind);
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; e.stopPropagation(); tell({ type: 'skynet-media-control', action: b.dataset.m }); });
  const off = on('media', paint), beat = setInterval(paint, 200); paint();
  return () => { off(); clearInterval(beat); };
}
