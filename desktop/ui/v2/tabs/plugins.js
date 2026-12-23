// Plugins as a plain, good-looking directory: find, «Встановити», done. Tapping a row opens what it can do.
import { $, $$, icon, esc, store, toast, sheet, plural } from '../core/lib.js';
import { head, mascot } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { sendToChat } from './chat.js';

const SAMPLE = [
  ['chrome', 'Chrome', 'globe', '#8fb8f0', 'Комп’ютер', 'Відкриває сайти й шукає в інтернеті', ['Знайди квитки в кіно на суботу', 'Відкрий мої вкладки з учора']],
  ['files', 'Файли', 'folder', '#f0c27a', 'Комп’ютер', 'Шукає і впорядковує твої файли', ['Знайди вчорашній макет', 'Прибери завантаження']],
  ['spotify', 'Spotify', 'music', '#8fd09a', 'Робота й розваги', 'Вмикає музику й плейлисти', ['Увімкни вечірній плейлист', 'Що зараз грає?']],
  ['telegram', 'Telegram', 'send', '#7cc4e8', 'Спілкування', 'Читає чати й пише чернетки', ['Що нового в чатах?', 'Напиши Олегу, що буду о 19:00', 'Знайди файл із чату']],
  ['discord', 'Discord', 'headphones', '#aab0f4', 'Спілкування', 'Заходить у голосові канали', ['Хто зараз у голосовому?', 'Зайди до друзів']],
  ['mail', 'Пошта', 'mail', '#f0a3a3', 'Спілкування', 'Розбирає листи й готує відповіді', ['Покажи важливі листи']],
  ['calendar', 'Календар', 'calendar-days', '#f0a878', 'Робота й розваги', 'Планує зустрічі й нагадує', ['Що в мене завтра?']],
  ['notion', 'Notion', 'book-open', '#e8ded0', 'Робота й розваги', 'Веде сторінки й списки', ['Додай сторінку з конспектом']],
  ['github', 'GitHub', 'git-branch', '#c4a8ec', 'Комп’ютер', 'Репозиторії та задачі', ['Що нового в моїх репозиторіях?']],
].map(([id, name, ic, color, category, description, ideas]) => ({ id, name, icon: ic, color, category, description, ideas }));
const TRUST = [['Читати', 'auto'], ['Писати чернетки', 'auto'], ['Надсилати', 'ask'], ['Видаляти', 'no']];
const WORD = { no: 'Ні', ask: 'Питай', auto: 'Сам' };
const look = (p) => ({ ...SAMPLE.find((x) => x.id === p.id), ...p }); // the core sends no colours or icons of its own

