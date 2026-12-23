// Account (a pass on a lanyard) and Settings.
import { $, $$, icon, esc, store, toast, on, shrinkImage, sheet, plural, dayKey } from '../core/lib.js';
import { head, btn, mascot, ask } from '../core/page.js';
import { SCENES, scene, setScene } from '../core/scene.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { speak } from '../core/actions.js';
import { levels, evening } from '../core/sound.js';
import { emit } from '../core/lib.js';
import { pushProfile } from '../core/session.js';
import { mountCloud } from './cloud.js';

export const profile = {
  get: () => ({ name: host.real ? 'Я' : 'Svat', nick: host.real ? '' : 'svat', bio: host.real ? '' : 'Роблю свого Скайнета', colour: '#bba0dc', photo: '', back: 'dyuny', ...store.get('profile', {}) }),
  set(p) { const ok = store.set('profile', { ...this.get(), ...p }); emit('profile'); if ('name' in p || 'photo' in p) pushProfile(); return ok; },
};
const RIBBON = ['#bba0dc', '#f0b486', '#a9cf9a', '#a9cbea', '#f0a3b8'];

export const account = { mount(main) {
  let stopCloud = null;
  function draw() {
    const p = profile.get(), week = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() - (6 - i) * 864e5); return { n: d.toLocaleDateString('uk', { weekday: 'short' }), c: log.all().filter((e) => dayKey(new Date(e.at)) === dayKey(d)).length }; }), total = week.reduce((s, x) => s + x.c, 0), max = Math.max(1, ...week.map((x) => x.c));
    main.innerHTML = `<div class="page me-page"><div class="lanyard"><div class="swing"><i class="strap" style="--c:${p.colour}"></i><button type="button" class="pass" aria-label="Перепустка: натисни, щоб перевернути"><div class="front"><div class="art" style="background-image:url('scenes/${p.back}.svg')"><img src="${p.photo || 'mascot.webp'}" alt=""></div><h2>${esc(p.name)}</h2><p>@${esc(p.nick)}</p><small>${esc(p.bio)}</small><span class="qr">${icon('qr-code', 40, 1.5)}</span></div><div class="rear"><b>Усе твоє лишається тут</b><p>Нотатки, чати й налаштування зберігаються на цьому пристрої.</p></div></button></div><p class="muted">Тягни перепустку, вона гойдається. Клік перевертає.</p></div>
      <div class="right">${head('Акаунт')}
      <div class="box"><h3>Вигляд перепустки</h3><div class="scenes small">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-back="${k}" aria-pressed="${p.back === k}" aria-label="${s[0]}" style="background-image:url('scenes/${k}.svg')"></button>`).join('')}</div><div class="row"><span>Стрічка</span>${RIBBON.map((c) => `<button type="button" class="ribbon" data-col="${c}" aria-pressed="${p.colour === c}" aria-label="Колір стрічки" style="--c:${c}"></button>`).join('')}</div><div class="chips-row">${btn('Змінити фото', 'image-plus', 'data-a="photo"')}${btn('Ім’я', 'pencil', 'data-a="name"')}${btn('Нік', 'at-sign', 'data-a="nick"')}${btn('Про себе', 'type', 'data-a="bio"')}</div></div>
      <div class="box"><h3>Справи за тиждень: ${total}</h3><div class="week-bars">${week.map((d) => `<div><i style="height:${d.c / max * 100}%"></i><span>${d.n}</span></div>`).join('')}</div></div>
      <div class="cloud">${host.real ? '' : '<div class="box"><h3>Акаунт і пристрої</h3><p class="muted">Вхід, пристрої та Skynet Defense працюють у додатку на ноутбуці. Тут, у браузері, ядра немає.</p></div>'}</div></div></div>`;
    swing();
    stopCloud?.(); stopCloud = null;
    if (host.real) stopCloud = mountCloud($('.cloud', main), () => (profile.get().name === 'Я' ? '' : profile.get().name));
  }
  function swing() {
    const s = $('.swing', main), pass = $('.pass', main);
    let a = 0, v = 0, raf = 0, drag = null;
    const tick = () => { v += -a * .012; v *= .985; a += v; s.style.rotate = `${a}deg`; raf = Math.abs(a) > .05 || Math.abs(v) > .05 ? requestAnimationFrame(tick) : 0; };
    pass.onpointerdown = (e) => { pass.setPointerCapture(e.pointerId); drag = { x: e.clientX, a, moved: false }; cancelAnimationFrame(raf); raf = 0; };
    pass.onpointermove = (e) => { if (!drag) return; const d = e.clientX - drag.x; if (Math.abs(d) > 5) drag.moved = true; const n = Math.max(-28, Math.min(28, drag.a - d / 6)); v = (n - a) * .3; a = n; s.style.rotate = `${a}deg`; };
    pass.onpointerup = pass.onpointercancel = () => { if (!drag) return; if (drag.moved) pass.dataset.drag = 1; drag = null; if (!raf) tick(); };
    pass.onclick = () => { if (pass.dataset.drag) { delete pass.dataset.drag; return; } pass.classList.toggle('flip'); };
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) { v = .5; tick(); }
  }
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*';
  file.onchange = async () => { try { if (!profile.set({ photo: await shrinkImage(file.files[0], 400) })) toast('Фото завелике'); draw(); } catch { toast('Це фото не відкрилося'); } file.value = ''; };
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.back) { profile.set({ back: d.back }); draw(); } else if (d.col) { profile.set({ colour: d.col }); draw(); }
    else if (d.a === 'photo') file.click();
    else if (d.a) { const v = await ask({ name: 'Ім’я', nick: 'Нік', bio: 'Про себе' }[d.a], profile.get()[d.a]); if (v) { profile.set({ [d.a]: v.slice(0, d.a === 'bio' ? 60 : 20).replace(d.a === 'nick' ? /[^\w.]/g : /$^/, '') }); draw(); } }
  };
  draw();
  const off = on('profile', draw);
  return () => { off(); stopCloud?.(); main.onclick = null; };
} };

/* ---------- Налаштування ---------- */
const PAGES = [['look', 'Вигляд', 'image'], ['agent', 'Агент', 'sparkles'], ['models', 'Моделі', 'cpu'], ['voice', 'Голос і звук', 'volume-2'], ['access', 'Дозволи', 'shield'], ['data', 'Мої дані', 'database']];
const words = 'фон вигляд фото тема колір рух агент поведінка характер дозволи питати модель ключ провайдер gemini openai голос звук гучність тепло теки папки дані видалити скинути експорт';
export const settings = { mount(main) {
  let page = store.get('setpage', 'look'), alive = true;
  const needApp = '<p class="muted">Це працює в додатку на ноутбуці. Тут, у браузері, ядра немає.</p>';
  const views = {
    look: () => `<div class="look"><div class="live" aria-hidden="true" style="background-image:url('${scene.name === 'photo' && scene.photo ? scene.photo : `scenes/${scene.name}.svg`}')"><i class="dim" style="opacity:${(scene.dim || 0) / 100}"></i><i class="rail"></i><i class="w a"></i><i class="w b"></i><i class="w c"></i><i class="w d"></i><b>${new Date().getHours()}<br><em>${String(new Date().getMinutes()).padStart(2, '0')}</em></b><i class="ask"></i></div>
      <div class="opts"><h3>Рух на фоні</h3><div class="seg">${[[false, 'Стоїть'], [true, 'Живе']].map(([v, n]) => `<button type="button" data-motion="${v}" aria-pressed="${scene.motion === v}">${n}</button>`).join('')}</div><label class="lab">Затемнення<input type="range" min="0" max="70" data-s="dim" value="${scene.dim || 0}" style="--v:${(scene.dim || 0) / .7}%"></label><p class="muted">Колір кнопок підлаштовується під фон.</p></div></div>
      <div class="scenes strip">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-scene="${k}" aria-pressed="${scene.name === k}"><i style="background-image:url('scenes/${k}.svg')"></i><span>${s[0]}</span></button>`).join('')}<button type="button" data-scene="photo" aria-pressed="${scene.name === 'photo'}"><i ${scene.photo ? `style="background-image:url('${scene.photo}')"` : ''}>${scene.photo ? '' : icon('image-plus', 24)}</i><span>Своє фото</span></button></div>`,
    agent: () => `<h3>Як Скайнет з тобою говорить</h3><textarea class="field" rows="4" data-s="persona" placeholder="Коротко, по-дружньому, без зайвих пояснень">${esc(store.get('persona', ''))}</textarea><h3>Коли питати дозволу</h3><div class="perm">${needApp}</div>`,
    models: () => `<h3>Хто думає за Скайнета</h3><div class="providers">${needApp}</div>`,
    voice: () => `<h3>Звук</h3><label class="lab">Гучність<input type="range" min="0" max="100" data-s="volume" value="${levels.get('volume')}" style="--v:${levels.get('volume')}%"></label><label class="lab">Тепло екрана<input type="range" min="0" max="100" data-s="warmth" value="${levels.get('warmth')}" style="--v:${levels.get('warmth')}%"></label>${evening.get() ? `<div class="row"><span>Увечері повертаю твої рівні о 19:00</span>${btn('Прибрати', 'x', 'data-s="noevening"')}</div>` : ''}<div class="chips-row">${btn('Перевірити голос', 'volume-2', 'data-s="say"')}</div>`,
    access: () => `<h3>Куди можна заходити агенту</h3><div class="folders-set">${needApp}</div>`,
    data: () => `<h3>Мої дані</h3><p class="muted">Усе лежить на цьому пристрої.</p><div class="chips-row">${btn('Скопіювати все', 'copy', 'data-s="export"')}${btn('Стерти й почати заново', 'trash-2', 'data-s="wipe"')}</div>`,
  };
  async function hostFill() {
    if (!host.real) return;
    try {
      if (page === 'agent') { const p = await api('/agent/permissions'); if (!alive || page !== 'agent') return; $('.perm', main).innerHTML = `<div class="seg">${[['ask', 'Завжди питати'], ['smart', 'Тільки про важливе']].map(([k, n]) => `<button type="button" data-perm="${k}" aria-pressed="${p.mode === k}">${n}</button>`).join('')}</div><p class="muted">Гроші й повідомлення людям агент перепитує завжди.</p>`; }
      else if (page === 'models') { const l = await api('/providers'); if (!alive || page !== 'models') return; $('.providers', main).innerHTML = l.map((p) => `<div class="row"><span>${esc(p.name)}<small>${p.connected ? 'підключено' : esc(p.note || (p.free ? 'є безкоштовний ліміт' : ''))}</small></span><button type="button" class="chip" data-prov="${esc(p.id)}" data-on="${p.connected}" data-key="${p.key_required}">${p.connected ? 'Відключити' : 'Підключити'}</button></div>`).join(''); }
      else if (page === 'access') { const f = await api('/agent/folders'); if (!alive || page !== 'access') return; $('.folders-set', main).innerHTML = f.folders.map((x) => `<label class="row"><span>${esc(x.name)}<small>${esc(x.path)}</small></span><input type="checkbox" class="tog" data-folder="${esc(x.path)}" ${x.on ? 'checked' : ''}></label>`).join('') || '<p class="muted">Пошук файлів вимкнено</p>'; }
    } catch (e) { toast(e.message); }
  }
  function body() { $('.view', main).innerHTML = views[page](); $$('[data-page]', main).forEach((b) => b.setAttribute('aria-pressed', b.dataset.page === page)); hostFill(); }
  main.innerHTML = `<div class="page settings">${head('Налаштування', '', `<input class="field seek" type="search" placeholder="Що змінити?" aria-label="Пошук налаштування">`)}<nav>${PAGES.map(([k, n, i]) => `<button type="button" class="chip" data-page="${k}">${icon(i, 17)}${n}</button>`).join('')}</nav><div class="box view"></div></div>`;
  const photo = document.createElement('input'); photo.type = 'file'; photo.accept = 'image/*';
  photo.onchange = async () => { try { if (!setScene({ name: 'photo', photo: await shrinkImage(photo.files[0], 1920) })) toast('Фото завелике, збережеться лише до закриття'); body(); } catch { toast('Це фото не відкрилося'); } photo.value = ''; };
  const FIND = { look: 'фон вигляд фото тема колір рух', agent: 'агент поведінка характер говорить питати дозвіл', models: 'модель ключ провайдер gemini openai', voice: 'голос звук гучність тепло екран', access: 'теки папки доступ дозволи файли', data: 'дані видалити стерти скинути експорт копія' };
  $('.seek', main).oninput = (e) => { const q = e.target.value.toLowerCase().trim(); if (q.length < 2) return; const hit = Object.keys(FIND).find((k) => FIND[k].split(' ').some((w) => w.startsWith(q) || q.startsWith(w))); if (hit && hit !== page) { page = hit; body(); } };
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.motion) { setScene({ motion: d.motion === 'true' }); body(); }
    else if (d.page) { page = d.page; store.set('setpage', page); body(); }
    else if (d.scene === 'photo') { if (scene.photo && scene.name !== 'photo') { setScene({ name: 'photo' }); body(); } else photo.click(); }
    else if (d.scene) { setScene({ name: d.scene }); body(); }
    else if (d.perm) { try { await api('/agent/permissions', 'PUT', { mode: d.perm }); } catch (err) { toast(err.message); } hostFill(); }
    else if (d.prov) {
      try {
        if (d.on === 'true') await api(`/providers/${d.prov}`, 'DELETE');
        else { const key = d.key === 'true' ? await ask('Ключ провайдера', '', 'Встав ключ', 'Підключити') : ''; if (key === null) return; await api(`/providers/${d.prov}`, 'PUT', { api_key: key }); toast('Підключено'); }
      } catch (err) { toast(err.message); }
      hostFill();
    } else if (d.s === 'say') speak('Привіт! Це Скайнет.');
    else if (d.s === 'noevening') { evening.set(null); body(); }
    else if (d.s === 'export') { const all = Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('sk2.')).map((k) => [k, localStorage[k]])); navigator.clipboard?.writeText(JSON.stringify(all)).then(() => toast('Скопійовано в буфер'), () => toast('Не вдалося скопіювати')); }
    else if (d.s === 'wipe') sheet('Стерти все?', (s, close) => { s.innerHTML = `<p>Чати, нотатки, віджети й налаштування зникнуть з цього пристрою назавжди.</p>${btn('Так, стерти', 'trash-2', 'data-y', true)}${btn('Ні', 'x', 'data-n')}`; s.onclick = (ev) => { if (ev.target.closest('[data-y]')) { Object.keys(localStorage).filter((k) => k.startsWith('sk2.')).forEach((k) => localStorage.removeItem(k)); location.reload(); } else if (ev.target.closest('[data-n]')) close(); }; });
  };
  main.oninput = (e) => {
    const k = e.target.dataset.s;
    if (k === 'persona') store.set('persona', e.target.value);
    else if (k === 'dim') { setScene({ dim: +e.target.value }); e.target.style.setProperty('--v', `${e.target.value / .7}%`); $('.live .dim', main).style.opacity = e.target.value / 100; }
    else if (k === 'volume' || k === 'warmth') { levels.set(k, +e.target.value); e.target.style.setProperty('--v', `${e.target.value}%`); }
  };
  main.onchange = async (e) => {
    if (e.target.dataset.folder) { try { await api('/agent/folders', 'PUT', { paths: $$('[data-folder]', main).filter((x) => x.checked).map((x) => x.dataset.folder) }); } catch (err) { toast(err.message); } hostFill(); }
  };
  body();
  const off = on('host', body);
  return () => { alive = false; off(); main.onclick = main.oninput = main.onchange = null; };
} };
