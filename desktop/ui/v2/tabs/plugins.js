// Plugins as a power strip: what is plugged in, the agent can use.
import { $, $$, icon, esc, store, toast, sheet } from '../core/lib.js';
import { head, mascot } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { sendToChat } from './chat.js';

const SAMPLE = [
  ['chrome', 'Chrome', 'globe', 'Відкриває сайти й шукає в інтернеті', ['Знайди квитки в кіно на суботу', 'Відкрий мої вкладки з учора']],
  ['spotify', 'Spotify', 'music', 'Вмикає музику й плейлисти', ['Увімкни вечірній плейлист', 'Що зараз грає?']],
  ['telegram', 'Telegram', 'send', 'Читає чати й пише чернетки', ['Що нового в чатах?', 'Напиши Олегу, що буду о 19:00', 'Знайди файл із чату', 'Перекажи групу коротко']],
  ['discord', 'Discord', 'headphones', 'Заходить у голосові канали', ['Хто зараз у голосовому?', 'Зайди до друзів']],
  ['files', 'Файли', 'folder', 'Шукає і впорядковує файли', ['Знайди вчорашній макет', 'Прибери завантаження']],
  ['notion', 'Notion', 'book-open', 'Веде сторінки й списки', ['Додай сторінку з конспектом']],
  ['mail', 'Пошта', 'mail', 'Розбирає листи й пише відповіді', ['Покажи важливі листи']],
  ['calendar', 'Календар', 'calendar-days', 'Планує зустрічі', ['Що в мене завтра?']],
  ['github', 'GitHub', 'git-branch', 'Репозиторії та задачі', ['Що нового в моїх репозиторіях?']],
].map(([id, name, ic, description, ideas]) => ({ id, name, icon: ic, description, ideas }));
const TRUST = [['Читати', 'auto'], ['Писати чернетки', 'auto'], ['Надсилати', 'ask'], ['Видаляти', 'no']];
const WORD = { no: 'Ні', ask: 'Питай', auto: 'Сам' };

export function mount(main) {
  let all = [], alive = true, sel = null;
  const local = () => store.get('plugins', { chrome: true, spotify: true, telegram: true, discord: true, files: false });
  const trust = () => store.get('trust', {});
  const sample = () => { const s = local(); return SAMPLE.map((p) => ({ ...p, installed: p.id in s, enabled: !!s[p.id] })); };
  main.innerHTML = `<div class="page plugins">${head('Плагіни', 'Встромив у подовжувач, і агент уміє більше. Клацнув вимикач, і доступу нема.')}<div class="strip box"></div><p class="muted lbl">Лежать поруч, натисни, щоб встромити</p><div class="loose"></div><div class="detail"></div></div>`;
  const strip = $('.strip', main), loose = $('.loose', main), detail = $('.detail', main);
  function draw() {
    const inn = all.filter((p) => p.installed), out = all.filter((p) => !p.installed);
    if (!inn.some((p) => p.id === sel)) sel = inn[0]?.id;
    strip.innerHTML = inn.map((p) => `<div class="socket ${p.enabled ? 'on' : ''} ${p.id === sel ? 'sel' : ''}"><button type="button" class="plug" data-s="${esc(p.id)}" aria-label="${esc(p.name)}">${p.icon ? icon(p.icon, 26) : `<b>${esc(p.letter || p.name[0])}</b>`}</button><span>${esc(p.name)}</span><button type="button" role="switch" aria-checked="${p.enabled}" class="rocker" data-t="${esc(p.id)}" aria-label="Увімкнути ${esc(p.name)}">${p.enabled ? 'увімк' : 'вимк'}</button></div>`).join('') + '<div class="socket free"><i class="holes"></i><span>вільно</span></div>' + mascot(130);
    loose.innerHTML = out.map((p) => `<button type="button" class="cord" data-i="${esc(p.id)}">${p.icon ? icon(p.icon, 22) : `<b>${esc(p.letter || p.name[0])}</b>`}<span>${esc(p.name)}</span></button>`).join('') || '<span class="muted">Усе вже встромлено</span>';
    $('.lbl', main).hidden = !out.length;
    const p = inn.find((x) => x.id === sel);
    const t = trust()[sel] || {};
    detail.innerHTML = p ? `<div class="box"><h3>${esc(p.name)}</h3><p class="muted">${esc(p.description)}</p><div class="ideas">${(p.ideas || p.scenarios || []).map((i) => `<button type="button" data-say="${esc(i)}" ${p.enabled ? '' : 'disabled'}>${icon('sparkles', 16)}${esc(i)}</button>`).join('')}${p.permissions ? `<p class="muted">Може: ${p.permissions.map(esc).join(', ')}</p>` : ''}${p.mcp?.error ? `<p class="err">${esc(p.mcp.error)}</p>` : ''}</div><button type="button" class="btn" data-rm="${esc(p.id)}">${icon('unplug', 17)}Витягнути з розетки</button></div>
      <div class="box"><h3>Скільки довіряєш</h3>${TRUST.map(([n, d]) => `<div class="row"><span>${n}</span><div class="seg">${['no', 'ask', 'auto'].map((k) => `<button type="button" data-tr="${n}" data-v="${k}" aria-pressed="${(t[n] || d) === k}">${WORD[k]}</button>`).join('')}</div></div>`).join('')}<p class="muted">Гроші й повідомлення людям агент завжди перепитує.</p></div>` : '<p class="muted">Встроми щось у подовжувач</p>';
  }
  async function load() {
    if (host.real) { try { all = await api('/plugins'); } catch (e) { toast(e.message); all = []; } } else all = sample();
    if (alive) draw();
  }
  async function change(id, what) {
    const p = all.find((x) => x.id === id);
    try {
      if (!host.real) { const s = local(); if (what === 'remove') delete s[id]; else if (what === 'add') s[id] = true; else s[id] = !s[id]; store.set('plugins', s); }
      else if (what === 'remove') await api(`/plugins/${id}`, 'DELETE');
      else if (what === 'toggle') await api(`/plugins/${id}/enabled`, 'PUT', { enabled: !p.enabled });
      else {
        const need = (p.mcp?.secrets || []).filter((s) => !s.set);
        const secrets = need.length ? await new Promise((res) => { let v = null; sheet(`Ключі для ${p.name}`, (b, close) => { b.innerHTML = `<form>${need.map((s) => `<label class="lab">${esc(s.label || s.name)}<input class="field" type="password" name="${esc(s.name)}" required></label>`).join('')}<button class="btn main">Встромити</button></form>`; $('form', b).onsubmit = (e) => { e.preventDefault(); v = Object.fromEntries(new FormData(e.target)); close(); }; b.closest('dialog').addEventListener('close', () => res(v)); }); }) : {};
        if (!secrets) return;
        await api(`/plugins/${id}/install`, 'POST', { secrets });
      }
      if (what === 'add') sel = id;
      log.add('plug', what === 'add' ? `Встромив ${p.name}` : what === 'remove' ? `Витягнув ${p.name}` : `${p.name}: ${p.enabled ? 'вимкнув' : 'увімкнув'}`);
    } catch (e) { toast(e.message); }
    await load();
  }
  main.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.s) { sel = d.s; draw(); } else if (d.t) change(d.t, 'toggle'); else if (d.i) change(d.i, 'add'); else if (d.rm) change(d.rm, 'remove');
    else if (d.say) sendToChat(d.say);
    else if (d.tr) { const t = trust(); (t[sel] ||= {})[d.tr] = d.v; store.set('trust', t); draw(); }
  };
  all = sample(); if (host.real) load(); else draw();
  return () => { alive = false; main.onclick = null; };
}