export function mount(main) {
  let all = [], alive = true, show = 'all', sheetDraw = null;
  const busy = new Set();
  const local = () => store.get('plugins', { chrome: true, files: true, spotify: true });
  const trust = () => store.get('trust', {});
  const sample = () => { const s = local(); return SAMPLE.map((p) => ({ ...p, installed: p.id in s, enabled: !!s[p.id] })); };
  main.innerHTML = `<div class="page plugins">${head('Плагіни', 'Встанови, і Скайнет уміє більше.')}
    <div class="pl-bar"><label class="pl-find">${icon('search', 18)}<input type="search" class="seek" placeholder="Знайти плагін" aria-label="Знайти плагін"></label><div class="seg pl-seg" role="tablist"></div></div>
    <div class="pl-list"></div></div>`;
  const listEl = $('.pl-list', main), seg = $('.pl-seg', main), q = $('.seek', main);
  const tile = (p, big) => `<i class="pl-ic ${big ? 'lg' : ''}" style="--c:${p.color || '#f0b486'}">${p.icon ? icon(p.icon, big ? 30 : 24) : `<b>${esc(p.letter || p.name[0])}</b>`}</i>`;
  const action = (p) => busy.has(p.id) ? '<span class="pl-btn wait" role="status"><i></i>Ставлю</span>'
    : p.installed ? `<span class="pl-state ${p.enabled ? '' : 'off'}">${icon(p.enabled ? 'check' : 'pause', 16, 2.4)}${p.enabled ? 'Встановлено' : 'Вимкнено'}</span>`
      : `<button type="button" class="pl-btn" data-i="${esc(p.id)}">Встановити</button>`;
  const row = (p, i) => `<article class="pl" style="--i:${i}"><button type="button" class="pl-open" data-o="${esc(p.id)}" aria-label="Що вміє ${esc(p.name)}"></button>${tile(p)}<div><h3>${esc(p.name)}</h3><p>${esc(p.description || '')}</p></div>${action(p)}</article>`;
  function draw(anim) {
    const s = q.value.toLowerCase().trim(), mine = all.filter((p) => p.installed);
    seg.innerHTML = [['all', 'Усі'], ['mine', `Мої · ${mine.length}`]].map(([k, n]) => `<button type="button" role="tab" data-show="${k}" aria-pressed="${show === k}" aria-selected="${show === k}">${n}</button>`).join('');
    const hit = (show === 'mine' ? mine : all).filter((p) => !s || `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(s));
    const groups = [...new Set(hit.map((p) => p.category || 'Плагіни'))];
    let i = 0;
    listEl.className = `pl-list ${anim ? 'enter' : ''}`;
    listEl.innerHTML = groups.map((g) => `<section><h2>${esc(g)}</h2><div class="pl-group">${hit.filter((p) => (p.category || 'Плагіни') === g).map((p) => row(p, i++)).join('')}</div></section>`).join('')
      || `<div class="empty-state">${mascot(140)}<p>${s ? 'Такого плагіна не знайшов.' : 'Ще нічого не встановлено.'}</p></div>`;
    sheetDraw?.();
  }
  async function load(anim) {
    if (host.real) { try { all = (await api('/plugins')).map(look); } catch (e) { toast(e.message); all = []; } } else all = sample();
    if (alive) draw(anim);
  }
  const secretsFor = (p) => {
    const need = (p.mcp?.secrets || []).filter((s) => !s.set);
    if (!need.length) return Promise.resolve({});
    return new Promise((res) => { let v = null; sheet(`Ключі для ${p.name}`, (b, close) => { b.innerHTML = `<form>${need.map((s) => `<label class="lab">${esc(s.label || s.name)}<input class="field" type="password" name="${esc(s.name)}" required></label>`).join('')}<button class="btn main">Встановити</button></form>`; $('form', b).onsubmit = (e) => { e.preventDefault(); v = Object.fromEntries(new FormData(e.target)); close(); }; b.closest('dialog').addEventListener('close', () => res(v)); }); });
  };
  async function change(id, what) {
    const p = all.find((x) => x.id === id);
    if (busy.has(id)) return;
    try {
      let secrets = {};
      if (what === 'add') { if (host.real) { secrets = await secretsFor(p); if (!secrets) return; } busy.add(id); draw(); }
      if (!host.real) {
        if (what === 'add') await new Promise((r) => setTimeout(r, 1100)); // so the person sees it happen
        const s = local(); if (what === 'remove') delete s[id]; else if (what === 'add') s[id] = true; else s[id] = !s[id]; store.set('plugins', s);
      } else if (what === 'remove') await api(`/plugins/${id}`, 'DELETE');
      else if (what === 'toggle') await api(`/plugins/${id}/enabled`, 'PUT', { enabled: !p.enabled });
      else await api(`/plugins/${id}/install`, 'POST', { secrets });
      log.add('plug', what === 'add' ? `Встановив ${p.name}` : what === 'remove' ? `Видалив плагін ${p.name}` : `${p.name}: ${p.enabled ? 'вимкнув' : 'увімкнув'}`);
      if (what === 'add') toast(`${p.name} встановлено`);
      if (what === 'remove') toast(`${p.name} видалено`, { label: 'Повернути', run: () => change(id, 'add') });
    } catch (e) { toast(e.message); }
    busy.delete(id);
    await load();
  }
  function details(id) {
    sheet(all.find((x) => x.id === id).name, (b, close) => {
      const paint = sheetDraw = () => {
        const p = all.find((x) => x.id === id), t = trust()[id] || {};
        if (!p) return close();
        const ideas = p.ideas || p.scenarios || [];
        b.innerHTML = `<div class="pl-top">${tile(p, true)}<p>${esc(p.description || '')}</p></div>
          ${p.installed ? `<label class="row"><span>Увімкнено<small>вимкнений плагін агент не бачить</small></span><input type="checkbox" class="tog" data-t="${esc(id)}" ${p.enabled ? 'checked' : ''}></label>` : ''}
          ${ideas.length ? `<h3>Що можна попросити</h3><div class="pl-ideas">${ideas.map((i) => `<button type="button" data-say="${esc(i)}" ${p.installed && p.enabled ? '' : 'disabled'}>${icon('sparkles', 16)}<span>${esc(i)}</span></button>`).join('')}</div>` : ''}
          <h3>Скільки довіряєш</h3>${TRUST.map(([n, d]) => `<div class="row"><span>${n}</span><div class="seg">${['no', 'ask', 'auto'].map((k) => `<button type="button" data-tr="${n}" data-v="${k}" aria-pressed="${(t[n] || d) === k}">${WORD[k]}</button>`).join('')}</div></div>`).join('')}
          <p class="muted">Гроші й повідомлення людям агент завжди перепитує.</p>
          ${p.installed ? `<button type="button" class="btn" data-rm="${esc(id)}">${icon('trash-2', 17)}Видалити</button>` : busy.has(id) ? '<span class="pl-btn wait" role="status"><i></i>Ставлю</span>' : `<button type="button" class="btn main" data-i="${esc(id)}">Встановити</button>`}`;
      };
      paint();
      b.onclick = (e) => {
        const x = e.target.closest('button'); if (!x) return;
        const d = x.dataset;
        if (d.i) change(d.i, 'add');
        else if (d.rm) { close(); change(d.rm, 'remove'); }
        else if (d.say) { close(); sendToChat(d.say); }
        else if (d.tr) { const t = trust(); (t[id] ||= {})[d.tr] = d.v; store.set('trust', t); paint(); }
      };
      b.onchange = (e) => { if (e.target.dataset.t) change(e.target.dataset.t, 'toggle'); };
      b.closest('dialog').addEventListener('close', () => { if (sheetDraw === paint) sheetDraw = null; });
    });
  }
  q.oninput = () => draw();
  main.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.show) { show = d.show; draw(true); } else if (d.i) change(d.i, 'add'); else if (d.o) details(d.o);
  };
  all = sample(); if (host.real) load(true); else draw(true);
  return () => { alive = false; main.onclick = null; };
}
